import { useMemo, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useUiStore } from '../../features/uiStore';
import { useGameStore } from '../../features/gameStore';
import { useShowcaseStore } from '../../features/showcaseStore';
import { GameIcon } from '../ui/icons';
import { activeGridOf } from '../../core/systems/activeGrid';
import { attackLine } from '../../core/systems/attackLine';
import { canOpenSection } from '../../core/systems/sectionAccess';
import { MENU_ICON, menuItemLabel, menuItemSection, type MenuItemId } from '../../core/constants/menu';
import { usePlatformAlarm } from './platforms/PlatformAlarm';
import { useMenuBadges } from './useMenuBadges';

/*
 * Быстрая панель: на компьютере — столбик у левого края карты, на телефоне — нижняя полоса.
 *
 * Scens/17, §3.2: здесь только то, что нажимают десятки раз за сессию; остальное — в меню, а его
 * счётчики «есть что забрать» складываются в значок на кнопке «Меню».
 *
 * У КАЖДОГО РАЗДЕЛА СВОЁ МЕСТО (bigplan 73). Последняя кнопка менялась по обстановке: «Рынок» во
 * время волны превращался в «Бой», и нажатие по памяти открывало не то — на это наткнулись пятеро из
 * десяти. Теперь стоят обе, а «Бой» краснеет, когда оборона не держит. И у кнопок есть подписи: по одним значкам
 * грузовик принимали за караваны, а глаз — за настройки вида.
 */
const RAIL: readonly MenuItemId[] = ['menu', 'build', 'inspector', 'research', 'chains', 'market', 'combat'];

/** Телефон: пять мест. «Бой» там — отсчёт волны в шапке, «Цепочки» — число ₡/с. */
const BOTTOM: readonly MenuItemId[] = ['menu', 'build', 'warehouse', 'research', 'market'];

function RailButton({
  icon,
  label,
  title,
  active,
  tone,
  badge = 0,
  reply = false,
  toggle = false,
  warehouse = false,
  onClick,
}: {
  icon: string;
  label: string;
  title?: string;
  active: boolean;
  tone?: 'danger' | 'flows' | 'showcase';
  badge?: number;
  /** Ждёт ответ разработчика: своя метка, а не плюс один к наградам (bigplan 77). */
  reply?: boolean;
  /** Переключатель слоя карты, а не вход в раздел. */
  toggle?: boolean;
  /** Открывает «Склад»: окно не должно считать нажатие на неё нажатием мимо. */
  warehouse?: boolean;
  onClick: () => void;
}): ReactNode {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title ?? label}
      aria-label={[label, badge > 0 && `ждёт: ${badge}`, reply && 'пришёл ответ в «Связи»'].filter(Boolean).join(', ')}
      aria-pressed={active}
      data-tone={tone}
      data-warehouse-toggle={warehouse ? '' : undefined}
      className={`hud-rail-btn ${toggle ? 'hud-rail-btn--toggle' : ''}`}
    >
      <GameIcon icon={icon} size={19} mono />
      <span className="hud-rail-label" aria-hidden="true">
        {label}
      </span>
      {badge > 0 && (
        <span className="hud-rail-badge" data-tone={tone === 'danger' ? 'danger' : undefined}>
          {badge > 99 ? '99+' : badge}
        </span>
      )}
      {reply && <span className="hud-rail-reply" aria-hidden="true" />}
    </button>
  );
}

export function QuickRail({
  variant = 'rail',
  showcaseAllowed = false,
}: {
  variant?: 'rail' | 'bottom';
  /** Кнопка витрины карты (bigplan 47) — только для роли admin, решает App по сессии. */
  showcaseAllowed?: boolean;
}) {
  const section = useUiStore((s) => s.section);
  const marketTab = useUiStore((s) => s.marketTab);
  const warehouseOpen = useUiStore((s) => s.warehouseOpen);
  const showcaseActive = useShowcaseStore((s) => s.active);
  const showFlows = useUiStore((s) => s.showFlows);
  const toggleFlows = useUiStore((s) => s.toggleFlows);
  const { badges, total } = useMenuBadges();

  const enemies = useGameStore((s) => s.combat.enemies.length);
  // Волна идёт, пока не кончилась по времени, или пока на поле остались враги.
  const waveActive = useGameStore((s) => s.combat.waveEndsAt > Date.now() || s.combat.enemies.length > 0);
  const hullGone = useGameStore((s) => s.combat.baseHp.lte(0));
  /*
   * Красная — только когда оборона не держит, как и строка атаки в шапке: рядом с «Атака · держим»
   * красная кнопка говорила обратное. Пересчёт — на смену числа врагов, а не на каждый шаг.
   */
  const losing = useMemo(
    () => waveActive && (hullGone || attackLine(useGameStore.getState(), Date.now())?.tone === 'danger'),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- число врагов и есть повод пересчитать
    [waveActive, hullGone, enemies],
  );

  // Гибнет платформа — кнопка тоже красная, но без числа: враги на ней — у базы (bigplan 77).
  const platformAlarm = usePlatformAlarm() !== null;

  const bottom = variant === 'bottom';
  // Замок первого забега (Scens/19, этап 1.1): исследования и цепочки появляются своим шагом.
  const items = useGameStore(
    useShallow((s) =>
      (bottom ? BOTTOM : RAIL).filter((id) => {
        const needs = menuItemSection(id);
        return needs === null || canOpenSection(s, needs);
      }),
    ),
  );

  const press = (id: MenuItemId) => {
    const ui = useUiStore.getState();
    if (id === 'warehouse') {
      ui.setWarehouseOpen(!ui.warehouseOpen);
      return;
    }
    const target = menuItemSection(id)!;
    // Повторное нажатие закрывает раздел — кроме «Рынка» на другой вкладке: там просят «Торговля».
    if (id === 'market' && !(ui.section === 'market' && ui.marketTab === 'spot')) {
      ui.openMarket('spot');
      ui.clearTrail();
      return;
    }
    /*
     * «Здания» — список стоящих. С выбранной клеткой раздел показывал бы её, поэтому клетку отпускаем. Открыта
     * карточка здания — просят список, а не закрыть панель (bigplan 77).
     */
    if (id === 'inspector') {
      const game = useGameStore.getState();
      const onCard = ui.section === 'inspector' && activeGridOf(game).grid.selected !== null;
      game.selectTile(null);
      if (onCard) {
        ui.clearTrail();
        return;
      }
    }
    ui.toggle(target);
  };

  const isActive = (id: MenuItemId): boolean => {
    if (id === 'warehouse') return warehouseOpen;
    if (id === 'market') return section === 'market' && (!bottom || marketTab !== 'contracts');
    return section === menuItemSection(id);
  };

  return (
    /*
     * Цвета, размеры и подписи — в hud.css по `aria-pressed` и `data-tone`, а не инлайном: стиль
     * интерфейса (командный центр, атлас) перекрашивает их, не перебивая инлайн через !important.
     */
    <nav aria-label="Быстрая панель" className={bottom ? 'hud-rail hud-rail--bottom' : 'hud-rail'}>
      {items.map((id) => {
        const fighting = id === 'combat' && losing;
        return (
          <RailButton
            key={id}
            icon={MENU_ICON[id]}
            label={menuItemLabel(id)}
            active={isActive(id)}
            tone={fighting || (id === 'combat' && platformAlarm) ? 'danger' : undefined}
            badge={id === 'menu' ? total : fighting ? enemies : 0}
            reply={id === 'menu' && (badges.contact ?? 0) > 0}
            warehouse={id === 'warehouse'}
            onClick={() => press(id)}
          />
        );
      })}

      {/*
        Потоки (Scens/17, §4.6): стрелки между зданиями прямо на карте. Это не раздел, а
        слой поля, поэтому кнопка — переключатель, а не вход в панель. На телефоне её нет:
        стрелки на поле в 390px не читаются.
      */}
      {!bottom && (
        <RailButton
          icon="swap_horiz"
          label="Потоки"
          title={showFlows ? 'Скрыть потоки на карте' : 'Показать потоки: куда едут ресурсы и энергия (стрелки на карте)'}
          active={showFlows}
          tone="flows"
          toggle
          onClick={toggleFlows}
        />
      )}

      {/*
        Витрина карты (bigplan 47): все здания и жилы во всех состояниях — для работы над
        иконками. Переключатель, а не раздел: витрина подменяет само поле. На телефоне её нет —
        иконки рисуют и проверяют за большим экраном.
      */}
      {!bottom && showcaseAllowed && (
        <RailButton
          icon="palette"
          label="Витрина"
          title={showcaseActive ? 'Закрыть витрину и вернуться к базе' : 'Витрина карты: все здания и жилы во всех состояниях'}
          active={showcaseActive}
          tone="showcase"
          toggle
          onClick={() => {
            const sc = useShowcaseStore.getState();
            if (sc.active) sc.close();
            else sc.open();
          }}
        />
      )}
    </nav>
  );
}
