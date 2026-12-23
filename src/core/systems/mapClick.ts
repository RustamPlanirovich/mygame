/**
 * ЧТО ДЕЛАЕТ НАЖАТИЕ НА КЛЕТКУ КАРТЫ (аудит 12.2026, п. 183).
 *
 * Правило жило внутри обработчика FactoryGrid и ошибалось в двух местах:
 *   - точка мимо поля ПРИЖИМАЛАСЬ к ближайшему краю: нажатие в черноту за 150 пикселей от карты
 *     ставило здание в (0, 11);
 *   - подсказка «на жилу — сразу шахту» не смотрела, занята ли клетка: нажатие на свою же шахту
 *     (посмотреть) молча включало постройку такой же, и следующее касание жилы строило её.
 */

export type MapClickAction =
  /** Мимо поля: ничего не происходит. */
  | 'ignore'
  /** Выбрать клетку и показать её панель. */
  | 'select'
  /** Выбрать клетку и взять в руку добытчик её жилы. */
  | 'arm-miner'
  /** Поставить на клетку выбранное здание. */
  | 'place';

export interface MapClickInput {
  x: number;
  y: number;
  width: number;
  height: number;
  /** На клетке уже что-то стоит: здание (в том числе строящееся) или сама база. */
  occupied: boolean;
  /** Здание «в руке» — режим постройки включён. */
  armed: boolean;
  /** На клетке жила, которую ещё не выработали. */
  liveDeposit: boolean;
}

/** Клетка внутри поля? Одна проверка на обычное нажатие и на Shift. */
export function isInsideField(x: number, y: number, width: number, height: number): boolean {
  return x >= 0 && y >= 0 && x < width && y < height;
}

export function resolveMapClick(input: MapClickInput): MapClickAction {
  if (!isInsideField(input.x, input.y, input.width, input.height)) return 'ignore';
  /*
   * Занятая клетка — всегда «посмотреть», даже со зданием в руке: стор всё равно откажет, а до
   * отказа игрок получал окно «вне сети, всё равно поставить?» про клетку, где уже стоит завод.
   * Здание из руки при этом не пропадает.
   */
  if (input.occupied) return 'select';
  if (input.armed) return 'place';
  if (input.liveDeposit) return 'arm-miner';
  return 'select';
}
