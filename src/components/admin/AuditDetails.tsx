/** Что сделано — словами, а исходная запись — для разработчика (bigplan 77). Одно и для журнала, и для карточки игрока. */
import type { AuditEntry } from '../../utils/adminApi';
import { auditSummary } from '../../utils/auditSummary';
import type { ConfigChanges } from '../../core/tuning/configChanges';
import { Fold } from '../ui';
import { ChangesList } from './gameEditor/ChangesList';
import { JsonBlock } from './parts';

export function AuditDetails({ entry }: { entry: AuditEntry }) {
  const summary = auditSummary(entry);
  const changes = entry.action === 'tiles.update' ? (entry.details?.changes as ConfigChanges | undefined) : undefined;
  const raw = entry.details && Object.keys(entry.details).length > 0;
  return (
    <div className="space-y-1">
      {summary && <p className="break-words text-xs text-content-secondary">{summary}</p>}
      {changes && changes.total > 2 && (
        <Fold title="Все изменения" note={String(changes.total)}>
          <ChangesList changes={changes} />
        </Fold>
      )}
      {raw && (
        <details>
          <summary className="cursor-pointer text-2xs text-content-faint hover:text-content-primary">Для разработчика</summary>
          <div className="mt-1">
            <JsonBlock value={entry.details} maxChars={6000} />
          </div>
        </details>
      )}
    </div>
  );
}
