import { useLayoutEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from '../components/Icon';
import { t } from '../i18n';

/** Datenschutzerklärung: öffentlich erreichbar (auch für den Play Store). */
export default function PrivacyPage() {
  const navigate = useNavigate();
  // Immer oben beginnen, auch wenn man aus einer gescrollten Seite kommt.
  useLayoutEffect(() => { window.scrollTo(0, 0); }, []);
  return (
    <div className="app">
      <div className="topbar">
        <button className="back ghost" aria-label={t('Zurück')} onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}><Icon name="back" /></button>
        <h1>{t('Datenschutz')}</h1>
      </div>
      <div className="card stack small">
        <p style={{ margin: 0 }}>{t('Hunt Mode ist ein privates Spielprojekt. Diese Seite erklärt, welche Daten die App speichert und wofür.')}</p>
        <strong>{t('Was gespeichert wird')}</strong>
        <ul style={{ margin: 0, paddingLeft: 20 }}>
          <li>{t('Konto: E-Mail-Adresse und Passwort (verschlüsselt).')}</li>
          <li>{t('Profil: Benutzername, Anzeigename, Altersbestätigung.')}</li>
          <li>{t('Notfallkontakt: Name und Telefonnummer. Sichtbar nur bei einem Notfall, für die Hunter deines Spiels.')}</li>
          <li>{t('Standort: nur während eines laufenden Spiels, alle 5 Sekunden. Der Weg wird aufgezeichnet, damit die Teilnehmenden ihn nach Spielende in der Wiederholung ansehen können. 30 Tage nach Spielende werden die Wege automatisch gelöscht, ausser jemand aus dem Spiel hat „Für immer behalten“ gedrückt. Wird das Spiel gelöscht, werden sie sofort mit gelöscht.')}</li>
          <li>{t('Spielinhalte: Chat-Nachrichten, Meldungen, Fänge und Ergebnisse deiner Spiele.')}</li>
          <li>{t('Handy-App (Android/iPhone): Damit Pings auch bei gesperrtem Bildschirm stimmen, sendet die Handy-App den Standort während eines laufenden Spiels auch im Hintergrund. Das Handy zeigt dabei immer eine Benachrichtigung. Nach Spielende oder beim Verlassen des Spiels hört das sofort auf. Ausserhalb von Spielen wird nie ein Standort erfasst.')}</li>
          <li>{t('Sicherheitshinweis: wann du ihn in welchem Spiel bestätigt hast, mit Wortlaut, Rolle, Gerät und IP-Adresse. Nur für den Betreiber, als Nachweis falls etwas passiert. Bleibt auch nach dem Löschen eines Spiels oder Kontos erhalten und wird nach 10 Jahren gelöscht.')}</li>
          <li>{t('Blockieren und Melden: wen du blockiert hast, und gemeldete Nachrichten mit Grund. Meldungen sieht nur der Betreiber, um Missbrauch zu prüfen.')}</li>
        </ul>
        <strong>{t('Wer die Daten sieht')}</strong>
        <p style={{ margin: 0 }}>{t('Nur die Mitspielenden deiner Spiele, je nach Rolle und Spielregeln. Keine Werbung, kein Verkauf, kein Tracking durch Dritte.')}</p>
        <strong>{t('Wo die Daten liegen')}</strong>
        <p style={{ margin: 0 }}>{t('Bei Supabase in Frankfurt (EU). Die Karte stammt von OpenStreetMap.')}</p>
        <strong>{t('Löschen')}</strong>
        <p style={{ margin: 0 }}>{t('Unter Profil &gt; Konto löschen entfernst du dein Konto mit allen Daten sofort und endgültig. Spiele, die du erstellt hast, werden mitgelöscht.')} {t('Ausgenommen ist der Nachweis zum Sicherheitshinweis (siehe oben).')}</p>
        <strong>{t('Deine Rechte')}</strong>
        <p style={{ margin: 0 }}>{t('Du kannst Auskunft über deine Daten verlangen, sie berichtigen oder löschen lassen. Das meiste kannst du direkt im Profil selbst ändern oder löschen.')}</p>
        <strong>{t('Kontakt')}</strong>
        <p style={{ margin: 0 }}>{t('Fragen zum Datenschutz: über die Projektseite github.com/MarvSill/hunt-mode.')}</p>
      </div>
    </div>
  );
}
