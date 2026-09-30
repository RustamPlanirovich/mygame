import { MAP_COLOR } from '../tuning/colorParams';
import { getTuningVersion } from '../tuning/tuning';

/**
 * Палитра канваса карты.
 *
 * Pixi не читает CSS-переменные, поэтому у карты своя палитра — теперь это параметры редактора
 * (группа «Цвета карты», core/tuning/colorParams.ts), а не литералы.
 *
 * ПОЧЕМУ ГЕТТЕРЫ. `THEME_COLORS.cyberRed` читают в десятках мест — в цикле отрисовки клеток,
 * в модалках, в легенде потоков. Геттер отдаёт действующую правку в момент чтения, и ни одно из
 * этих мест не пришлось переписывать; значение, скопированное при импорте, правку бы не
 * увидело.
 *
 * ПОЧЕМУ КЭШ ПО ВЕРСИИ. Цикл отрисовки карты читает цвета по нескольку раз на клетку, 20 раз в
 * секунду. `param.num()` при действующей правке — проверка регуляркой и разбор hex; тысячи таких
 * вызовов на кадр — лишняя работа ради значения, которое меняется только когда администратор
 * двигает ползунок. Поэтому числа пересчитываются один раз на версию правок.
 *
 * Цвета — Industry Idle dark: фон Dracula, здания почти белым поверх приглушённой сетки,
 * состояния — зелёный / красный / оранжевый.
 */
type MapColorName = keyof typeof MAP_COLOR;

let cachedVersion = -1;
let cached = {} as Record<MapColorName, number>;

function mapColor(name: MapColorName): number {
  const version = getTuningVersion();
  if (version !== cachedVersion) {
    const next = {} as Record<MapColorName, number>;
    for (const key of Object.keys(MAP_COLOR) as MapColorName[]) next[key] = MAP_COLOR[key].num();
    cached = next;
    cachedVersion = version;
  }
  return cached[name];
}

export const THEME_COLORS = {
  /** Фон вокруг поля. */
  get cyberBlack(): number {
    return mapColor('backdrop');
  },
  /** Поверхность поля — #282a36 Dracula. */
  get cyberDark(): number {
    return mapColor('surface');
  },
  /** Линии сетки и неактивные обводки — сетка Dracula из Industry Idle. */
  get cyberGray(): number {
    return mapColor('grid');
  },

  get cyberGreen(): number {
    return mapColor('green');
  },
  get cyberBlue(): number {
    return mapColor('blue');
  },
  get cyberRed(): number {
    return mapColor('red');
  },
  get cyberYellow(): number {
    return mapColor('yellow');
  },
  /** Передний план: здания, подписи — всё, что обязано читаться. */
  get cyberText(): number {
    return mapColor('text');
  },
  get purple(): number {
    return mapColor('purple');
  },

  /*
   * Поля ниже сейчас не читает никто. Параметра у них нет нарочно: ручка в редакторе, которая
   * ничего не двигает, хуже её отсутствия. Понадобятся — объявить в MAP_COLOR, как соседей.
   */
  /** Поверхность панели для всплывающих окон на канвасе. */
  surface: 0x2d2f3a,
  /** Выделение / фокус. */
  selected: 0x8be9fd,
  orange: 0xf39c12,
  brown: 0xa1785a,
};

/** `0x282a36` → `#282a36`, для DOM-стороны канвасного компонента. */
export const hexToCss = (hex: number) => `#${hex.toString(16).padStart(6, '0')}`;
