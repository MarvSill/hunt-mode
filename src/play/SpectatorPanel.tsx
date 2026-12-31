import { countdown, ITEM_LABELS, STATE_LABELS, type GameState, type Participant } from '../lib/engine';
import { t } from '../i18n';
import { colorFor } from './common';
import Icon from '../components/Icon';
import { TagAvatar } from '../components/ui';

/** Tempo in km/h (GPS liefert m/s). Unter 1 km/h = steht. */
export function speedText(mps: number | null | undefined): string {
  if (mps == null || !Number.isFinite(mps)) return '–';
  const kmh = mps * 3.6;
  return kmh < 1 ? t('steht') : t('{0} km/h', { 0: Math.round(kmh) });
}

/** Wie alt ein Standort ist, kurz. */
function ageText(at: string | undefined, now: number): string {
  if (!at) return t('kein Standort');
  const s = Math.max(0, Math.round((now - new Date(at).getTime()) / 1000));
  if (s < 60) return t('vor {0} s', { 0: s });
  return t('vor {0} min', { 0: Math.round(s / 60) });
}

/** Zuschauer: alles live, nichts zu tun. Wer wo ist, wie schnell, welche Joker, laufende Blitzjagd. */
export default function SpectatorPanel({ s, now }: { s: GameState; now: number }) {
  const pos = new Map(s.positions.map((p) => [p.participant_id, p]));
  const players = s.participants.filter((p) => p.role === 'spieler');
  const hunters = s.participants.filter((p) => p.role === 'hunter');
  const blitz = s.speedhunts.filter((x) => x.status === 'laeuft');
  const tag = (id: string | null) => s.participants.find((p) => p.id === id)?.tag ?? '?';

  const row = (p: Participant) => {
    const x = pos.get(p.id);
    return (
      <div key={p.id} className="lrow" style={{ alignItems: 'flex-start' }}>
        <TagAvatar tag={p.tag ?? '?'} color={colorFor(s, p.id)} size={38} />
        <div className="spacer" style={{ minWidth: 0 }}>
          <div><strong>{p.name}</strong> · <strong>{speedText(x?.speed_mps)}</strong></div>
          <div className="muted small">{ageText(x?.at, now)}{p.battery != null ? ` · 🔋 ${Math.round(p.battery)} %` : ''}</div>
          {p.role === 'spieler' && (
            <div className="muted small" style={{ marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
              {p.next_ping_at && ['aktiv', 'ausserhalb'].includes(p.state) && !s.game.paused && <span><Icon name="clock" size={13} /> {t('Ping in {0}', { 0: countdown(p.next_ping_at, now) })}</span>}
              {(p.effects ?? []).map((e, i) => (
                <span key={i} className="chip-s r">{ITEM_LABELS[e.type] ?? e.type}{e.ends_at ? ` · ${countdown(e.ends_at, now)}` : ''}</span>
              ))}
              {(p.jokers ?? []).length > 0 && <span>{t('Joker bereit: {0}', { 0: (p.jokers ?? []).map((j) => ITEM_LABELS[j] ?? j).join(', ') })}</span>}
            </div>
          )}
        </div>
        {p.role === 'spieler' && <span className={`chip-s${['aktiv'].includes(p.state) ? ' g' : ''}`}>{STATE_LABELS[p.state] ?? p.state}</span>}
      </div>
    );
  };

  return (
    <div className="stack">
      <div className="card muted small">{t('Du schaust zu: Du siehst alles live, kannst aber nichts tun. Verrate niemandem, was du siehst.')}</div>
      {blitz.map((b) => (
        <div key={b.id} className="notice error pulse">
          <Icon name="bolt" size={16} /> <strong>{t('Blitzjagd auf {0}', { 0: tag(b.target_id) })}</strong>
          {b.queries_total > 0 && <span className="small"> · {t('{0} von {1} Pings', { 0: b.queries_used, 1: b.queries_total })}</span>}
        </div>
      ))}
      <h2 className="section-title">{t('Spieler')} · {s.free_players}/{players.length} {t('frei')}</h2>
      <div className="lbox">{players.map(row)}</div>
      <h2 className="section-title">{t('Hunter-Team')}</h2>
      <div className="lbox">{hunters.map(row)}</div>
    </div>
  );
}

/** Zuschauer: neben der Karte, wer welcher Buchstabe ist. */
export function SpectatorLegend({ s }: { s: GameState }) {
  const list = s.participants.filter((p) => (p.role === 'spieler' || p.role === 'hunter') && p.tag);
  if (list.length === 0) return null;
  return (
    <div className="spectator-legend" aria-label={t('Wer ist wer')}>
      {list.map((p) => (
        <span key={p.id} className="legend-item">
          <span className="legend-tag" style={{ background: colorFor(s, p.id) }}>{p.tag}</span>
          <span className={['aktiv', 'ausserhalb'].includes(p.state) || p.role === 'hunter' ? '' : 'muted'}>{p.name}</span>
        </span>
      ))}
    </div>
  );
}
