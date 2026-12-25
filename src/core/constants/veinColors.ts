/**
 * Цвета жил на карте (bigplan 77). Все значки были белыми на светлом песке: ни отличить жилы одну от другой, ни
 * разглядеть. Новых цветов здесь нет — берём готовые из палитры, поэтому и перекрашиваются они вместе с ней. Цвет или
 * картинка, заданные администратором для самой жилы, важнее.
 */
import type { DepositType } from '../gameTypes';
import { ICON_COLOR, MAP_COLOR, UI_COLOR, UI_EXTRA } from '../tuning/colorParams';
import type { ColorParam } from '../tuning/tuning';

const VEIN_COLOR: Readonly<Record<DepositType, ColorParam>> = {
  ore: MAP_COLOR.yellow,
  ice: MAP_COLOR.blue,
  carbon: UI_EXTRA.lime,
  sand: UI_EXTRA.yellow,
  natural_gas: MAP_COLOR.purple,
  oil: UI_EXTRA.pink,
  uranium: MAP_COLOR.green,
  chrome: MAP_COLOR.text,
  titanium: UI_COLOR.azure[500],
  copper: ICON_COLOR.orange,
};

export const veinColor = (deposit: DepositType): number => VEIN_COLOR[deposit]?.num() ?? MAP_COLOR.text.num();
