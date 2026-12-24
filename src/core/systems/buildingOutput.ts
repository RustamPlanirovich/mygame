/**
 * ЧТО ДАЁТ ЗДАНИЕ, КОГДА ЭТО НЕ РЕСУРС: очки, влияние, кредиты, урон, щит (bigplan 71).
 *
 * Инспектор показывал только `production`, а у лабораторий, Политического Центра, ферм и обороны его
 * нет: игрок копил влияние на платформу и нигде не видел, что здание даёт 0.2 в секунду, — а о том,
 * что одной турели на волну мало, узнавал по разбитому корпусу.
 */

import type Decimal from 'break_eternity.js';
import type { Building, ResourceType } from '../gameTypes';
import { resourceLabel } from '../i18n/label';
import { D, formatNumber } from '../math/format';
import { CREDITS_PER_SECOND, INFLUENCE_PER_SECOND, RP_PER_SECOND } from '../production/currencyRates';

const CURRENCIES = [
  { label: 'Очки исследований', rates: RP_PER_SECOND },
  { label: 'Влияние', rates: INFLUENCE_PER_SECOND },
  { label: 'Кредиты', rates: CREDITS_PER_SECOND },
];

/** Паспортный выпуск на уровне — ресурсы и валюты: «Влияние 0.40/с». null — здание ничего не выпускает. */
export function outputText(building: Pick<Building, 'id' | 'production'>, level: number): string | null {
  const parts = Object.entries(building.production ?? {}).map(
    ([res, amount]) => `${resourceLabel(res as ResourceType)} ${formatNumber(D(amount as Decimal).mul(level))}/с`,
  );
  for (const { label, rates } of CURRENCIES) {
    const rate = rates[building.id];
    if (rate !== undefined) parts.push(`${label} ${formatNumber(D(rate).mul(level))}/с`);
  }
  return parts.length > 0 ? parts.join(', ') : null;
}

/** Боевые числа обороны. Уровень на них не влияет (upgradeUse.ts), поэтому его здесь и нет. */
export function defenseText(building: Pick<Building, 'combat' | 'defense'>): string | null {
  const { combat, defense } = building;
  if (combat) return `Урон ${formatNumber(combat.dps)}/с, в бою тратит ${formatNumber(combat.energyPerSecond)} ⚡/с`;
  if (defense) {
    return (
      `Щит ${formatNumber(defense.shieldMaxHp)}, в бою восстанавливает ${formatNumber(defense.shieldRegenPerSecond)}/с ` +
      `за ${formatNumber(defense.energyPerSecond)} ⚡/с`
    );
  }
  return null;
}
