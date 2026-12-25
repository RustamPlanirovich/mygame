/**
 * Сервер (bigplan 77): место на диске, копия базы, сборка, сбои — то, о чём раньше узнавали, когда игра уже лежала.
 * Служебные операции сервер делает сам, поэтому их кнопки — внизу и под одной шторкой.
 */
import { useCallback, useEffect, useState } from 'react';
import { HardDrive, RefreshCw } from 'lucide-react';
import { Alert, Fold, Meter, Panel, SkeletonRows, Stat } from '../ui';
import { askConfirm } from '../../features/confirmStore';
import { useAdminActions, useAdminStore, type MaintenanceKind } from '../../features/adminStore';
import { getServerStatus, type AdminRole, type ServerStatus } from '../../utils/adminApi';
import { formatAbsolute, formatBytes, formatDuration, formatFull, formatInt, formatWhen } from '../../utils/adminFormat';
import { backupState } from './serverState';

const TASKS: readonly { kind: MaintenanceKind; title: string; about: string; confirm: string }[] = [
  {
    kind: 'expire-orders',
    title: 'Закрыть просроченные заявки биржи',
    about: 'Заявки, у которых вышел срок. Сервер закрывает их сам раз в минуту.',
    confirm: 'Просроченные заявки закроются, деньги и товары из них вернутся игрокам в сейф биржи.',
  },
  {
    kind: 'cleanup-sessions',
    title: 'Убрать старые записи о входах',
    about: 'Входы, у которых вышел срок. Тех, кто сейчас в игре, не касается.',
    confirm: 'Записи об истёкших входах удалятся. Никого из игры не выкинет.',
  },
  {
    kind: 'oracle-refresh',
    title: 'Обновить прогнозы биржи',
    about: 'Прогнозы, дивиденды и советы. Сервер обновляет их сам раз в час.',
    confirm: 'Прогнозы пересчитаются сейчас. Это несколько секунд и один запрос к нейросети биржи.',
  },
];

function Maintenance() {
  const meta = useAdminStore((s) => s.maintenanceMeta);
  const results = useAdminStore((s) => s.maintenanceResults);
  const actions = useAdminActions();
  return (
    <Fold title="Вручную" note="обычно не нужно">
      <div className="space-y-2">
        {meta.error && <Alert tone="danger" title="Не получилось">{meta.error}</Alert>}
        {TASKS.map(({ kind, title, about, confirm }) => (
          <div key={kind} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-edge-subtle pb-2 last:border-0">
            <div className="min-w-0 flex-1 basis-60">
              <p className="text-xs text-content-secondary">{about}</p>
              {results[kind] && <p className="text-xs text-accent" role="status">{results[kind]}</p>}
            </div>
            <button
              type="button"
              className="btn btn-xs hud-touch"
              disabled={meta.loading}
              onClick={() => void askConfirm({ title: `${title}?`, message: confirm, confirmText: title.split(' ')[0] }).then((ok) => {
                if (ok) void actions.runMaintenance(kind);
              })}
            >
              {title}
            </button>
          </div>
        ))}
      </div>
    </Fold>
  );
}

export function AdminServer({ viewerRole }: { viewerRole: AdminRole }) {
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const isAdmin = viewerRole === 'admin';

  const load = useCallback(async () => {
    setBusy(true);
    try {
      setStatus(await getServerStatus());
      setProblem('');
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Сервер не ответил.');
    }
    setBusy(false);
  }, []);
  useEffect(() => { if (isAdmin) void load(); }, [isAdmin, load]);

  if (!isAdmin) return <Alert tone="info" title="Только для администратора">Состояние сервера модератору не показываем.</Alert>;

  const now = Date.now();
  const up = status ? (now - Date.parse(status.startedAt)) / 1000 : 0;
  const backup = status && backupState(status.backup, now);
  const used = status?.disk ? status.disk.totalBytes - status.disk.freeBytes : 0;
  const tight = status?.disk ? status.disk.freeBytes / status.disk.totalBytes < 0.1 : false;

  return (
    <div className="space-y-3">
      {problem && <Alert tone="danger" title="Состояние не загрузилось">{problem}</Alert>}
      <Panel
        title="Сервер"
        icon={<HardDrive size={14} />}
        actions={
          <button type="button" className="icon-btn" onClick={() => void load()} disabled={busy} aria-label="Обновить состояние сервера" title="Обновить">
            <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
          </button>
        }
      >
        {!status || !backup ? !problem && <SkeletonRows rows={4} /> : (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
            <Stat label="Последняя копия базы" value={backup.text} tone={backup.stale ? 'danger' : 'accent'} hint={backup.hint} />
            <div className="space-y-1">
              <Stat
                label="Свободно на диске"
                value={status.disk ? formatBytes(status.disk.freeBytes) : 'неизвестно'}
                tone={tight ? 'danger' : 'neutral'}
                hint={status.disk ? `из ${formatBytes(status.disk.totalBytes)}${tight ? ': мало, освободите место' : ''}` : undefined}
              />
              {status.disk && <Meter value={used} max={status.disk.totalBytes} tone={tight ? 'danger' : 'info'} />}
            </div>
            <Stat label="База" value={formatBytes(status.databaseBytes)} />
            <Stat label="Работает без перезапуска" value={formatDuration(up)} hint={<span title={formatFull(status.startedAt)}>с {formatAbsolute(status.startedAt)}</span>} />
            <Stat
              label="Версия игры"
              value={status.build.commit?.slice(0, 7) ?? 'неизвестна'}
              hint={status.build.builtAt ? <span title={formatFull(status.build.builtAt)}>собрана {formatWhen(status.build.builtAt)}</span> : undefined}
            />
            <Stat
              label={up < 86_400 ? 'Сбоев с запуска' : 'Сбоев за сутки'}
              value={formatInt(status.errors.day)}
              tone={status.errors.day > 0 ? 'warning' : 'neutral'}
              hint="ответов «сервер не справился»"
            />
          </div>
        )}
        {status && status.errors.recent.length > 0 && (
          <Fold title="Последние сбои" note="для разработчика" className="mt-3">
            <ul className="space-y-0.5 font-mono text-2xs text-content-muted">
              {status.errors.recent.map((hit, index) => (
                <li key={`${hit.at}-${index}`} className="break-all">{formatWhen(hit.at)} · {hit.route}</li>
              ))}
            </ul>
          </Fold>
        )}
      </Panel>
      <Maintenance />
    </div>
  );
}
