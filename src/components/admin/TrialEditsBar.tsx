/**
 * ПРОБНЫЕ ПРАВКИ (bigplan 77).
 *
 * Правка в редакторе сразу действует в этой вкладке, а игрокам уходит только по кнопке. Закрыв панель, администратор
 * оставался в игре с другим балансом, и ничто об этом не напоминало; закрытая вкладка теряла правки молча.
 */
import { useEffect, useMemo } from 'react';
import { useTileVisualStore } from '../../features/tileVisualStore';
import { openAdmin } from '../../features/adminWindow';
import { askConfirm } from '../../features/confirmStore';
import { diffConfig } from '../../core/tuning/configChanges';
import { collectTuningOverrides } from '../../core/tuning/tuning';
import { collectOverrides } from '../../core/tiles/tileVisual';

export function TrialEditsBar() {
  const { entries, draft, tuning, tuningDraft, clearDraft } = useTileVisualStore();
  const count = useMemo(
    () =>
      // Открытый редактор держит черновик всегда, даже нетронутый: считаем отличия, а не его наличие.
      diffConfig(
        { entries: collectOverrides(entries), tuning: collectTuningOverrides(tuning) },
        { entries: collectOverrides(draft ?? entries), tuning: collectTuningOverrides(tuningDraft ?? tuning) },
      ).length,
    [entries, draft, tuning, tuningDraft],
  );

  useEffect(() => {
    if (count === 0) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [count]);

  if (count === 0) return null;
  return (
    <div className="relative z-40 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-warning/40 bg-surface-2 px-3 py-1 text-xs text-warning" role="status">
      <span className="min-w-0 flex-1">Вы видите пробные правки: {count}. У игроков их нет</span>
      <button type="button" className="btn btn-xs hud-touch" onClick={() => openAdmin({ tab: 'tiles' })}>
        Открыть редактор
      </button>
      <button
        type="button"
        className="btn-ghost btn-xs hud-touch"
        onClick={async () => {
          const agreed = await askConfirm({
            title: `Убрать пробные правки: ${count}`,
            message: 'Всё, что вы изменили и не сохранили, пропадёт. У игроков ничего не поменяется.',
            confirmText: 'Убрать',
            cancelText: 'Оставить',
            type: 'warning',
          });
          if (agreed) clearDraft();
        }}
      >
        Убрать
      </button>
    </div>
  );
}
