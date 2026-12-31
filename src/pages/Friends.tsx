import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { addFriend, inviteFriends, myFriends, removeFriend, respondFriend, type Friend } from '../lib/friends';
import { myGames, type Game } from '../lib/games';
import { errorText } from '../lib/supabase';
import Loader from '../components/Loader';
import Icon from '../components/Icon';
import { Avatar, EmptyState, ListBox, ListRow, PageHeader, Segmented, Sheet, StatusChip } from '../components/ui';
import { t } from '../i18n';

type Tab = 'freunde' | 'anfragen' | 'gesendet';
const OPEN = ['entwurf', 'geplant', 'lobby'];

/** Freunde: als Karten, mit Reitern für Anfragen und Gesendetes. Einladen geht direkt in ein offenes eigenes Spiel. */
export default function FriendsPage() {
  const { profile } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = (['freunde', 'anfragen', 'gesendet'].includes(params.get('tab') ?? '') ? params.get('tab') : 'freunde') as Tab;
  const setTab = (v: Tab) => setParams(v === 'freunde' ? {} : { tab: v }, { replace: true });
  const [list, setList] = useState<Friend[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [menu, setMenu] = useState<Friend | null>(null);
  const [inviteFor, setInviteFor] = useState<Friend | null>(null);

  const load = () => myFriends().then(setList, (e) => setMsg({ ok: false, text: errorText(e) }));
  useEffect(() => { void load(); }, []);

  async function run(fn: () => Promise<unknown>, ok?: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg({ ok: true, text: ok });
      await load();
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  const requests = list?.filter((f) => f.kind === 'an_mich') ?? [];
  const friends = list?.filter((f) => f.kind === 'freund') ?? [];
  const waiting = list?.filter((f) => f.kind === 'von_mir') ?? [];
  const nothing = list !== null && list.length === 0;

  return (
    <div className="app with-nav">
      <PageHeader title={t('Freunde')} sub={t('Lade sie mit einem Tipp in deine Spiele ein.')}
        right={<button type="button" className="iconbtn p" aria-label={t('Freund hinzufügen')} onClick={() => setAddOpen(true)}><Icon name="plus" /></button>} />
      {msg && <div className={`notice ${msg.ok ? 'success' : 'error'}`} style={{ marginBottom: 12 }} onClick={() => setMsg(null)}>{msg.text}</div>}
      {list === null && <Loader inline />}

      {nothing && (
        <>
          <EmptyState icon="friends" title={t('Noch keine Freunde')} text={t('Mit Freunden lädst du Leute mit einem Tipp in dein Spiel ein, ganz ohne Code.')} />
          <ListBox>
            <ListRow icon="search" color="#ff8c42" title={t('Benutzernamen suchen')} sub={t('z. B. @anna, dann „Anfrage senden“')} onClick={() => setAddOpen(true)} />
            <ListRow icon="share" color="#ff8c42" title={t('Oder deinen teilen')} sub={t('Dein Name: @{0}', { 0: profile?.username ?? '' })} onClick={() => void shareName(profile?.username)} />
            <ListRow icon="check" color="#ff8c42" title={t('Annehmen, fertig')} sub={t('Ab dann einfach einladen')} />
          </ListBox>
        </>
      )}

      {list && !nothing && (
        <>
          <Segmented value={tab} onChange={setTab} items={[
            { id: 'freunde', label: t('Freunde · {0}', { 0: friends.length }) },
            { id: 'anfragen', label: t('Anfragen'), badge: requests.length },
            { id: 'gesendet', label: t('Gesendet') },
          ]} />

          {tab === 'freunde' && (
            <div className="fcards">
              {friends.map((f) => (
                <div key={f.user_id} className="fcard">
                  <button type="button" className="menu" aria-label={t('Mehr zu {0}', { 0: f.display_name })} onClick={() => setMenu(f)}><Icon name="more" size={20} /></button>
                  <Avatar name={f.display_name} id={f.user_id} size={56} />
                  <strong style={{ marginTop: 8 }}>{f.display_name}</strong>
                  <span className="small muted">@{f.username}</span>
                  <button type="button" className="small block" style={{ marginTop: 10 }} onClick={() => setInviteFor(f)}>{t('Einladen')}</button>
                </div>
              ))}
              <button type="button" className="fcard add" onClick={() => setAddOpen(true)}>
                <Icon name="friends" size={30} />
                <strong style={{ color: 'var(--text)', marginTop: 8 }}>{t('Freund hinzufügen')}</strong>
                <span className="small">{t('per Benutzername')}</span>
              </button>
            </div>
          )}

          {tab === 'anfragen' && (requests.length === 0
            ? <p className="muted small" style={{ margin: '4px' }}>{t('Keine offenen Anfragen.')}</p>
            : (
              <ListBox>
                {requests.map((f) => (
                  <ListRow key={f.user_id} title={f.display_name} sub={t('@{0} möchte dich hinzufügen', { 0: f.username })}>
                    <span style={{ order: -1 }}><Avatar name={f.display_name} id={f.user_id} size={44} /></span>
                    <button className="primary small" disabled={busy} onClick={() => run(() => respondFriend(f.user_id, true), t('{0} ist jetzt dein Freund.', { 0: f.display_name }))}>{t('Annehmen')}</button>
                    <button className="ghost small" disabled={busy} aria-label={t('Ablehnen')} onClick={() => run(() => respondFriend(f.user_id, false))}><Icon name="x" size={18} /></button>
                  </ListRow>
                ))}
              </ListBox>
            ))}

          {tab === 'gesendet' && (waiting.length === 0
            ? <p className="muted small" style={{ margin: '4px' }}>{t('Keine gesendeten Anfragen offen.')}</p>
            : (
              <ListBox>
                {waiting.map((f) => (
                  <ListRow key={f.user_id} title={f.display_name} sub={t('@{0} · wartet auf Antwort', { 0: f.username })}>
                    <span style={{ order: -1 }}><Avatar name={f.display_name} id={f.user_id} size={44} /></span>
                    <button className="ghost small" disabled={busy} onClick={() => run(() => removeFriend(f.user_id))}>{t('Zurückziehen')}</button>
                  </ListRow>
                ))}
              </ListBox>
            ))}
        </>
      )}

      <AddSheet open={addOpen} onClose={() => setAddOpen(false)} username={profile?.username} onDone={(text) => { setMsg({ ok: true, text }); void load(); setTab('gesendet'); }} />

      <Sheet open={!!menu} onClose={() => setMenu(null)} title={menu?.display_name ?? ''}>
        {menu && (
          <div className="stack">
            <div className="muted small">@{menu.username}</div>
            <button className="block" onClick={() => { setInviteFor(menu); setMenu(null); }}>{t('In ein Spiel einladen')}</button>
            <button className="danger block" disabled={busy} onClick={() => { const f = menu; setMenu(null); void run(() => removeFriend(f.user_id), t('{0} ist nicht mehr dein Freund.', { 0: f.display_name })); }}>{t('Freund entfernen')}</button>
          </div>
        )}
      </Sheet>

      <InviteSheet friend={inviteFor} onClose={() => setInviteFor(null)} onDone={(text) => setMsg({ ok: true, text })} />
    </div>
  );
}

async function shareName(username?: string) {
  if (!username) return;
  const text = t('Füge mich in Hunt Mode als Freund hinzu: @{0}', { 0: username });
  if (navigator.share) {
    try { await navigator.share({ title: 'Hunt Mode', text }); return; } catch { /* abgebrochen */ }
  }
  try { await navigator.clipboard.writeText(`@${username}`); } catch { /* egal */ }
}

function AddSheet({ open, onClose, username, onDone }: { open: boolean; onClose: () => void; username?: string; onDone: (text: string) => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function add(e: FormEvent) {
    e.preventDefault();
    const n = name.trim().replace(/^@/, '');
    if (!n) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await addFriend(n);
      setName('');
      onClose();
      onDone(r === 'freunde' ? t('Ihr seid jetzt Freunde.') : t('Anfrage an @{0} gesendet.', { 0: n }));
    } catch (e2) {
      setErr(errorText(e2));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title={t('Freund hinzufügen')}>
      <form className="stack" onSubmit={add}>
        <input aria-label={t('Benutzername')} placeholder={t('Benutzername, z. B. @anna')} value={name} autoCapitalize="none" autoCorrect="off" autoFocus
          onChange={(e) => setName(e.target.value.toLowerCase())} maxLength={21} />
        {err && <div className="notice error small">{err}</div>}
        <button className="primary block" disabled={busy || name.trim().replace(/^@/, '').length < 3}>{t('Anfrage senden')}</button>
        {username && (
          <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 0 }}>
            <div className="spacer"><div className="small muted">{t('Dein Benutzername')}</div><div style={{ fontWeight: 800, fontSize: 18 }}>@{username}</div></div>
            <button type="button" className="small" onClick={() => void shareName(username)}><Icon name="share" size={17} /> {t('Teilen')}</button>
          </div>
        )}
      </form>
    </Sheet>
  );
}

/** Freund in ein eigenes offenes Spiel einladen (Lobby, geplant oder noch ohne Karte). */
function InviteSheet({ friend, onClose, onDone }: { friend: Friend | null; onClose: () => void; onDone: (text: string) => void }) {
  const { profile } = useAuth();
  const [games, setGames] = useState<Game[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!friend) return;
    setErr(null);
    myGames().then((l) => setGames(l.filter((g) => g.host_id === profile?.user_id && OPEN.includes(g.status))), (e) => setErr(errorText(e)));
  }, [friend, profile?.user_id]);
  async function invite(g: Game) {
    if (!friend) return;
    setErr(null);
    try {
      await inviteFriends(g.id, [friend.user_id]);
      onClose();
      onDone(t('{0} ist zu „{1}“ eingeladen.', { 0: friend.display_name, 1: g.name }));
    } catch (e) {
      setErr(errorText(e));
    }
  }
  return (
    <Sheet open={!!friend} onClose={onClose} title={t('{0} einladen', { 0: friend?.display_name ?? '' })}>
      {games === null && !err && <Loader inline />}
      {err && <div className="notice error small">{err}</div>}
      {games && games.length === 0 && (
        <div className="stack">
          <p className="muted" style={{ margin: 0 }}>{t('Du hast gerade kein offenes Spiel. Erstelle eins, dann kannst du {0} direkt einladen.', { 0: friend?.display_name ?? '' })}</p>
          <Link to="/neu" className="button primary block">{t('Spiel erstellen')}</Link>
        </div>
      )}
      {games && games.length > 0 && (
        <>
          <p className="muted small" style={{ marginTop: 0 }}>{t('In welches Spiel?')}</p>
          <ListBox>
            {games.map((g) => (
              <ListRow key={g.id} icon="map" color="#ff7a45" title={g.name} sub={t('Code {0}', { 0: g.code })} onClick={() => void invite(g)}>
                <StatusChip status={g.status} />
              </ListRow>
            ))}
          </ListBox>
        </>
      )}
    </Sheet>
  );
}
