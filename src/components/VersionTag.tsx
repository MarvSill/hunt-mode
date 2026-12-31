import { t } from '../i18n';
/** Kleine Versionsnummer unten rechts, z. B. „v1.148“. Die GitHub Action zählt sie bei jeder Veröffentlichung hoch; Web und Android haben dieselbe. */
export default function VersionTag() {
  const version = (import.meta.env.VITE_APP_VERSION as string | undefined) || 'dev';
  return <div className="version-tag">{t('Version {0}', { 0: version })}</div>;
}
