import { useUiStore, type PanelSectionId } from '../../features/uiStore';
import { useGameStore } from '../../features/gameStore';
import { selectPinnedOpenCount, usePlansStore } from '../../features/plansStore';
import { useShowcaseStore } from '../../features/showcaseStore';
import { GameIcon } from '../ui/icons';
import { isSectionOpen, selectChapterPrestige } from '../../core/constants/chapters';
import { UI_COLOR, cssColor } from '../../core/tuning/colorParams';

/*
 * Быстрая панель на левом краю карты. Раньше любой раздел открывался в два-три клика
 * (меню → длинный список → пункт), причём список ещё и скроллился.
 *
 * Scens/17, §3.2: здесь только то, что нажимают десятки раз за сессию. Было десять кнопок —
 * энергия, планы, аналитика и квесты открываются раз в полчаса и переехали в меню разделов,
 * а их счётчики «есть что забрать» (поручения, закреплённые планы) висят бейджем на кнопке
 * «Меню»: напоминание осталось, место — освободилось.
 *
 * Последняя кнопка меняется по обстановке: «Бой» — только пока идёт волна (с числом врагов),
 * в остальное время на его месте «Рынок» — со второй главы, когда рынок вообще существует.
 */
const RAIL: Array<{ id: PanelSectionId; icon: string; label: string }> = [
  { id: 'menu', icon: 'grid_view', label: 'Все разделы' },
  { id: 'build', icon: 'crane', label: 'Строительство' },
  { id: 'inspector', icon: 'eye', label: 'Инспектор клетки' },
  { id: 'research', icon: 'research', label: 'Исследования' },
  { id: 'chains', icon: 'network', label: 'Цепочки' },
];

const COMBAT = { id: 'combat' as const, icon: 'swords', label: 'Бой' };
const MARKET = { id: 'market' as const, icon: 'market', label: 'Рынок' };

export function QuickRail({
  variant = 'rail',
  showcaseAllowed = false,
}: {
  variant?: 'rail' | 'bottom';
  /** Кнопка витрины карты (bigplan 47) — только для роли admin, решает App по сессии. */
  showcaseAllowed?: boolean;
}) {
  const section = useUiStore((s) => s.section);
  const showcaseActive = useShowcaseStore((s) => s.active);
  const toggle = useUiStore((s) => s.toggle);
  const showFlows = useUiStore((s) => s.showFlows);
  const toggleFlows = useUiStore((s) => s.toggleFlows);

  const prestigeCount = useGameStore(selectChapterPrestige);

  const enemies = useGameStore((s) => s.combat.enemies.length);
  // Волна идёт, пока не кончилась по времени, или пока на поле остались враги.
  const waveActive = useGameStore((s) => s.combat.waveEndsAt > Date.now() || s.combat.enemies.length > 0);
  const claimableQuests = useGameStore(
    (s) => s.quests.activeQuests.filter((q) => q.isCompleted && q.isActive).length,
  );
  // Закреплённые незакрытые пункты планов (пункт 37) — то, что игрок сам попросил не забыть.
  const pinnedPlanItems = usePlansStore(selectPinnedOpenCount);

  // Замок первого забега (Scens/19, этап 1.1): исследования и цепочки появляются на рельсе
  // своим шагом, а не с первой секунды.
  const scenario = useGameStore((s) => s.scenario);
  const last = waveActive ? COMBAT : isSectionOpen('market', prestigeCount, scenario) ? MARKET : null;
  const rail = [...RAIL, ...(last ? [last] : [])].filter((item) => isSectionOpen(item.id, prestigeCount, scenario));

  const badgeFor = (id: PanelSectionId) => {
    if (id === 'menu') return claimableQuests + pinnedPlanItems;
    if (id === 'combat') return enemies;
    return 0;
  };

  const bottom = variant === 'bottom';

  return (
    <div
      className={
        bottom
          ? 'absolute inset-x-0 bottom-0 z-20 flex border-t'
          : 'absolute left-2 top-2 z-20 flex flex-col overflow-hidden rounded-md border'
      }
      style={{ background: 'var(--surface-2)', borderColor: 'var(--edge)' }}
    >
      {rail.map((item) => {
        const active = section === item.id;
        const badge = badgeFor(item.id);
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => toggle(item.id)}
            title={item.label}
            aria-label={item.label}
            className={`relative flex items-center justify-center transition-colors hover:bg-white/[0.08] ${
              bottom ? 'h-11 flex-1' : 'h-9 w-9'
            }`}
            style={{
              background: active ? cssColor(UI_COLOR.azure[400], 0.16) : 'transparent',
              color: active ? 'var(--info)' : item.id === 'combat' ? 'var(--danger)' : 'var(--text-muted)',
            }}
          >
            <GameIcon icon={item.icon} size={bottom ? 19 : 17} mono />
            {badge > 0 && (
              <span
                className="absolute right-0.5 top-0.5 min-w-3 rounded-full px-0.5 text-3xs font-bold leading-3 text-ink-950"
                style={{ background: item.id === 'menu' ? 'var(--warning)' : 'var(--danger)' }}
              >
                {badge}
              </span>
            )}
          </button>
        );
      })}

      {/*
        Потоки (Scens/17, §4.6): стрелки между зданиями прямо на карте. Это не раздел, а
        слой поля, поэтому кнопка — переключатель, а не вход в панель. На телефоне её нет:
        стрелки на поле в 390px не читаются.
      */}
      {!bottom && (
        <button
          type="button"
          onClick={toggleFlows}
          title={showFlows ? 'Скрыть потоки на карте' : 'Показать потоки: куда едут ресурсы и энергия (стрелки на карте)'}
          aria-label="Потоки на карте"
          aria-pressed={showFlows}
          className="relative flex h-9 w-9 items-center justify-center border-t transition-colors hover:bg-white/[0.08]"
          style={{
            borderColor: 'var(--edge)',
            background: showFlows ? cssColor(UI_COLOR.mint[400], 0.16) : 'transparent',
            color: showFlows ? 'var(--accent)' : 'var(--text-muted)',
          }}
        >
          <GameIcon icon="truck" size={17} mono />
        </button>
      )}

      {/*
        Витрина карты (bigplan 47): все здания и жилы во всех состояниях — для работы над
        иконками. Переключатель, а не раздел: витрина подменяет само поле. На телефоне её нет —
        иконки рисуют и проверяют за большим экраном.
      */}
      {!bottom && showcaseAllowed && (
        <button
          type="button"
          onClick={() => {
            const sc = useShowcaseStore.getState();
            if (sc.active) sc.close();
            else sc.open();
          }}
          title={showcaseActive ? 'Закрыть витрину и вернуться к базе' : 'Витрина карты: все здания и жилы во всех состояниях'}
          aria-label="Витрина карты"
          aria-pressed={showcaseActive}
          className="relative flex h-9 w-9 items-center justify-center border-t transition-colors hover:bg-white/[0.08]"
          style={{
            borderColor: 'var(--edge)',
            background: showcaseActive ? cssColor(UI_COLOR.amber[300], 0.16) : 'transparent',
            color: showcaseActive ? 'var(--warning)' : 'var(--text-muted)',
          }}
        >
          <GameIcon icon="palette" size={17} mono />
        </button>
      )}
    </div>
  );
}
