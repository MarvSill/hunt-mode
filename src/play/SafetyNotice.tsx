import { useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type GameState } from '../lib/engine';
import { nameTag, type PanelProps } from './common';
import { getLang, t } from '../i18n';
import { isNative, platform } from '../lib/native';
import { emergencyText } from '../lib/emergency';

/** Version des Wortlauts: bei jeder Änderung des Textes hochzählen (steht im Nachweis). */
const TEXT_VERSION = 'v2-2027-01-01';

/**
 * Sicherheitshinweis zu Beginn jedes Spiels: es ist nur ein Spiel, alles auf eigene Gefahr.
 * Jede Person (Spieler und Hunter) bestätigt ihn einmal pro Spiel. Erst wenn alle bestätigt haben,
 * startet der Vorsprung. Der Host kann notfalls ohne die fehlenden Bestätigungen starten.
 */
export default function SafetyNotice({ s, act, withLocation = false, onLocationOk }: Pick<PanelProps, 's' | 'act'> & { withLocation?: boolean; onLocationOk?: () => void }) {
  const [read, setRead] = useState(false);
  const [busy, setBusy] = useState(false);
  const mustConfirm = needsSafety(s);
  if (mustConfirm) {
    const intro = t('Hunt Mode ist nur ein Spiel. Die Teilnahme ist freiwillig und auf eigene Gefahr. Jede Person ist selbst für sich verantwortlich.');
    const rules = [
      t('Halte dich an die Verkehrsregeln und alle Gesetze. Kein Rennen über Strassen, keine Abkürzungen über Gleise oder Privatgrund.'),
      t('Pass auf dich und andere auf. Kein Körperkontakt ausser beim Fangen, keine Gewalt, niemanden in Gefahr bringen.'),
      t('Schau nicht nur aufs Handy, wenn du unterwegs bist. Achte auf den Verkehr und deine Umgebung.'),
      t('Gefahrenzonen (Autobahnen, Gleise, grosse Gewässer) nie betreten.'),
      t('Die Karte und die Gefahrenzonen können unvollständig sein. Kein Ort ist sicher, nur weil er im Spielfeld liegt: Schau selbst, wo du hingehst.'),
      t('Bei Gefahr oder Verletzung: SOS drücken. Das Spiel wird unterbrochen und alle werden alarmiert. Im Ernstfall sofort {0} anrufen.', { 0: emergencyText() }),
      t('Nimm Rücksicht auf Unbeteiligte. Das Spiel darf niemanden stören oder erschrecken.'),
    ];
    // Standort (Pflicht der App-Stores): im gleichen Hinweis, nicht als zweites Fenster.
    const locIntro = t('Hunt Mode erfasst deinen Standort während eines laufenden Spiels, auch wenn die App geschlossen oder der Bildschirm gesperrt ist.');
    const loc = [
      t('Wofür: Pings, Blitzjagden, Fangen, Spielfeld-Grenzen, SOS und die Wiederholung nach dem Spiel.'),
      t('Wer ihn sieht: nur die Mitspielenden, so wie es die Spielregeln vorsehen.'),
      t('Wann: nur während eines laufenden Spiels. Danach hört es sofort auf. Das Handy zeigt dabei immer eine Benachrichtigung.'),
      t('Die Wege werden 30 Tage nach Spielende gelöscht.'),
    ];
    const locHint = t('Gleich fragt das Handy nach der Erlaubnis. Wähle „Immer erlauben“ bzw. „Beim Verwenden der App“ und danach „Immer“, damit das Spiel bei gesperrtem Bildschirm weiterläuft.');
    const check = t('Ich habe das gelesen und spiele auf eigene Gefahr.');
    // Nur in der Handy-App (dort läuft der Standort auch im Hintergrund).
    const showLoc = isNative;
    const fullText = [t('Bevor es losgeht'), intro, ...rules.map((r) => `- ${r}`), ...(showLoc ? [t('Standort im Spiel'), locIntro, ...loc.map((r) => `- ${r}`)] : []), `[x] ${check}`].join('\n');
    // Über allem (auch über den Karten-Knöpfen und der unteren Leiste), damit "Verstanden" immer erreichbar ist.
    return createPortal(
      <div className="overlay safety-overlay" role="dialog" aria-modal="true" aria-label={t('Bevor es losgeht')}>
        <div className="card stack" style={{ maxWidth: 460, width: '100%', background: 'var(--surface)', maxHeight: '100%', overflowY: 'auto' }}>
          <strong style={{ fontSize: 20 }}>⚠️ {t('Bevor es losgeht')}</strong>
          <span>{intro}</span>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{rules.map((r) => <li key={r}>{r}</li>)}</ul>
          {showLoc && (
            <>
              <strong style={{ fontSize: 17, marginTop: 4 }}>📍 {t('Standort im Spiel')}</strong>
              <span className="small">{locIntro}</span>
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{loc.map((r) => <li key={r}>{r}</li>)}</ul>
              {withLocation && <span className="small muted">{locHint}</span>}
            </>
          )}
          <div className="muted small">{t('Das Spiel und der Vorsprung starten erst, wenn alle Spieler und Hunter das bestätigt haben.')}</div>
          <label className="check">
            <input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} />
            <span>{check}</span>
          </label>
          <button className="primary block big" disabled={!read || busy} onClick={async () => {
            setBusy(true);
            const ok = await act(() => api.safetyAccept(s.game.id, {
              version: TEXT_VERSION, locale: getLang(), text: fullText, platform,
              appVersion: (import.meta.env.VITE_APP_VERSION as string | undefined) || 'dev',
            }));
            setBusy(false);
            if (ok) onLocationOk?.();
          }}>{t('Verstanden')}</button>
        </div>
      </div>,
      document.body,
    );
  }
  return <SafetyWaiting s={s} act={act} />;
}

/** Muss diese Person den Hinweis noch bestätigen? (Spieler und Hunter, einmal pro Spiel) */
export function needsSafety(s: GameState) {
  return ['spieler', 'hunter', 'zentrale'].includes(s.me.role) && !s.me.safety_ok;
}

/** Solange noch jemand fehlt: wer noch bestätigen muss. Der Host kann trotzdem starten. */
function SafetyWaiting({ s, act }: { s: GameState; act: PanelProps['act'] }) {
  if (s.game.pause_kind !== 'sicherheit') return null;
  const missing = s.safety_missing ?? [];
  return (
    <div className="card stack" role="status" style={{ marginBottom: 8, borderColor: 'var(--warn, #d29922)' }}>
      <strong style={{ fontSize: 18 }}>⏳ {t('Warten auf alle')}</strong>
      <span className="small">{t('Der Vorsprung startet, sobald alle bestätigt haben.')}</span>
      {missing.length > 0 && (
        <div className="small">{t('Fehlt noch: {0}', { 0: missing.map((id) => nameTag(s, id)).join(', ') })}</div>
      )}
      {s.game.host && (
        <button className="ghost block" onClick={() => {
          if (window.confirm(t('Ohne die fehlenden Bestätigungen starten?'))) void act(() => api.safetyForce(s.game.id), t('Spiel gestartet.'));
        }}>{t('Trotzdem starten')}</button>
      )}
    </div>
  );
}
