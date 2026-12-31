import { useEffect, useState } from 'react';
import Icon from '../components/Icon';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { appUrl, db, errorText } from '../lib/supabase';
import { MessageList } from '../play/Chat';
import Loader from '../components/Loader';
import { Avatar, AvatarStack, Chip, ListBox, ListRow, PageHeader, SectionTitle, Segmented, Sheet, StatusChip } from '../components/ui';
import { t, locale } from '../i18n';

interface Group { id: string; name: string; description: string | null; invite_code: string; owner_id: string; members_can_create_games: boolean }
interface Member { user_id: string; username: string; display_name: string; role: string }
interface GGame { id: string; name: string; code: string; status: string; start_at: string | null }

export default function GroupPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { session } = useAuth();
  const [g, setG] = useState<Group | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [leaveAsk, setLeaveAsk] = useState(false);
  const [games, setGames] = useState<GGame[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState<'chat' | 'spiele' | 'mitglieder'>('chat');

  async function load() {
    if (!id) return;
    const [a, b, c] = await Promise.all([
      db().from('groups').select('*').eq('id', id).maybeSingle(),
      db().rpc('group_roster', { p_group_id: id }),
      db().rpc('group_games', { p_group_id: id }),
    ]);
    if (a.error || b.error || c.error) setErr(errorText(a.error ?? b.error ?? c.error));
    setG(a.data as Group | null);
    setMembers((b.data ?? []) as Member[]);
    setGames((c.data ?? []) as GGame[]);
  }

  useEffect(() => {
    void load();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(fn: string, args: Record<string, unknown>, after?: () => void) {
    setErr(null);
    const { error } = await db().rpc(fn, args);
    if (error) return setErr(errorText(error));
    after?.();
    await load();
  }

  if (!g) return <div className="app">{err ? <div className="notice error">{err}</div> : <Loader inline />}</div>;
  const myRole = members.find((m) => m.user_id === session?.user.id)?.role;
  const owner = g.owner_id === session?.user.id;
  const admin = myRole === 'besitzer' || myRole === 'admin';
  // Vergangene Spiele kann man nicht mehr beitreten: sie stehen im Verlauf.
  const past = games.filter((x) => ['beendet', 'archiviert'].includes(x.status));
  const current = games.filter((x) => !['beendet', 'archiviert'].includes(x.status));

  async function share() {
    const url = appUrl(`/gruppe/${g!.invite_code}`);
    const text = t('Tritt der Gruppe "{0}" bei: {1}', { 0: g!.name, 1: url });
    if (navigator.share) {
      try { await navigator.share({ title: 'Hunt Mode', text, url }); return; } catch { /* abgebrochen */ }
    }
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const roleLabel = (r: string) => (r === 'besitzer' ? t('Besitzer') : r === 'admin' ? t('Admin') : t('Mitglied'));
  const nextGame = current[0];
  const nextLobby = nextGame && ['entwurf', 'geplant', 'lobby'].includes(nextGame.status);

  return (
    <div className="app">
      <PageHeader back="/gruppen" title={<span style={{ fontSize: 24 }}>{g.name}</span>}
        sub={t('{0} Mitglieder · du bist {1}', { 0: members.length, 1: roleLabel(myRole ?? 'mitglied') })}
        right={<button type="button" className="iconbtn" aria-label={t('Einladung teilen')} onClick={share}><Icon name="share" size={20} /></button>} />
      {err && <div className="notice error" style={{ marginBottom: 12 }}>{err}</div>}

      <div className="card row" style={{ flexWrap: 'nowrap', padding: '12px 14px' }}>
        <AvatarStack people={members.map((m) => ({ name: m.display_name, id: m.user_id }))} max={6} />
        <span className="spacer" />
        <button type="button" className="small" onClick={share} aria-label={t('Einladungs-Code')} style={{ letterSpacing: '.15em', fontVariantNumeric: 'tabular-nums' }}>
          {copied ? t('Kopiert!') : g.invite_code} <Icon name="copy" size={15} />
        </button>
      </div>

      {nextGame && (
        <div className="card" style={{ borderColor: 'rgba(96,165,250,.35)' }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <StatusChip status={nextGame.status} />
            {nextGame.start_at && <span className="small muted">{new Date(nextGame.start_at).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' })}</span>}
          </div>
          <div style={{ fontWeight: 800, marginTop: 8 }}>{nextGame.name}</div>
          {nextLobby && <div className="small muted">{t('Code {0}', { 0: nextGame.code })}</div>}
          {nextLobby
            ? <Link to={`/beitreten/${nextGame.code}`} className="button primary small block" style={{ marginTop: 10 }}>{t('Mitspielen')}</Link>
            : <Link to={`/spiel/${nextGame.id}`} className="button small block" style={{ marginTop: 10 }}>{t('Öffnen')}</Link>}
        </div>
      )}

      <Segmented value={tab} onChange={setTab} items={[
        { id: 'chat', label: t('Chat') },
        { id: 'spiele', label: t('Spiele · {0}', { 0: games.length }) },
        { id: 'mitglieder', label: t('Mitglieder') },
      ]} />

      {tab === 'chat' && (
        <div className="card">
          <MessageList filter={{ column: 'group_id', value: g.id }} channel={null} height="50dvh"
            onSend={async (body) => { const { error } = await db().rpc('send_group_message', { p_group_id: g.id, p_body: body }); if (error) throw error; }} />
        </div>
      )}

      {tab === 'spiele' && (
        <>
          <ListBox>
            {current.map((x) => {
              const lobby = ['entwurf', 'geplant', 'lobby'].includes(x.status);
              return (
                <ListRow key={x.id} icon="map" color="#ff7a45" title={x.name} sub={lobby ? t('Code {0}', { 0: x.code }) : undefined} to={lobby ? `/beitreten/${x.code}` : `/spiel/${x.id}`}>
                  <StatusChip status={x.status} />
                </ListRow>
              );
            })}
            {current.length === 0 && <div className="lrow muted small">{t('Gerade kein offenes Spiel. Erstelle ein Spiel und ordne es dieser Gruppe zu.')}</div>}
          </ListBox>
          <Link to="/neu" className="button block" style={{ marginBottom: 12 }}><Icon name="plus" size={18} /> {t('Spiel erstellen')}</Link>
          {past.length > 0 && (
            <>
              <SectionTitle>{t('Verlauf')}</SectionTitle>
              <ListBox>
                {past.map((x) => (
                  <ListRow key={x.id} icon="flag" title={x.name} sub={x.start_at ? new Date(x.start_at).toLocaleDateString(locale()) : undefined} to={`/spiel/${x.id}/live`} value={t('Ergebnis')} />
                ))}
              </ListBox>
            </>
          )}
        </>
      )}

      {tab === 'mitglieder' && (
        <>
          <ListBox>
            {members.map((m) => (
              <ListRow key={m.user_id} title={m.display_name} sub={`@${m.username}`}>
                <span style={{ order: -1 }}><Avatar name={m.display_name} id={m.user_id} size={42} /></span>
                <Chip tone={m.role === 'besitzer' ? 'r' : m.role === 'admin' ? 'b' : ''}>{roleLabel(m.role)}</Chip>
                {owner && m.user_id !== session?.user.id && (
                  <select aria-label={t('Rolle {0}', { 0: m.display_name })} value="" style={{ width: 52, minHeight: 36, padding: '0 6px' }} onChange={(e) => {
                    const v = e.target.value;
                    if (v === 'entfernen') void run('remove_group_member', { p_group_id: g.id, p_user_id: m.user_id });
                    else if (v) void run('set_group_member_role', { p_group_id: g.id, p_user_id: m.user_id, p_role: v });
                  }}>
                    <option value="">…</option>
                    <option value="admin">{t('Admin')}</option>
                    <option value="mitglied">{t('Mitglied')}</option>
                    <option value="besitzer">{t('Besitz übertragen')}</option>
                    <option value="entfernen">{t('Entfernen')}</option>
                  </select>
                )}
                {!owner && admin && m.role === 'mitglied' && (
                  <button className="small ghost" onClick={() => run('remove_group_member', { p_group_id: g.id, p_user_id: m.user_id })}>{t('Entfernen')}</button>
                )}
              </ListRow>
            ))}
          </ListBox>
          {owner && (
            <label className="check card" style={{ marginBottom: 12 }}>
              <input type="checkbox" checked={g.members_can_create_games}
                onChange={async (e) => { await db().from('groups').update({ members_can_create_games: e.target.checked }).eq('id', g.id); await load(); }} />
              <span>{t('Alle Mitglieder dürfen Gruppenspiele erstellen')}</span>
            </label>
          )}
          {!owner && <button className="ghost block" onClick={() => setLeaveAsk(true)}>{t('Gruppe verlassen')}</button>}
          {/* Verlassen erst nach Bestätigen. */}
          <Sheet open={leaveAsk} onClose={() => setLeaveAsk(false)} title={t('Gruppe verlassen?')}>
            <div className="stack">
              <p className="muted" style={{ margin: 0 }}>{t('Du siehst danach den Chat und die Spiele von „{0}“ nicht mehr. Zurück kommst du nur wieder mit dem Gruppen-Code.', { 0: g.name })}</p>
              <button className="danger block" onClick={() => { setLeaveAsk(false); void run('leave_group', { p_group_id: g.id }, () => navigate('/gruppen')); }}>{t('Ja, Gruppe verlassen')}</button>
              <button className="ghost block" onClick={() => setLeaveAsk(false)}>{t('Abbrechen')}</button>
            </div>
          </Sheet>
          {owner && <button className="ghost block danger-text" onClick={() => { if (confirm(t('Gruppe wirklich löschen?'))) void run('delete_group', { p_group_id: g.id }, () => navigate('/gruppen')); }}>{t('Gruppe löschen')}</button>}
        </>
      )}
    </div>
  );
}
