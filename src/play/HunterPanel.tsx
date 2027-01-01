import { api, STATE_LABELS } from '../lib/engine';
import { colorFor, nameTag, type PanelProps } from './common';
import { TagAvatar, Grip } from '../components/ui';
import { t } from '../i18n';

/** Fang melden: Fenster von unten, Spieler antippen. Beim Spieler erscheint sofort die Frage. */
export function ClaimSheet({ s, act, pos, onClose }: Pick<PanelProps, 's' | 'act' | 'pos'> & { onClose: () => void }) {
  const g = s.game;
  const free = s.participants.filter((p) => p.role === 'spieler' && ['aktiv', 'ausserhalb', 'notfall'].includes(p.state));
  const live = ['laeuft', 'finale'].includes(g.status) && !g.paused;
  return (
    <div className="overlay sheet" role="dialog" aria-label={t('Fang melden')} onClick={onClose}>
      <div className="card stack sheet-card" onClick={(e) => e.stopPropagation()}>
        <Grip />
        <strong style={{ fontSize: 22 }}>{t('Wen hast du gefangen?')}</strong>
        <span className="small muted">{t('Beim Spieler erscheint sofort die Frage, egal wie weit ihr auseinander seid. Bestätigt er, ist er gefangen. Lehnt er ab, kannst du innerhalb von 20 s noch einmal melden: sagt er wieder Nein, entscheidet der GPS-Abstand (höchstens 8 m).')}</span>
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

