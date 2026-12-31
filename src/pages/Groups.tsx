import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { db, errorText } from '../lib/supabase';
import Icon from '../components/Icon';
import Loader from '../components/Loader';
import { AvatarStack, EmptyState, PageHeader, SectionTitle, Sheet, StatusChip } from '../components/ui';
import { t, locale } from '../i18n';

interface Group { id: string; name: string; description: string | null; invite_code: string; owner_id: string }
interface Member { user_id: string; display_name: string }
interface GGame { id: string; name: string; status: string; start_at: string | null }
interface Info { members: Member[]; last: { sender_name: string | null; body: string } | null; next: GGame | null }

const DONE = ['beendet', 'archiviert'];

/** Gruppen: Karten mit Mitgliedern, letzter Nachricht und nächstem Spiel. Neu über „+“, Beitreten mit Code unten. */
export default function GroupsPage() {
  const { code: urlCode } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [info, setInfo] = useState<Record<string, Info>>({});
  const [name, setName] = useState('');
  const [code, setCode] = useState(urlCode ?? '');
  const [err, setErr] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);

  async function load() {
    const { data, error } = await db().from('groups').select('*').order('created_at', { ascending: false });
    if (error) return setErr(errorText(error));
    const list = data as Group[];
    setGroups(list);
    if (list.length === 0) return;
    const ids = list.map((g) => g.id);
    const [msgs, ...rest] = await Promise.all([
      db().from('messages').select('group_id,sender_name,body,id').in('group_id', ids).order('id', { ascending: false }).limit(200),
      ...list.flatMap((g) => [db().rpc('group_roster', { p_group_id: g.id }), db().rpc('group_games', { p_group_id: g.id })]),
    ]);
    const next: Record<string, Info> = {};
    list.forEach((g, i) => {
      const members = ((rest[i * 2]?.data ?? []) as Member[]);
      const games = ((rest[i * 2 + 1]?.data ?? []) as GGame[]).filter((x) => !DONE.includes(x.status));
      const last = ((msgs.data ?? []) as { group_id: string; sender_name: string | null; body: string }[]).find((m) => m.group_id === g.id) ?? null;
      next[g.id] = { members, last, next: games[0] ?? null };
    });
    setInfo(next);
  }

  useEffect(() => {
    void load();
  }, []);

  async function create() {
    setErr(null);
    const { data, error } = await db().rpc('create_group', { p_name: name, p_description: null });
    if (error) return setErr(errorText(error));
    navigate(`/gruppen/${(data as Group).id}`);
  }

  async function join(c = code) {
    setErr(null);
    const { data, error } = await db().rpc('join_group', { p_code: c.trim() });
    if (error) return setErr(errorText(error));
    navigate(`/gruppen/${(data as Group).id}`);
  }

  useEffect(() => {
    if (urlCode && /^\d{8}$/.test(urlCode)) void join(urlCode);
  }, [urlCode]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="app with-nav">
      <PageHeader title={t('Gruppen')} sub={t('Eure feste Crew: Chat und gemeinsame Spiele.')}
        right={<button type="button" className="iconbtn p" aria-label={t('Neue Gruppe')} onClick={() => setNewOpen(true)}><Icon name="plus" /></button>} />
      {err && <div className="notice error" style={{ marginBottom: 12 }}>{err}</div>}
      {groups === null && !err && <Loader inline />}
      {groups?.length === 0 && (
        <EmptyState icon="users" title={t('Noch keine Gruppe')} text={t('Eine Gruppe ist deine feste Crew: ihr habt einen Chat, seht eure Spiele und ladet euch schnell ein.')}>
          <button className="primary" style={{ marginTop: 14 }} onClick={() => setNewOpen(true)}><Icon name="plus" size={18} /> {t('Gruppe erstellen')}</button>
        </EmptyState>
      )}
      {groups?.map((g) => {
        const i = info[g.id];
        return (
          <Link key={g.id} to={`/gruppen/${g.id}`} className="gcard">
            <div className="row" style={{ flexWrap: 'nowrap', gap: 12 }}>
              <span className="ri" style={{ width: 48, height: 48, borderRadius: 15, background: 'linear-gradient(135deg,#243044,#1b2331)', color: 'var(--red-2)' }}><Icon name="users" size={24} /></span>
              <div className="spacer" style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 800 }}>{g.name}</div>
                <div className="small muted" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {i?.last ? <><b style={{ color: 'var(--text)' }}>{i.last.sender_name ?? '?'}:</b> {i.last.body}</> : t('Noch keine Nachrichten')}
                </div>
              </div>
              <Icon name="chevron" />
            </div>
            <div className="row" style={{ justifyContent: 'space-between', marginTop: 12, flexWrap: 'nowrap' }}>
              {i ? <AvatarStack people={i.members.map((m) => ({ name: m.display_name, id: m.user_id }))} /> : <span />}
              {i?.next
                ? <StatusChip status={i.next.status}>{i.next.name}{i.next.start_at ? ` · ${new Date(i.next.start_at).toLocaleString(locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</StatusChip>
                : i && <StatusChip status="">{t('kein Spiel geplant')}</StatusChip>}
            </div>
          </Link>
        );
      })}

      <SectionTitle>{t('Gruppe beitreten')}</SectionTitle>
      <div className="card stack">
        <div className="small muted">{t('8-stelliger Code aus der Einladung')}</div>
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <input className="spacer" aria-label={t('Gruppen-Code')} inputMode="numeric" placeholder="00000000" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} maxLength={8} style={{ letterSpacing: '.2em', fontWeight: 700 }} />
          <button disabled={code.length !== 8} onClick={() => join()}>{t('Beitreten')}</button>
        </div>
      </div>

      <Sheet open={newOpen} onClose={() => setNewOpen(false)} title={t('Neue Gruppe')}>
        <div className="stack">
          <input aria-label={t('Gruppenname')} placeholder={t('Name (3 bis 40 Zeichen)')} value={name} maxLength={40} autoFocus onChange={(e) => setName(e.target.value)} />
          <button className="primary block" disabled={name.trim().length < 3} onClick={create}>{t('Gruppe erstellen')}</button>
          <p className="muted small" style={{ margin: 0 }}>{t('Danach bekommst du einen Code und einen Link für deine Freunde.')}</p>
        </div>
      </Sheet>
    </div>
  );
}
