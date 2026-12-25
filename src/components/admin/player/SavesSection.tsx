/**
 * Сохранения игрока словами и возврат прежней версии (bigplan 77).
 *
 * «Всё пропало» — самая частая просьба, а здесь стояло «auto · 412 КБ» и мегабайт JSON. Теперь у каждой записи то же,
 * что видит игрок: глава, здания, кредиты. Возвращает версию та же дорога, что и кнопка самого игрока (server/admin-saves.js).
 */
import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Alert, Badge, EmptyState, Fold, SkeletonRows } from '../../ui';
import { useAdminActions, useAdminStore } from '../../../features/adminStore';
import { askConfirm } from '../../../features/confirmStore';
import type { VaultChange } from '../../../features/savePolicy';
import { vaultName, vaultShortText } from '../../../features/vaultBridge';
import { gameTitle, partyLine, versionNote, whenText, type PartySummary } from '../../../core/i18n/saveTexts';
import { D, formatNumber } from '../../../core/math/format';
import {
  getPlayerSave,
  getPlayerSaveSummary,
  getPlayerSaveVersions,
  type PlayerDetailResponse,
  type PlayerSaveVersion,
  type SaveDataResponse,
  type SaveMetaRow,
} from '../../../utils/adminApi';
import { formatBytes } from '../../../utils/adminFormat';
import { JsonBlock } from '../parts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Сервер не ответил. Попробуйте ещё раз.');

/** Что станет с сейфом биржи: внесённое после версии иначе осталось бы и на складе, и в сейфе. */
function askVault(changes: readonly VaultChange[]): Promise<boolean> {
  const amount = (value: string) => formatNumber(D(value));
  const lines = changes.flatMap(({ resource, toVault, fromVault, fromSave }) => [
    ...(fromVault ? [`• ${vaultName(resource)}: из сейфа уйдёт ${amount(fromVault)}`] : []),
    ...(fromSave ? [`• ${vaultName(resource)}: в сейфе уже нет ещё ${amount(fromSave)} — спишется со склада`] : []),
    ...(toVault ? [`• ${vaultName(resource)}: в сейф вернётся ${amount(toVault)}`] : []),
  ]);
  return askConfirm({
    title: 'Сейф биржи игрока тоже вернётся назад',
    message: `После этой версии игрок вносил ресурсы в сейф или забирал их. Чтобы ничего не удвоилось:\n${lines.join('\n')}`,
    confirmText: 'Вернуть вместе с сейфом',
    type: 'warning',
  });
}

function Versions({ playerId, save, canRestore }: { playerId: number; save: SaveMetaRow; canRestore: boolean }) {
  const actions = useAdminActions();
  const busy = useAdminStore((s) => s.action.pending !== null);
  const [versions, setVersions] = useState<PlayerSaveVersion[] | null>(null);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let left = false;
    getPlayerSaveVersions(playerId, save.id).then(
      (r) => { if (!left) setVersions(r.versions); },
      (e) => { if (!left) setProblem(errorText(e)); },
    );
    return () => { left = true; };
    // updated_at: после возврата версии список другой.
  }, [playerId, save.id, save.updated_at]);

  if (problem) return <Alert tone="danger">{problem}</Alert>;
  if (versions === null) return <SkeletonRows rows={2} />;
  if (versions.length === 0) return <p className="text-xs text-content-muted">Прежних версий нет: они откладываются раз в час игры.</p>;

  const restore = async (version: PlayerSaveVersion, when: string) => {
    const agreed = await askConfirm({
      title: `Вернуть версию: ${when}?`,
      message: `${partyLine(version.party ?? undefined) || 'Сводки у этой версии нет.'}\n\nНынешняя партия уйдёт в прежние версии, вернуть её можно так же. Игрок получит сообщение.`,
      confirmText: 'Вернуть эту версию',
      type: 'warning',
    });
    if (agreed) void actions.restoreSave(version.id, when, askVault, vaultShortText);
  };

  return (
    <ul className="divide-y divide-edge-subtle">
      {versions.map((version) => {
        const when = whenText(version.savedAt, Date.now());
        return (
          <li key={version.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="min-w-0 flex-1 basis-52">
              <span className="block text-xs text-content-primary">{when}</span>
              <span className="block text-2xs text-content-muted">
                {[partyLine(version.party ?? undefined), versionNote(version.reason), version.sizeBytes !== null && formatBytes(version.sizeBytes)]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            {canRestore && (
              <button type="button" className="btn btn-xs hud-touch" disabled={busy} onClick={() => void restore(version, when)}>
                <RotateCcw size={12} aria-hidden="true" />
                Вернуть эту версию
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Сырое сохранение — тому, кто разбирает ошибку в коде. */
function RawSave({ playerId, saves }: { playerId: number; saves: SaveMetaRow[] }) {
  const [view, setView] = useState<SaveDataResponse['save'] | null>(null);
  const [problem, setProblem] = useState('');
  return (
    <div className="space-y-2">
      <select
        className="w-full rounded-md px-2 py-1.5 text-xs"
        aria-label="Какое сохранение показать"
        value={view?.id ?? ''}
        onChange={(e) => {
          setProblem('');
          getPlayerSave(playerId, Number(e.target.value)).then((r) => setView(r.save), (error) => setProblem(errorText(error)));
        }}
      >
        <option value="" disabled>Выберите сохранение…</option>
        {saves.map((save) => <option key={save.id} value={save.id}>#{save.id} · {save.name} · {formatBytes(save.size_bytes)}</option>)}
      </select>
      {problem && <Alert tone="danger">{problem}</Alert>}
      {view && <JsonBlock value={view.data} sizeBytes={view.size_bytes} />}
    </div>
  );
}

export function SavesSection({ detail, canRestore }: { detail: PlayerDetailResponse; canRestore: boolean }) {
  const { player, saves, slots } = detail;
  const [parties, setParties] = useState<Record<number, PartySummary>>({});
  const newest = saves[0]?.updated_at;

  useEffect(() => {
    let left = false;
    // Без сводки строки остаются с названием и временем — список от неё не зависит.
    getPlayerSaveSummary(player.id).then((r) => { if (!left) setParties(r.saves); }, () => undefined);
    return () => { left = true; };
  }, [player.id, newest]);

  if (saves.length === 0) return <EmptyState title="Сохранений нет" hint="Игрок ещё ни разу не сохранил игру." />;

  const line = (save: SaveMetaRow) =>
    [whenText(save.updated_at, Date.now()), partyLine(parties[save.id]), formatBytes(save.size_bytes)].filter(Boolean).join(' · ');

  // Нынешняя игра — первой: просят вернуть почти всегда её.
  const ordered = [...slots].sort((a, b) => Number(b.id === player.currentSlotId) - Number(a.id === player.currentSlotId));

  return (
    <div className="space-y-3">
      {ordered.map((slot) => {
        const own = saves.filter((save) => save.slot_id === slot.id);
        const working = own.find((save) => save.save_type === 'auto');
        const copies = own.filter((save) => save !== working);
        if (own.length === 0) return null;
        return (
          <div key={slot.id} className="space-y-2 rounded-md border border-edge bg-surface-3 p-2.5">
            <div>
              <p className="flex items-center gap-2 text-xs font-semibold text-content-primary">
                {gameTitle(slot.name)}
                {slot.id === player.currentSlotId && <Badge tone="accent">в ней он сейчас</Badge>}
              </p>
              {working && <p className="text-2xs text-content-muted">{line(working)}</p>}
            </div>
            {working && (
              <Fold title="Прежние версии" defaultOpen={slot.id === player.currentSlotId}>
                <Versions playerId={player.id} save={working} canRestore={canRestore} />
              </Fold>
            )}
            {copies.length > 0 && (
              <Fold title="Копии игрока" note={String(copies.length)}>
                <ul className="space-y-1.5">
                  {copies.map((save) => (
                    <li key={save.id}>
                      <span className="block truncate text-xs text-content-primary">{save.name}</span>
                      <span className="block text-2xs text-content-muted">{line(save)}</span>
                    </li>
                  ))}
                </ul>
              </Fold>
            )}
          </div>
        );
      })}
      <Fold title="Для разработчика" note="сохранение как есть">
        <RawSave playerId={player.id} saves={saves} />
      </Fold>
    </div>
  );
}
