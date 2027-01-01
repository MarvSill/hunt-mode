import { useState } from 'react';
import { api } from '../lib/engine';
import { countdown } from '../lib/engine';
import { colorFor, nameTag, type PanelProps } from './common';
import Icon from '../components/Icon';
import { TagAvatar, Grip } from '../components/ui';
import { blitzMinutes } from '../shared/blitz';
import { formatMinutes } from '../shared/format';
import { t } from '../i18n';

/**
 * Blitzjagd direkt auf der Karte (nur Hunter): Knopf antippen, Ziel wählen, einmal bestätigen.
 * Beim Start kommt sofort der erste Ping; jede weitere Abfrage mit einem Tippen.
 */
export function SpeedhuntButtons({ s, now, act, onOpen }: Pick<PanelProps, 's' | 'now' | 'act'> & { onOpen: () => void }) {
  const g = s.game;
  // Jede Abfrage wie den Start einmal mit "Ja" bestätigen, damit kein Ping aus Versehen verbraucht wird.
  const [ask, setAsk] = useState<string | null>(null);
  if (!g.config.speedhunt.enabled) return null;
  const live = ['laeuft', 'finale'].includes(g.status) && !g.paused;
  const running = s.speedhunts.filter((x) => x.status === 'laeuft' && !(x.deadline_at && new Date(x.deadline_at).getTime() <= now));
  const asked = running.find((x) => x.id === ask);
  return (
    <>
      {running.map((sh) => {
        const left = sh.queries_total - sh.queries_used;
        return (
          <button key={sh.id} type="button" className="map-chip blitz" disabled={!live || left <= 0} onClick={() => setAsk(sh.id)}>
            <Icon name="bolt" size={15} /> {t('Nächster Ping: {0} ({1} übrig)', { 0: nameTag(s, sh.target_id), 1: left })}{sh.deadline_at && !g.paused ? ` · ${countdown(sh.deadline_at, now)}` : ''}
          </button>
        );
      })}
      {asked && (
        <div className="overlay" role="dialog" aria-label={t('Nächsten Ping abfragen?')} onClick={() => setAsk(null)}>
          <div className="card stack" style={{ maxWidth: 440, width: '100%', background: 'var(--surface)' }} onClick={(e) => e.stopPropagation()}>
            <strong style={{ fontSize: 20 }}>{t('Nächsten Ping von {0} abfragen?', { 0: nameTag(s, asked.target_id) })}</strong>
            <span className="small">{t('Danach bleiben noch {0} Abfragen.', { 0: Math.max(0, asked.queries_total - asked.queries_used - 1) })}{asked.deadline_at ? ` ${t('Die Blitzjagd endet in {0}.', { 0: countdown(asked.deadline_at, now) })}` : ''}</span>
            <button type="button" className="danger block big" onClick={() => {
              const id = asked.id;
              setAsk(null);
              void act(() => api.speedhuntQuery(id), t('Standort abgefragt.'));
            }}>{t('Ja, Ping abfragen')}</button>
            <button type="button" className="ghost block" onClick={() => setAsk(null)}>{t('Abbrechen')}</button>
          </div>
        </div>
      )}
      <button type="button" className="map-chip blitz" disabled={!live || g.speedhunts_left <= 0} onClick={onOpen}>
        <Icon name="bolt" size={17} /> {t('Blitzjagd')} ({g.speedhunts_left})
      </button>
    </>
  );
}

export function SpeedhuntDialog({ s, act, onClose }: Pick<PanelProps, 's' | 'act'> & { onClose: () => void }) {
  const [target, setTarget] = useState<string | null>(null);
  const players = s.participants.filter((p) => p.role === 'spieler' && ['aktiv', 'ausserhalb'].includes(p.state));
  // Die letzte Blitzjagd zuerst: dieselbe Person darf nicht zweimal hintereinander gejagt werden.
  const last = [...s.speedhunts].filter((x) => x.started_at).sort((a, b) => (b.started_at ?? '').localeCompare(a.started_at ?? ''))[0];
  const running = new Set(s.speedhunts.filter((x) => x.status === 'laeuft').map((x) => x.target_id));
  const why = (id: string, prot: boolean | null | undefined) =>
    running.has(id) ? t('läuft schon') : last?.target_id === id ? t('war gerade dran') : prot ? t('geschützt') : null;

  return (
    <div className="overlay sheet" role="dialog" aria-label={t('Blitzjagd starten')} onClick={onClose}>
      <div className="card stack sheet-card" onClick={(e) => e.stopPropagation()}>
        <Grip />
        <div className="row" style={{ flexWrap: 'nowrap', gap: 12 }}>
          <span className="ri big blitz"><Icon name="bolt" size={22} /></span>
          <div className="spacer">
            <strong style={{ fontSize: 22 }}>{t('Blitzjagd')}</strong>
            <div className="small muted">{t('Blitzjagd: auf wen?')}</div>
          </div>
        </div>
        <div className="pick-grid">
          {players.map((p) => {
            const no = why(p.id, p.protected);
            return (
              <button key={p.id} type="button" className={`pick${target === p.id ? ' on blitz' : ''}`} disabled={!!no} aria-pressed={target === p.id} onClick={() => setTarget(p.id)}>
                <TagAvatar tag={p.tag ?? '?'} color={colorFor(s, p.id)} size={40} />
                <strong>{nameTag(s, p.id)}</strong>
                {no && <span className="tiny muted">{no}</span>}
              </button>
            );
          })}
        </div>
        {players.length === 0 && <div className="muted small">{t('Kein Spieler ist mehr frei.')}</div>}
        <span className="small muted">{s.game.speedhunts_left === 1 ? t('Noch 1 Blitzjagd im Spiel. Dieselbe Person geht nicht zweimal hintereinander.') : t('Noch {0} Blitzjagden im Spiel. Dieselbe Person geht nicht zweimal hintereinander.', { 0: s.game.speedhunts_left })}</span>
        {target && <div className="card small">{t('Erster Ping sofort, die weiteren per Tippen ({0} Abfragen).', { 0: s.game.config.speedhunt.queries })} {t('Du hast dafür höchstens {0} Zeit, danach verfallen übrige Abfragen.', { 0: formatMinutes(blitzMinutes(s.game.config)) })}</div>}
        {target && <strong>{t('Blitzjagd auf {0} starten?', { 0: nameTag(s, target) })}</strong>}
        <button type="button" className="block big blitz-btn" disabled={!target} onClick={() => {
          if (!target) return;
          const id = target;
          onClose();
          void act(() => api.speedhuntStart(s.game.id, id), t('Blitzjagd läuft: erster Ping ist da.'));
        }}><Icon name="bolt" size={20} /> {t('Ja, Blitzjagd starten')}</button>
        <button type="button" className="ghost block" onClick={onClose}>{t('Abbrechen')}</button>
      </div>
    </div>
  );
}
