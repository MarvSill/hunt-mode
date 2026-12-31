import { t } from '../i18n';
import { APK_URL, useAndroidUpdate } from '../lib/update';

/** Startseite der Android-App: Hinweis, wenn eine neuere Version bereitsteht. */
export default function UpdateBox() {
  if (!useAndroidUpdate()) return null;
  return (
    <div className="game-card live stack" style={{ alignItems: 'stretch' }} role="status">
      <div>
        <strong>{t('Neue Version verfügbar')}</strong>
        <div className="small muted">{t('Dein Konto bleibt erhalten. So geht es:')}</div>
        <ol className="small muted" style={{ margin: '6px 0 0', paddingLeft: 20 }}>
          <li>{t('„Jetzt aktualisieren“ tippen, die Datei wird heruntergeladen.')}</li>
          <li>{t('Die Datei öffnen (Benachrichtigung oder Dateien → Downloads, immer die neueste).')}</li>
          <li>{t('„Aktualisieren“ tippen. Fragt das Handy, Chrome erlauben, Apps zu installieren.')}</li>
          <li>{t('Warnt Play Protect: „Mehr Details“ → „Trotzdem installieren“.')}</li>
        </ol>
      </div>
      <a className="button primary" href={APK_URL}>{t('Jetzt aktualisieren')}</a>
    </div>
  );
}
