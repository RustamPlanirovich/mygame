/**
 * Журнал: кто из персонала что сделал, когда и с кем. Сервер уже вычищает секреты из details.
 */

import { useEffect, useRef, useState } from 'react';
import { History, RefreshCw } from 'lucide-react';
import { Alert, EmptyState, SkeletonRows } from '../ui';
import { useAdminActions, useAdminStore } from '../../features/adminStore';
import { AUDIT_ACTIONS, actionLabel } from '../../utils/adminFormat';
import { AuditDetails } from './AuditDetails';
import { Pagination, When } from './parts';
import { IconText } from '../ui/icons';

const PAGE_SIZES = [25, 50, 100, 200] as const;

/** Поле фильтра: пишут быстро, а запрос уходит, когда дописали. */
function TextFilter({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [typed, setTyped] = useState(value);
  const send = useRef(onChange);
  useEffect(() => { send.current = onChange; });
  useEffect(() => setTyped(value), [value]);
  useEffect(() => {
    if (typed === value) return;
    const timer = window.setTimeout(() => send.current(typed), 300);
    return () => window.clearTimeout(timer);
  }, [typed, value]);
  return (
    <label className="flex min-w-0 flex-1 basis-44 flex-col gap-1">
      <span className="text-2xs text-content-faint">{label}</span>
      <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="почта или имя" className="w-full rounded-md px-2 py-1.5 text-xs" />
    </label>
  );
}

/** Тот, кого назвали, — нажимается: из журнала почти всегда идут в его карточку. */
function Person({ id, email, name }: { id: number | null; email: string | null; name?: string | null }) {
  const actions = useAdminActions();
  if (id === null) return <span className="text-content-faint">{email ?? '—'}</span>;
  return (
    <button type="button" className="place-link block max-w-full truncate text-left" title={email ?? undefined} onClick={() => actions.selectPlayer(id)}>
      {email ?? 'счёт удалён'}
      {name && <span className="text-content-muted"> · {name}</span>}
    </button>
  );
}

export function AdminAudit() {
  const entries = useAdminStore((s) => s.audit);
  const total = useAdminStore((s) => s.auditTotal);
  const filters = useAdminStore((s) => s.auditFilters);
  const meta = useAdminStore((s) => s.auditMeta);
  const actions = useAdminActions();

  const showSkeleton = meta.loading && entries.length === 0;
  const showEmpty = !meta.loading && !meta.error && entries.length === 0;

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-2xs text-content-faint">
            Действие
          </span>
          <select
            value={filters.action}
            onChange={(e) => actions.setAuditFilters({ action: e.target.value })}
            className="rounded-md px-2 py-1.5 text-xs"
            aria-label="Фильтр по действию"
          >
            <option value="">Все действия</option>
            {AUDIT_ACTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                <IconText>{option.label}</IconText>
              </option>
            ))}
          </select>
        </label>

        <TextFilter label="Кого касалось" value={filters.target} onChange={(target) => actions.setAuditFilters({ target })} />
        <TextFilter label="Кто сделал" value={filters.admin} onChange={(admin) => actions.setAuditFilters({ admin })} />

        <label className="flex flex-col gap-1">
          <span className="text-2xs text-content-faint">
            На странице
          </span>
          <select
            value={filters.limit}
            onChange={(e) => actions.setAuditFilters({ limit: Number(e.target.value) })}
            className="rounded-md px-2 py-1.5 text-xs"
            aria-label="Размер страницы журнала"
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          className="icon-btn"
          onClick={() => void actions.loadAudit(true)}
          disabled={meta.loading}
          aria-label="Обновить журнал"
          title="Обновить журнал"
        >
          <RefreshCw size={16} className={meta.loading ? 'animate-spin' : ''} />
        </button>

        {(filters.action !== '' || filters.target !== '' || filters.admin !== '') && (
          <button
            type="button"
            className="btn btn-xs"
            onClick={() =>
              actions.setAuditFilters({ action: '', target: '', admin: '' })
            }
          >
            Сбросить фильтры
          </button>
        )}
      </div>

      {meta.error && (
        <Alert tone="danger" title="Не удалось загрузить журнал">
          {meta.error}
        </Alert>
      )}

      {showSkeleton && <SkeletonRows rows={8} />}
      {/* Строками, а не таблицей: шесть столбцов на телефоне уезжали вбок, а на ПК полстроки занимали номера и адреса. */}
      <ul className="divide-y divide-edge-subtle rounded-lg border border-edge bg-surface-2">
        {entries.map((entry) => (
          <li key={entry.id} className="grid gap-x-4 gap-y-1 px-3 py-2 md:grid-cols-[9rem_minmax(0,1fr)_minmax(0,16rem)]">
            <When value={entry.created_at} />
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-medium text-content-primary first-letter:uppercase">{actionLabel(entry.action)}</p>
              <AuditDetails entry={entry} />
            </div>
            <div className="min-w-0 space-y-0.5 text-xs">
              {entry.target_user_id !== null && (
                <div className="flex min-w-0 gap-1.5"><span className="shrink-0 text-content-faint">Кого:</span><Person id={entry.target_user_id} email={entry.target_email ?? null} name={entry.target_name} /></div>
              )}
              <div className="flex min-w-0 gap-1.5" title={entry.ip_address ? `IP ${entry.ip_address}` : undefined}>
                <span className="shrink-0 text-content-faint">Кто:</span><Person id={entry.admin_id} email={entry.admin_email} />
              </div>
            </div>
          </li>
        ))}
      </ul>
      {showEmpty && (
        <EmptyState
          title="Записей нет"
          hint={filters.action || filters.target || filters.admin ? 'По этому отбору ничего нет.' : 'Журнал заполняется сам, когда кто-то из персонала что-то меняет.'}
          icon={<History size={22} />}
        />
      )}

      <Pagination
        offset={filters.offset}
        limit={filters.limit}
        total={total}
        onChange={(offset) => actions.setAuditPage(offset)}
        busy={meta.loading}
      />
    </div>
  );
}
