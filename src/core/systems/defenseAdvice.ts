/**
 * «ПОСТАВЬТЕ ЕЩЁ ТУРЕЛЬ» — А ВЛЕЗАЕТ ЛИ ОНА В НАКОПИТЕЛЬ (bigplan 71).
 *
 * Энергией платят разом, поэтому цена выше вместимости — это «никогда», а не «подкопите». Первая
 * турель (450 ⚡) в стартовые 500 входит, вторая (531) и щит (650) — уже нет, и игрок, которому ИКАР
 * и экран атаки советовали именно их, видел отказ без объяснения. Кто советует, тот и называет
 * недостающий конденсатор; когда накопитель вырос, подсказка исчезает сама.
 */

import type { GameState } from '../gameTypes';
import { plural } from '../i18n/plural';
import { formatNumber } from '../math/format';
import { BASE_SHIELD_ID, BASE_TURRET_ID } from './baseDefenseStatus';
import { buildingCostMultiplierOf, nextCopyCost } from './buildingPrice';

/** Здание, которое поднимает накопитель и доступно с первой минуты. */
export const BATTERY_ID = 'battery_mk1';

export type DefenseAdviceInput = Pick<GameState, 'buildings' | 'politics' | 'prestige' | 'maps' | 'resources'>;

const ADVISED: { id: string; label: string }[] = [
  { id: BASE_TURRET_ID, label: 'турель' },
  { id: BASE_SHIELD_ID, label: 'щит' },
];

/** Чего не хватает накопителю для турели и щита. `null` — всё, что советуют, в него влезает. */
export function defenseStorageHint(state: DefenseAdviceInput): string | null {
  const battery = state.buildings.find((b) => b.id === BATTERY_ID);
  const perBattery = battery?.productionMultipliers?.energy?.toNumber() ?? 0;
  if (!battery || perBattery <= 0) return null;

  const capacity = state.resources.energy.max.toNumber();
  const multiplier = buildingCostMultiplierOf(state);
  const gaps = ADVISED.flatMap(({ id, label }) => {
    const building = state.buildings.find((b) => b.id === id);
    const cost = building ? (nextCopyCost(building, multiplier).energy?.toNumber() ?? 0) : 0;
    return cost > capacity ? [{ label, cost, batteries: Math.ceil((cost - capacity) / perBattery) }] : [];
  });
  if (gaps.length === 0) return null;

  const needs = gaps.map(({ label, cost, batteries }, i) =>
    `на ${label} (${formatNumber(cost)} ⚡) ${
      i === 0
        ? `${plural(batteries, 'нужен', 'нужны', 'нужно')} ещё ${batteries} × «${battery.name}»`
        : `— ${batteries}`
    }`,
  );
  return `Накопитель держит ${formatNumber(capacity)} ⚡: ${needs.join(', ')}.`;
}
