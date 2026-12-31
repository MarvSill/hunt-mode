import { useLayoutEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Icon from '../components/Icon';
import { t } from '../i18n';
import { emergencyText } from '../lib/emergency';

/** Nutzungsbedingungen: öffentlich erreichbar (auch für die App-Stores). */
export default function TermsPage() {
  const navigate = useNavigate();
  useLayoutEffect(() => { window.scrollTo(0, 0); }, []);
  const sections: [string, string[]][] = [
    [t('Worum es geht'), [
      t('Hunt Mode ist ein privates, kostenloses Spielprojekt für Verfolgungsspiele unter Freunden in der Stadt. Die App ordnet das Spiel (Zeiten, Pings, Chat, Karte); sie ist keine Aufsicht und keine Notfallzentrale.'),
    ]],
    [t('Alter'), [
      t('Mitspielen ist ab 16 Jahren erlaubt. Unter 18 nur mit Einverständnis der Eltern.'),
    ]],
    [t('Sicherheit und eigene Verantwortung'), [
      t('Die Teilnahme ist freiwillig und auf eigene Gefahr. Jede Person ist selbst für sich verantwortlich.'),
      t('Gesetze, Verkehrsregeln, Hausordnungen und Privatgrund gelten immer und gehen dem Spiel vor. Kein Rennen über Strassen, keine Gleise, keine gefährlichen Orte.'),
      t('Karte, Spielfeld und Gefahrenzonen können unvollständig, veraltet oder falsch sein. Die automatisch vorgeschlagenen Gefahrenstellen stammen aus OpenStreetMap und sind nie vollständig. Kein Ort gilt als sicher, nur weil er im Spielfeld liegt. Schau selbst, wo du hingehst.'),
      t('Im Notfall: SOS in der App drücken und sofort die Notrufnummer des Landes anrufen, hier {0}. Die App ersetzt keinen Notruf.', { 0: emergencyText() }),
    ]],
    [t('Verhalten'), [
      t('Kein Belästigen, Beleidigen, Drohen, keine Gewalt und kein Körperkontakt ausser beim Fangen. Nimm Rücksicht auf Unbeteiligte.'),
      t('Teile keine Standorte oder Daten anderer ausserhalb des Spiels.'),
      t('Störende Nachrichten kannst du im Chat melden und Personen blockieren (lange auf die Nachricht drücken). Bei schweren Verstössen kann ein Konto gesperrt oder gelöscht werden.'),
    ]],
    [t('Standort und Daten'), [
      t('Während eines laufenden Spiels teilt die App deinen Standort mit den Mitspielenden, so wie es die Spielregeln vorsehen. Was gespeichert wird und wann es gelöscht wird, steht im Datenschutz.'),
    ]],
    [t('Keine Garantie'), [
      t('Die App wird ohne Gewähr angeboten. Sie kann ausfallen, ungenau sein (GPS) oder Fehler haben. Soweit gesetzlich erlaubt, wird keine Haftung für Schäden übernommen, die beim Spielen entstehen.'),
    ]],
    [t('Änderungen und Recht'), [
      t('Diese Bedingungen können angepasst werden; die aktuelle Fassung steht immer hier. Es gilt Schweizer Recht.'),
      t('Kontakt: über die Projektseite github.com/MarvSill/hunt-mode.'),
    ]],
  ];
  return (
    <div className="app">
      <div className="topbar">
        <button className="back ghost" aria-label={t('Zurück')} onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}><Icon name="back" /></button>
        <h1>{t('Nutzungsbedingungen')}</h1>
      </div>
      <div className="card stack small">
        {sections.map(([title, ps]) => (
          <div key={title} className="stack" style={{ gap: 6 }}>
            <strong>{title}</strong>
            {ps.map((p) => <p key={p} style={{ margin: 0 }}>{p}</p>)}
          </div>
        ))}
        <p className="muted" style={{ margin: 0 }}>{t('Siehe auch:')} <Link to="/datenschutz">{t('Datenschutz')}</Link></p>
        <p className="muted" style={{ margin: 0 }}>{t('Stand: 31. Dezember 2026')}</p>
      </div>
    </div>
  );
}
