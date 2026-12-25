/**
 * «ВНЕ ЭНЕРГОСЕТИ: ПОСТАВИТЬ ГЕНЕРАТОР» — сразу у этого здания (bigplan 77).
 *
 * Ссылка открывала каталог, а карта оставалась на месте: найти здание, вернуться, «Взять», снова найти — четыре
 * нажатия. Теперь здание на виду, генератор в руке, и остаётся одно — по карте.
 */
import { takeBuilding } from './placement';
import { useUiStore } from './uiStore';

const SOURCE_ID = 'generator_mk1';

export function bringPowerTo(key: string, name: string): void {
  const [x, y] = key.split(',').map(Number);
  takeBuilding(SOURCE_ID);
  useUiStore.getState().showTile({ x, y, building: true, beside: name });
}
