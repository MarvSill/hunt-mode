import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Icon, { type IconName } from '../components/Icon';
import { useAuth } from '../lib/auth';
import { STATUS_LABELS, deleteGame, joinGame, myGames, type Game } from '../lib/games';
import { errorText } from '../lib/supabase';
import VersionTag from '../components/VersionTag';
import UpdateBox from '../components/UpdateBox';
import ReplayAsk from '../components/ReplayAsk';
import { myFriends, myInvites, respondInvite, type Invite } from '../lib/friends';
import Loader from '../components/Loader';
import { Avatar, Chip, CodeBoxes, EmptyState, ListBox, ListRow, SectionTitle, Sheet, StatusChip } from '../components/ui';
import { t, locale } from '../i18n';

const LIVE = ['vorsprung', 'laeuft', 'pausiert', 'finale'];
const DONE = ['beendet', 'archiviert'];
/** Laufende Spiele lassen sich nicht löschen (die Datenbank lehnt es ab). */
const RUNNING = ['vorsprung', 'laeuft', 'pausiert', 'finale'];

export default function HomePage() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [games, setGames] = useState<Game[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [showOld, setShowOld] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [replayOf, setReplayOf] = useState<Game | null>(null);

  const [invites, setInvites] = useState<Invite[]>([]);
  const [requests, setRequests] = useState(0);
  const [inviteBusy, setInviteBusy] = useState(false);

  useEffect(() => {
    myGames().then(setGames, (e) => setError(errorText(e)));
    // Einladungen und Freundschaftsanfragen: beim Öffnen und alle 15 s.
    const check = () => {
      void myInvites().then(setInvites, () => undefined);
      void myFriends().then((l) => setRequests(l.filter((f) => f.kind === 'an_mich').length), () => undefined);
    };
    check();
    const timer = setInterval(check, 15000);
    return () => clearInterval(timer);
  }, []);

  async function answer(inv: Invite, accept: boolean) {
    setInviteBusy(true);
    setJoinError(null);
    try {
      await respondInvite(inv.game_id, accept);
      setInvites((l) => l.filter((x) => x.game_id !== inv.game_id));
      if (accept) navigate(`/spiel/${inv.game_id}`);
    } catch (err) {
      setJoinError(errorText(err));
    } finally {
      setInviteBusy(false);
    }
  }

  async function join(e: FormEvent) {
    e.preventDefault();
    setJoinError(null);
    setJoining(true);
    try {
      const g = await joinGame(code);
      navigate(`/spiel/${g.id}`);
    } catch (err) {
      setJoinError(errorText(err));
    } finally {
      setJoining(false);
    }
  }

  const live = games?.filter((g) => LIVE.includes(g.status)) ?? [];
  const open = games?.filter((g) => !LIVE.includes(g.status) && !DONE.includes(g.status)) ?? [];
  const done = games?.filter((g) => DONE.includes(g.status)) ?? [];

  const forYou = invites.length + requests;
  // Schnell nochmal: die letzten vergangenen Spiele, jeder Name nur einmal.
  const recent = done.filter((g, i) => done.findIndex((x) => x.name === g.name) === i).slice(0, 6);

  async function remove(g: Game) {
    try {
      await deleteGame(g.id);
      setGames((list) => (list ?? []).filter((x) => x.id !== g.id));
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <div className="app with-nav">
      <div className="page-head">
        <Link to="/profil" aria-label={t('Profil')} style={{ textDecoration: 'none' }}><Avatar name={profile?.display_name ?? '?'} id={profile?.user_id} size={44} /></Link>
        <div className="spacer">
          <div className="muted small">{greeting()}</div>
          <div style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.15 }}>{profile?.display_name}</div>
        </div>
        {forYou > 0 && (
          <button type="button" className="iconbtn" aria-label={t('{0} neu für dich', { 0: forYou })} onClick={() => document.getElementById('fuer-dich')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
            <Icon name="bell" /><span className="dot">{forYou}</span>
          </button>
        )}
        <Link to="/hilfe" className="iconbtn" aria-label={t('So funktioniert\'s')}><Icon name="help" /></Link>
      </div>

      <UpdateBox />

      {live.map((g) => (
        <Link key={g.id} to={`/spiel/${g.id}/live`} className="hero">
          <div className="row" style={{ justifyContent: 'space-between' }}><StatusChip status="laeuft">● {STATUS_LABELS[g.status]}</StatusChip></div>
          <div className="hero-title">{g.name}</div>
          <div className="small muted">{t('Das Spiel läuft. Tippe, um weiterzuspielen.')}</div>
          <span className="button white block" style={{ marginTop: 14 }}><Icon name="play" size={18} /> {t('Zurück ins Spiel')}</span>
        </Link>
      ))}

      <div className="tiles2">
        <Link to="/neu" className="tile2 primary">
          <span className="ri" style={{ background: 'rgba(255,255,255,.2)', color: '#fff' }}><Icon name="plus" size={24} /></span>
          <span><strong>{t('Erstellen')}</strong><span className="small">{t('Neues Spiel planen')}</span></span>
        </Link>
        <button type="button" className="tile2" onClick={() => { setJoinError(null); setJoinOpen(true); }}>
          <span className="ri" style={{ background: 'var(--surface-2)', color: 'var(--blue)' }}><Icon name="join" size={24} /></span>
          <span><strong>{t('Beitreten')}</strong><span className="small muted">{t('Mit Code vom Host')}</span></span>
        </button>
      </div>
      <Link to="/probespiel" className="sim-entry">
        <span className="ri" style={{ background: 'rgba(52,211,153,.14)', color: 'var(--green)' }}><Icon name="play" size={20} /></span>
        <span className="spacer"><strong>{t('Probespiel ansehen')}</strong><span className="small muted">{t('Der Computer spielt, du schaust zu')}</span></span>
        <Icon name="chevron" size={18} />
      </Link>

      <Sheet open={joinOpen} onClose={() => setJoinOpen(false)} title={t('Spiel beitreten')}>
        <form className="stack" onSubmit={join}>
          <div className="muted small">{t('Gib den 6-stelligen Code ein, den dir der Host geschickt hat. Oder öffne einfach seinen Einladungslink.')}</div>
          <CodeBoxes value={code} onChange={setCode} autoFocus label={t('6-stelliger Code')} />
          {joinError && <div className="notice error small">{joinError}</div>}
          <button className="primary block" disabled={joining || code.length !== 6}>{t('Beitreten')}</button>
        </form>
      </Sheet>

      {forYou > 0 && (
        <div id="fuer-dich">
          <SectionTitle right={<Chip tone="r">{t('{0} neu', { 0: forYou })}</Chip>}>{t('Für dich')}</SectionTitle>
          {invites.map((inv) => (
            <div key={inv.game_id} className="card invite-card" role="status">
              <div className="row" style={{ flexWrap: 'nowrap', gap: 12 }}>
                <Avatar name={inv.host_name ?? inv.game_name} size={42} />
                <div className="spacer">
                  <strong>{inv.host_name ? t('{0} lädt dich ein', { 0: inv.host_name }) : t('Du bist eingeladen')}</strong>
                  <div className="small muted">„{inv.game_name}“{inv.start_at && ` · ${new Date(inv.start_at).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' })}`}</div>
                </div>
              </div>
              <div className="row" style={{ marginTop: 12, flexWrap: 'nowrap' }}>
                <button className="primary small spacer" disabled={inviteBusy} onClick={() => answer(inv, true)}>{t('Annehmen')}</button>
                <button className="small spacer" disabled={inviteBusy} onClick={() => answer(inv, false)}>{t('Ablehnen')}</button>
              </div>
            </div>
          ))}
          {requests > 0 && (
            <ListBox>
              <ListRow icon="friends" color="#c084fc" to="/freunde?tab=anfragen" title={t('{0} Freundschaftsanfrage(n)', { 0: requests })} sub={t('Tippe, um anzunehmen.')} />
            </ListBox>
          )}
          {joinError && !joinOpen && <div className="notice error small">{joinError}</div>}
        </div>
      )}

      {recent.length > 0 && (
        <>
          <SectionTitle>{t('Schnell nochmal')}</SectionTitle>
          <div className="chips-row">
            {recent.map((g) => <button key={g.id} type="button" onClick={() => setReplayOf(g)}><Icon name="replay" size={16} /> {g.name}</button>)}
          </div>
          {replayOf && <ReplayAsk gameId={replayOf.id} name={replayOf.name} onClose={() => setReplayOf(null)} />}
        </>
      )}

      <SectionTitle right={done.length > 0 ? <button type="button" onClick={() => setShowOld((v) => !v)}>{showOld ? t('Nur aktuelle') : t('Vergangene ({0})', { 0: done.length })}</button> : undefined}>
        {showOld ? t('Vergangene Spiele') : t('Meine Spiele')}
      </SectionTitle>
      {error && <div className="notice error">{error}</div>}
      {games === null && !error && <Loader inline />}
      {games?.length === 0 && (
        <EmptyState icon="map" title={t('Noch keine Spiele')} text={t('Erstelle ein Spiel oder tritt mit dem Code eines Freundes bei.')}>
          <div style={{ marginTop: 10 }}><Link to="/hilfe">{t('So funktioniert Hunt Mode')}</Link></div>
        </EmptyState>
      )}
      {!showOld && games && games.length > 0 && open.length === 0 && <p className="muted small" style={{ margin: '0 4px 8px' }}>{t('Gerade kein Spiel geplant.')}</p>}
      {!showOld && open.length > 0 && <ListBox>{open.map((g) => <GameRow key={g.id} g={g} me={profile?.user_id} onDelete={RUNNING.includes(g.status) ? undefined : () => void remove(g)} />)}</ListBox>}
      {showOld && (
        <ListBox>
          {done.map((g) => (
            <GameRow key={g.id} g={g} me={profile?.user_id} onDelete={() => void remove(g)} />
          ))}
        </ListBox>
      )}
      <VersionTag />
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 11 ? t('Guten Morgen') : h < 18 ? t('Hallo') : t('Guten Abend');
}

function GameRow({ g, me, onDelete }: { g: Game; me?: string; onDelete?: () => void }) {
  const done = DONE.includes(g.status);
  const host = g.host_id === me;
  const [ask, setAsk] = useState(false);
  const [replay, setReplay] = useState(false);
  if (ask && onDelete) {
    return (
      <div className="lrow" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
        <strong>{t('„{0}“ löschen?', { 0: g.name })}</strong>
        <span className="small muted">{host ? t('Das Spiel wird für alle gelöscht, mit Karte, Pings und Wiederholung. Das lässt sich nicht rückgängig machen.') : t('Das Spiel verschwindet aus deiner Liste.')}</span>
        <div className="row">
          <button className="danger small" onClick={() => { setAsk(false); onDelete(); }}>{t('Ja, löschen')}</button>
          <button className="ghost small" onClick={() => setAsk(false)}>{t('Abbrechen')}</button>
        </div>
      </div>
    );
  }
  const when = g.start_at ? new Date(g.start_at).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' }) : null;
  return (
    <>
    {replay && <ReplayAsk gameId={g.id} name={g.name} onClose={() => setReplay(false)} />}
    <SwipeReveal actions={[
      ...(done ? [{ key: 'replay', icon: 'replay' as const, label: t('Nochmal'), onClick: () => setReplay(true) }] : []),
      ...(onDelete ? [{ key: 'del', icon: 'trash' as const, label: t('Löschen'), onClick: () => setAsk(true) }] : []),
    ]}>
    <Link to={done ? `/spiel/${g.id}/live` : `/spiel/${g.id}`} className="lrow">
      <span className="ri" style={{ background: 'var(--surface-2)', color: done ? 'var(--muted)' : 'var(--red-2)' }}><Icon name="map" size={19} /></span>
      <span className="spacer">
        <span className="t">{g.name}</span>
        <span className="s">{[!done && t('Code {0}', { 0: g.code }), host && t('du bist Host'), when].filter(Boolean).join(' · ')}</span>
        <span style={{ marginTop: 6 }}><StatusChip status={g.status} /></span>
      </span>
      <span className="chev"><Icon name="chevron" size={19} /></span>
    </Link>
    </SwipeReveal>
    </>
  );
}

/**
 * Zur Seite wischen (nach rechts oder links) zeigt dahinter die Knöpfe (Nochmal spielen, Löschen), wie in Mail-Apps.
 * Auf der Zeile selbst stehen keine Knöpfe, damit sie ruhig aussieht. Kurzes Antippen öffnet sie wie bisher.
 */
interface SwipeAction { key: string; icon: IconName; label: string; onClick: () => void }
function SwipeReveal({ actions, children }: { actions: SwipeAction[]; children: ReactNode }) {
  const W = 84 * actions.length;
  const start = useRef<{ x: number; y: number; base: number; id: number } | null>(null);
  const moved = useRef(false);
  const [dx, setDx] = useState(0);
  const [drag, setDrag] = useState(false);
  if (actions.length === 0) return <>{children}</>;
  const side = dx > 0 ? 'left' : dx < 0 ? 'right' : null;
  return (
    <div className="swipe-reveal">
      {side && (
        <div className={`swipe-acts ${side}`} style={{ width: Math.max(W, Math.abs(dx)) }}>
          {actions.map((a) => (
            <button key={a.key} type="button" className={`swipe-del ${a.key}`} onClick={() => { setDx(0); a.onClick(); }}>
              <Icon name={a.icon} size={20} /><span>{a.label}</span>
            </button>
          ))}
        </div>
      )}
      <div className="swipe-front" style={{ transform: `translateX(${dx}px)`, transition: drag ? 'none' : 'transform .2s' }}
        onPointerDown={(e) => { start.current = { x: e.clientX, y: e.clientY, base: dx, id: e.pointerId }; moved.current = false; }}
        onPointerMove={(e) => {
          const s = start.current;
          if (!s || s.id !== e.pointerId) return;
          const x = e.clientX - s.x;
          if (!moved.current && (Math.abs(x) < 10 || Math.abs(x) < Math.abs(e.clientY - s.y))) return;
          moved.current = true;
          setDrag(true);
          setDx(Math.max(-W * 1.4, Math.min(W * 1.4, s.base + x)));
        }}
        onPointerUp={() => {
          start.current = null;
          setDrag(false);
          setDx((v) => (Math.abs(v) > W / 2 ? Math.sign(v) * W : 0));
        }}
        onPointerCancel={() => { start.current = null; setDrag(false); setDx((v) => (Math.abs(v) > W / 2 ? Math.sign(v) * W : 0)); }}
        onClickCapture={(e) => {
          // Nach dem Wischen kein Öffnen; ist „Löschen“ sichtbar, schliesst ein Tippen die Zeile wieder.
          if (moved.current || dx !== 0) { e.preventDefault(); e.stopPropagation(); moved.current = false; if (dx !== 0 && !drag) setDx(0); }
        }}
      >
        {children}
      </div>
    </div>
  );
}
