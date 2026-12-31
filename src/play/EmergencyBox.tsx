import { useState } from 'react';
import { api, clock, type GameState } from '../lib/engine';
import { Confirm, nameOf } from './common';
import { t } from '../i18n';
import { countryName, detectCountry, emergencyNumbers, kindLabel } from '../lib/emergency';

/** Notrufnummern des Landes, in dem das Handy gerade ist (siehe lib/emergency). */
export function CallButtons() {
  const country = detectCountry();
  const list = emergencyNumbers(country);
  const name = countryName(country);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="call-row">
        {list.map((x, i) => (
          <a key={x.n + i} className={`button ${i === 0 ? 'danger' : ''}`} href={`tel:${x.n}`}>
            <strong>{x.n}</strong><span className="small">{kindLabel(x.kind, country)}</span>
          </a>
        ))}
      </div>
      <span className="tiny muted">{name ? t('Notrufnummern für {0}. Mit dem Handy geht meist auch 112.', { 0: name }) : t('Land unbekannt: 112 geht mit dem Handy in den meisten Ländern.')}</span>
    </div>
  );
}

/** Offene Notfälle: eigene (mit Abbrechen) und die anderer (alle sehen sie und sollen helfen). */
export default function EmergencyBox({ s, act, showMap }: {
  s: GameState; act: (fn: () => Promise<unknown>, ok?: string) => Promise<unknown>; showMap: () => void;
}) {
  const [contact, setContact] = useState<Record<string, string>>({});
  const role = s.me.role;
  // Den Notfallkontakt sehen nur die Hunter und wer das Spiel erstellt hat.
  const contactAllowed = role === 'hunter' || s.game.host;
  const mine = s.emergencies.find((e) => e.participant_id === s.me.id && e.status === 'offen');
  const others = s.emergencies.filter((e) => e.participant_id !== s.me.id && e.status === 'offen');
  if (!mine && others.length === 0) return null;
  return (
    <div className="stack" style={{ marginBottom: 12 }}>
      {mine && (
        <div className="card stack emergency-card">
          <strong>{t('🚨 Dein Notfall ist gemeldet')}</strong>
          <span className="small">{t('Alle sind alarmiert und sehen deinen Standort. Das Spiel ist unterbrochen.')}</span>
          <span className="small">{t('Bei Gefahr sofort anrufen:')}</span>
          <CallButtons />
          <Confirm className="block" label={t('Fehlalarm / Notfall beenden')} confirm={t('Notfall wirklich beenden? Alle bekommen die Meldung, dass alles in Ordnung ist.')}
            onYes={() => act(() => api.emergencyResolve(mine.id), t('Notfall beendet.'))} />
        </div>
      )}
      {others.map((e) => (
        <div key={e.id} className="card stack emergency-card">
          <strong>{t('🚨 NOTFALL:')} {nameOf(s, e.participant_id)} <span className="small muted">{t('seit')} {clock(e.at)}</span></strong>
          <span className="small"><strong>{t('Das Spiel ist unterbrochen. Geh sofort zum Standort auf der Karte und hilf.')}</strong> {t('Bei Gefahr ruf direkt an.')}</span>
          {contact[e.participant_id] && <span>{t('Notfallkontakt:')} <strong>{contact[e.participant_id]}</strong></span>}
          <div className="row">
            {e.lat != null && <button className="small" onClick={showMap}>{t('📍 Auf der Karte')}</button>}
            {contactAllowed && !contact[e.participant_id] && (
              <button className="small" onClick={() => act(async () => {
                const c = await api.emergencyContact(s.game.id, e.participant_id);
                setContact((prev) => ({ ...prev, [e.participant_id]: c ? `${c.name} ${c.phone}` : t('nicht hinterlegt') }));
              })}>{t('Notfallkontakt zeigen')}</button>
            )}
            {s.game.host && <button className="small primary" onClick={() => act(() => api.emergencyResolve(e.id), t('Notfall erledigt.'))}>{t('Erledigt')}</button>}
          </div>
          <CallButtons />
        </div>
      ))}
    </div>
  );
}
