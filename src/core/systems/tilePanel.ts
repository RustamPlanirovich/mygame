import type { PanelSectionId } from '../../features/uiStore';

/**
 * ЧТО ПОКАЗАТЬ, КОГДА НА КАРТЕ ВЫБРАНА КЛЕТКА (bigplan 71).
 *
 * Занятая клетка — инспектор, пустая — строительство именно для неё. На телефоне панель занимает
 * весь экран, и после каждой постройки инспектор закрывал карту: пять касаний на здание. Там, где
 * панель закрыла бы поле целиком, а игрок строит, остаёмся на карте.
 */

export interface TilePanelInput {
  /** Клетка выбрана? */
  selected: boolean;
  /** На клетке здание (в том числе строящееся) или сама база. */
  occupied: boolean;
  /** Панель занимает весь экран (телефон). */
  fullscreen: boolean;
  /** Здание на выбранной клетке появилось только что: её занял сам игрок. */
  justBuilt: boolean;
  /** Здание было в руке ещё до нажатия и осталось: постройка не удалась или ждёт ответа. */
  stillInHand: boolean;
  /** Что открыто сейчас. */
  section: PanelSectionId | null;
}

/** Раздел, который открыть; `map` — закрыть всё и остаться на карте; null — ничего не менять. */
export function panelForTile(input: TilePanelInput): PanelSectionId | 'map' | null {
  // Клетку отпустили, а «Здания» остаются: без клетки в них список стоящих (bigplan 73), не пустота.
  if (!input.selected) return null;
  // Раздел уже открыт — значит, действие шло из него (снос в инспекторе), а не с карты.
  if (input.fullscreen && input.section === null && (input.justBuilt || input.stillInHand)) return 'map';
  return input.occupied ? 'inspector' : 'build';
}

/**
 * Нажали на уже выбранную клетку: смены выбора нет, и панель сама не откроется. Каталог не закрываем:
 * игрок строит, и его вкладку с поиском пришлось бы искать заново. Любой другой раздел клетке уступает —
 * раньше нажатие при открытом «Рынке» не делало ничего (bigplan 73).
 */
export function panelOnRepeat(occupied: boolean, section: PanelSectionId | null): PanelSectionId | null {
  const panel = occupied ? 'inspector' : 'build';
  return section === 'build' || section === panel ? null : panel;
}
