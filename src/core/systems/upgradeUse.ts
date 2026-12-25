/**
 * ЕСТЬ ЛИ СМЫСЛ УЛУЧШАТЬ ЗДАНИЕ (аудит 12.2026, п. 151).
 *
 * Уровень клетки умножает выпуск, вместимость и валютные ставки. Турелям, щитам, радарам,
 * броне, культуре, подстанциям и охлаждению он не даёт ничего: бой и соседство берут
 * паспортные числа. Кнопка при этом брала полную цену, и игрок платил за номер уровня.
 *
 * Признак выводится из каталога, а не из списка исключений: новое здание с выпуском получит
 * кнопку само, а здание без него — не получит.
 */

import type { Building } from '../gameTypes';
import { CREDITS_PER_SECOND, INFLUENCE_PER_SECOND, RP_PER_SECOND } from '../production/currencyRates';
import { isTileRuined, requiredDepositForBuilding, type DepositReserves } from './deposits';

const hasEntries = (map: object | undefined): boolean => !!map && Object.keys(map).length > 0;

export function isUpgradeUseful(
  building: Pick<Building, 'id' | 'production' | 'productionMultipliers'>,
): boolean {
  return (
    hasEntries(building.production) ||
    hasEntries(building.productionMultipliers) ||
    building.id in RP_PER_SECOND ||
    building.id in INFLUENCE_PER_SECOND ||
    building.id in CREDITS_PER_SECOND
  );
}

/** «Работает по паспортным числам» читали как «исследования ему не помогают» — а турели они утраивают силу. */
export const USELESS_UPGRADE = 'Уровень этому зданию ничего не даёт.';

/**
 * Почему не улучшить именно эту клетку; null — можно. «Улучшить» и «МАКС» брали полную цену и за шахту
 * на выработанной жиле, которая не заработает уже никогда (bigplan 73).
 */
export function upgradeRefusal(
  building: Parameters<typeof isUpgradeUseful>[0],
  reserves: DepositReserves | undefined,
  key: string,
): string | null {
  if (isTileRuined(requiredDepositForBuilding(building.id), reserves, key)) {
    return 'Жила под зданием выработана, работать оно больше не будет. Разберите его — часть вложенного вернётся.';
  }
  return isUpgradeUseful(building) ? null : USELESS_UPGRADE;
}
