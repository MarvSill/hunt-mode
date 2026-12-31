import { useState } from 'react';
import { api, clock, countdown, SOURCE_LABELS, STATE_LABELS, TRANSPORT_LABELS, uploadProof, type GameState } from '../lib/engine';
import { colorFor, Confirm, nameOf, nameTag, type PanelProps } from './common';
import Icon from '../components/Icon';
import { Ring, TagAvatar } from '../components/ui';
import { t } from '../i18n';

/** Fang melden: Fenster von unten, Spieler antippen. Beim Spieler erscheint sofort die Frage. */
export function ClaimSheet({ s, act, pos, onClose }: Pick<PanelProps, 's' | 'act' | 'pos'> & { onClose: () => void }) {
  const g = s.game;
  const free = s.participants.filter((p) => p.role === 'spieler' && ['aktiv', 'ausserhalb', 'notfall'].includes(p.state));
  const live = ['laeuft', 'finale'].includes(g.status) && !g.paused;
  return (
    <div className="overlay sheet" role="dialog" aria-label={t('Fang melden')} onClick={onClose}>
      <div className="card stack sheet-card" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <strong style={{ fontSize: 22 }}>{t('Wen hast du gefangen?')}</strong>
        <span className="small muted">{t('Beim Spieler erscheint sofort die Frage. Bestätigt er, ist er gefangen. Lehnt er ab, gilt der Fang nicht.')}</span>
        <div className="pick-grid">
          {free.filter((p) => p.state !== 'notfall').map((p) => (
            <button key={p.id} type="button" className="pick" disabled={!live} onClick={() => {
              onClose();
              void act(() => api.catchClaim(g.id, p.id, pos?.lat, pos?.lng), t('Fang gemeldet. {0} muss bestätigen.', { 0: p.tag ?? p.name }));
            }}>
              <TagAvatar tag={p.tag ?? '?'} color={colorFor(s, p.id)} size={46} />
              <strong>{nameTag(s, p.id)}</strong>
              <span className="tiny muted">{p.protected ? t('geschützt') : STATE_LABELS[p.state] ?? p.state}</span>
            </button>
          ))}
        </div>
        {free.length === 0 && <div className="muted small">{t('Kein Spieler ist mehr frei.')}</div>}
        <button type="button" className="ghost block" onClick={onClose}>{t('Abbrechen')}</button>
      </div>
    </div>
  );
}

/** Wie viel vom Ping-Abstand bis zum nächsten Ping noch übrig ist (für den Ring). */
export function pingLeft(g: GameState['game'], next: string | null | undefined, now: number) {
  if (!next) return 0;
  const total = (g.config.ping.interval_minutes || 1) * 60000;
  return Math.max(0, new Date(next).getTime() - now) / total;
}

export default function HunterPanel({ s, now, act, pos, onBlitz }: PanelProps & { onBlitz?: () => void }) {
  const g = s.game;
  const cfg = g.config;
  const [claimOpen, setClaimOpen] = useState(false);
  const players = s.participants.filter((p) => p.role === 'spieler');
  const free = players.filter((p) => ['aktiv', 'ausserhalb', 'notfall'].includes(p.state));
  const running = s.speedhunts.filter((x) => x.status === 'laeuft');
  const live = ['laeuft', 'finale'].includes(g.status) && !g.paused;
  const myProof = s.catches.filter((c) => c.hunter_id === s.me.id && c.status === 'wartet_auf_beweis');
  const myPending = s.catches.filter((c) => c.hunter_id === s.me.id && c.status === 'wartet_auf_bestaetigung');

  const myRejected = s.catches.filter((c) => c.hunter_id === s.me.id && c.status === 'abgelehnt' && now - new Date(c.at).getTime() < 10 * 60000);

  return (
    <div className="stack">
      {claimOpen && <ClaimSheet s={s} act={act} pos={pos} onClose={() => setClaimOpen(false)} />}
      {g.status === 'vorsprung' && <div className="notice">{t('Vorsprung der Spieler. Die Jagd beginnt in')} {countdown(g.hunt_start_at, now)}{t('. Wartet am Startpunkt.')}</div>}

      {s.next_silent_ping_at && (
        <div className="card ping-card">
          <Ring pct={pingLeft(g, s.next_silent_ping_at, now)} big={countdown(s.next_silent_ping_at, now)} small={clock(s.next_silent_ping_at)} />
          <div className="spacer">
            <div style={{ fontWeight: 800, fontSize: 18 }}>{t('Nächster Ping in {0}', { 0: countdown(s.next_silent_ping_at, now) })}</div>
          </div>
        </div>
      )}

      <div className="tiles2">
        <button type="button" className="tile2 primary" disabled={!live} onClick={() => setClaimOpen(true)}>
          <Icon name="hand" size={30} />
          <span><strong>{t('Fang melden')}</strong></span>
        </button>
        {cfg.speedhunt.enabled && (
          <button type="button" className="tile2 blitz" disabled={!live || g.speedhunts_left <= 0 || !onBlitz} onClick={onBlitz}>
            <Icon name="bolt" size={30} />
            <span><strong>{t('Blitzjagd')}</strong><span className="small muted">{t('noch {0}', { 0: g.speedhunts_left })}</span></span>
          </button>
        )}
      </div>
      {running.map((sh) => <div key={sh.id} className="notice small"><Icon name="bolt" size={15} /> {t('Läuft: {0} · {1}/{2} Abfragen', { 0: nameTag(s, sh.target_id), 1: sh.queries_used, 2: sh.queries_total })}</div>)}
      {myRejected.map((c) => <div key={c.id} className="notice error">{t('{0} hat den Fang abgelehnt.', { 0: nameOf(s, c.runner_id) })}</div>)}

      {myProof.map((c) => (
        <div key={c.id} className="notice stack">
          <strong>{t('Beweis für den Fang von {0} hochladen', { 0: nameOf(s, c.runner_id) })}</strong>
          <span className="small">{t('Bis')} {clock(c.expires_at)}</span>
          <label className="button primary">{t('Foto/Video aufnehmen')}<input type="file" accept="image/*,video/*" capture="environment" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void act(async () => api.catchMedia(c.id, await uploadProof(g.id, f, f.name)), t('Fang bestätigt.'));
          }} /></label>
        </div>
      ))}
      {myPending.map((c) => <div key={c.id} className="notice">{t('Warte auf Bestätigung von')} {nameOf(s, c.runner_id)} {t('(bis')} {clock(c.expires_at)}).</div>)}

      <h2 className="section-title">{t('Spieler ({0} frei)', { 0: free.length })}</h2>
      <div className="pcards">
        {players.map((p) => {
          const last = [...s.pings].reverse().find((x) => x.participant_id === p.id && x.lat != null);
          const transit = s.transits.find((t) => t.participant_id === p.id);
          const livePos = s.positions.find((x) => x.participant_id === p.id && x.live);
          const out = !['aktiv', 'ausserhalb', 'notfall'].includes(p.state);
          return (
            <div key={p.id} className={`pcard${out ? ' out' : ''}`}>
              <TagAvatar tag={p.tag ?? '?'} color={colorFor(s, p.id)} size={44} />
              <div className="pcard-chips">
                <span className={`chip-s${out ? '' : ' g'}`}>{STATE_LABELS[p.state] ?? p.state}</span>
                {p.protected && <span className="chip-s b">{t('geschützt')}</span>}
                {livePos && <span className="chip-s r">{t('LIVE')}</span>}
              </div>
              <div className="tiny muted">
                {last && `${SOURCE_LABELS[last.source] ?? last.source} ${clock(last.at)}${last.stale_seconds ? t(' ({0} min alt)', { 0: Math.round(last.stale_seconds / 60) }) : ''}`}
                {transit && t(' · fährt {0} {1}', { 0: TRANSPORT_LABELS[transit.mode] ?? transit.mode, 1: transit.line ?? '' })}
                {p.next_ping_at && t(' · nächster Ping in {0}', { 0: countdown(p.next_ping_at, now) })}
              </div>
              {live && ['aktiv', 'ausserhalb'].includes(p.state) && (
                <Confirm className="small block" label={t('Gefangen')} confirm={t('{0} gefangen?', { 0: p.tag ?? p.name })} onYes={() => act(() => api.catchClaim(g.id, p.id, pos?.lat, pos?.lng), t('Fang gemeldet.'))} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
