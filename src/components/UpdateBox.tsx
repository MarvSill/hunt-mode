import { t } from '../i18n';
import { APK_URL, useAndroidUpdate } from '../lib/update';

/** Startseite der Android-App: Hinweis, wenn eine neuere Version bereitsteht. */
export default function UpdateBox() {
  if (!useAndroidUpdate()) return null;
  return (
    <div className="game-card live stack" style={{ alignItems: 'stretch' }} role="status">
      <div>
        <strong>{t('Neue Version verfügbar')}</strong>
        <div className="small muted">{t('Lade die Datei herunter, öffne sie und installiere sie über die alte App. Dein Konto bleibt erhalten.')}</div>
      </div>
      <a className="button primary" href={APK_URL}>{t('Jetzt aktualisieren')}</a>
    </div>
  );
}
