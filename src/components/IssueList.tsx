import type { ConfigIssue } from '../shared/validation';
import { t, lazy } from '../i18n';

const LABEL = lazy({ error: 'Fehler', warning: 'Hinweis', autofix: 'Angepasst' });
const CLASS = { error: 'error', warning: 'warning', autofix: 'info' } as const;

/**
 * Prüfergebnis der Regeln. `compact`: nur Fehler und Hinweise, keine automatischen Anpassungen,
 * und nichts anzeigen, wenn alles passt.
 */
export default function IssueList({ issues, compact }: { issues: ConfigIssue[]; compact?: boolean }) {
  const rest = compact ? issues.filter((i) => i.level !== 'autofix') : issues;
  if (rest.length === 0) return compact ? null : <div className="notice ok">{t('✓ Regeln geprüft: alles passt zusammen.')}</div>;
  return (
    <div className="stack" style={{ gap: 8 }}>
      {rest.map((i) => (
        <div key={i.code} className={`notice ${CLASS[i.level]}`}>
          <strong>{LABEL[i.level]}:</strong> {i.message}
        </div>
      ))}
    </div>
  );
}
