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
