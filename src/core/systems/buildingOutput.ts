/**
 * ЧТО ДАЁТ ЗДАНИЕ, КОГДА ЭТО НЕ РЕСУРС: очки, влияние, кредиты, урон, щит (bigplan 71).
 *
 * Инспектор показывал только `production`, а у лабораторий, Политического Центра, ферм и обороны его
 * нет: игрок копил влияние на платформу и нигде не видел, что здание даёт 0.2 в секунду, — а о том,
 * что одной турели на волну мало, узнавал по разбитому корпусу.
 */

import type Decimal from 'break_eternity.js';
import type { Building, ResourceType } from '../gameTypes';
import type { CultureBuildingEffect, CultureBuildingType } from '../gameTypes.culture';
import { getCultureBuilding, isCultureBuilding, scienceToResearchRate } from '../constants/cultureBuildings';
import { resourceLabel } from '../i18n/label';
import { plural } from '../i18n/plural';
import { D, formatNumber } from '../math/format';
import { BASE_RESOURCE_MAX } from './baseStorage';
import { expandWarehouseProductionMultipliers } from './storageNetwork';
import { CREDITS_PER_SECOND, INFLUENCE_PER_SECOND, RP_PER_SECOND } from '../production/currencyRates';

const CURRENCIES = [
  { label: 'Очки исследований', rates: RP_PER_SECOND },
  { label: 'Влияние', rates: INFLUENCE_PER_SECOND },
  { label: 'Кредиты', rates: CREDITS_PER_SECOND },
];

/** «0.60/с», а у медленных производств — за час: «+0.00/с» у Кузницы Дайсона не говорило ничего (bigplan 73). */
export function paceText(perSecond: Decimal): string {
  return perSecond.gt(0) && perSecond.lt(0.01) ? `${formatNumber(perSecond.mul(3600))}/ч` : `${formatNumber(perSecond)}/с`;
}

/** Паспортный выпуск на уровне — ресурсы и валюты: «Влияние 0.40/с». null — здание ничего не выпускает. */
export function outputText(building: Pick<Building, 'id' | 'production'>, level: number): string | null {
  const parts = Object.entries(building.production ?? {}).map(
    ([res, amount]) => `${resourceLabel(res as ResourceType)} ${paceText(D(amount as Decimal).mul(level))}`,
  );
  for (const { label, rates } of CURRENCIES) {
    const rate = rates[building.id];
    if (rate !== undefined) parts.push(`${label} ${formatNumber(D(rate).mul(level))}/с`);
  }
  return parts.length > 0 ? parts.join(', ') : null;
}

/** Очки, влияние и кредиты клетки: `work` — какую долю отдаёт здание при такой энергосети. null — валют не даёт. */
export function currencyText(buildingId: string, level: number, work = 1): string | null {
  const parts = CURRENCIES.filter(({ rates }) => rates[buildingId] !== undefined).map(
    ({ label, rates }) => `${label} ${paceText(D(rates[buildingId]).mul(level * work))}`,
  );
  return parts.length > 0 ? parts.join(', ') : null;
}

/**
 * Сколько места добавляет склад: «Руда +1.00K, Лёд +1.00K и ещё 21». `bonus` — исследования и батареи: без
 * них панель обещала «+500 за уровень», а лимит рос на тысячу (bigplan 71). null — место не прибавляет.
 */
export function capacityText(
  building: Pick<Building, 'id' | 'productionMultipliers'>,
  level: number,
  bonus: (resource: ResourceType) => number,
  limit: number,
): string | null {
  const adds = Object.entries(
    expandWarehouseProductionMultipliers(building.id, building.productionMultipliers, BASE_RESOURCE_MAX),
  ) as Array<[ResourceType, Decimal]>;
  if (adds.length === 0) return null;
  const parts = adds.map(([res, n]) => `${resourceLabel(res)} +${formatNumber(D(n).mul(level).mul(bonus(res)))}`);
  const more = parts.length - limit;
  return parts.slice(0, limit).join(', ') + (more > 0 ? ` и ещё ${more}` : '');
}

/**
 * Боевые числа обороны. Уровень на них не влияет (upgradeUse.ts), поэтому его здесь и нет; `force` — исследования,
 * Ядро и политики (defenseForce.ts), без него — паспорт.
 */
export function defenseText(
  building: Pick<Building, 'combat' | 'defense'>,
  force: { damage: number; shield: number; regen: number; energy: number } = { damage: 1, shield: 1, regen: 1, energy: 1 },
): string | null {
  const { combat, defense } = building;
  if (combat) {
    return `Урон ${formatNumber(combat.dps.mul(force.damage))}/с, в бою тратит ${formatNumber(combat.energyPerSecond.mul(force.energy))} ⚡/с`;
  }
  if (defense) {
    return (
      `Щит ${formatNumber(defense.shieldMaxHp.mul(force.shield))}, в бою восстанавливает ` +
      `${formatNumber(defense.shieldRegenPerSecond.mul(force.regen))}/с за ${formatNumber(defense.energyPerSecond.mul(force.energy))} ⚡/с`
    );
  }
  return null;
}

/** Подпись особого эффекта культурного здания — ровно того, что применяет тик (bigplan 52). */
function cultureEffectText(effect: CultureBuildingEffect): string {
  const pct = `${Math.round(effect.value * 100)} %`;
  switch (effect.type) {
    case 'global_productivity':
      return `+${pct} выпуска базы`;
    case 'research_speed':
      return `+${pct} к исследованиям`;
    case 'pollution_reduction':
      return `−${pct} отходов`;
  }
}

/**
 * Что даёт базе культурное здание. «Наука» — это очки исследований, поэтому уже переведена в них. income — доля
 * паспорта, которая доходит на деле: счастье и энергосеть. Без неё карточка обещала 2.00, а давала 2.30 (bigplan 77).
 */
export function cultureText(buildingId: string, income = 1): string | null {
  const def = isCultureBuilding(buildingId) ? getCultureBuilding(buildingId as CultureBuildingType) : undefined;
  if (!def) return null;
  const culture = def.culturePerSecond.mul(income);
  const research = def.sciencePerSecond.mul(scienceToResearchRate() * income);
  const parts = [
    culture.gt(0) ? `Культура +${formatNumber(culture)}/с` : null,
    research.gt(0) ? `ОИ +${formatNumber(research)}/с` : null,
    def.happinessBonus > 0 ? `Счастье +${def.happinessBonus}` : null,
    ...(def.specialEffects ?? []).map(cultureEffectText),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

const SHORT_CURRENCY: Record<string, string> = { 'Очки исследований': 'ОИ' };

/**
 * Строка каталога: что здание даст на первом уровне — выпуск, урон, щит, место, культура (bigplan 73). Урон
 * турели до постройки был только во всплывающей подсказке, а на телефоне подсказок нет. null — сказать
 * числом нечего, остаётся описание.
 */
export function offerText(
  building: Pick<Building, 'id' | 'production' | 'productionMultipliers' | 'combat' | 'defense' | 'powerGridRadius' | 'energyConsumption'>,
): string | null {
  const { combat, defense, powerGridRadius } = building;
  /*
   * Оборона платформы берёт энергию и в тишине, а в бою — ещё столько-то. Строка называла только прибавку: под
   * турель ставили станцию на 8 ⚡/с, а ей нужно 20 (bigplan 77). У обороны базы постоянного расхода нет.
   */
  const idle = D(building.energyConsumption ?? 0);
  const battleDraw = (extra: Decimal) => `${formatNumber(idle)} ⚡/с, в бою ${formatNumber(extra.add(idle))} ⚡/с`;
  const parts = Object.entries(building.production ?? {}).map(
    ([res, amount]) => `${resourceLabel(res as ResourceType)} +${paceText(D(amount as Decimal))}`,
  );
  for (const { label, rates } of CURRENCIES) {
    const rate = rates[building.id];
    if (rate !== undefined) parts.push(`${SHORT_CURRENCY[label] ?? label} +${formatNumber(D(rate))}/с`);
  }
  if (combat) parts.push(`Урон ${formatNumber(combat.dps)}/с`, idle.gt(0) ? battleDraw(combat.energyPerSecond) : `в бою −${formatNumber(combat.energyPerSecond)} ⚡/с`);
  if (defense) {
    parts.push(
      `Щит ${formatNumber(defense.shieldMaxHp)}`,
      ...(idle.gt(0)
        ? [`в бою +${formatNumber(defense.shieldRegenPerSecond)}/с`, battleDraw(defense.energyPerSecond)]
        : [`в бою +${formatNumber(defense.shieldRegenPerSecond)}/с за ${formatNumber(defense.energyPerSecond)} ⚡/с`]),
    );
  }
  const places = Object.entries(building.productionMultipliers ?? {}) as Array<[ResourceType, Decimal]>;
  if (places.length > 0) {
    // Склад прибавляет место всем ресурсам, в паспорте у него названы не все (storageNetwork.ts).
    const all = building.id === 'warehouse_mk1' || building.id === 'advanced_warehouse_mk1';
    const named = places.slice(0, 3).map(([res, n]) => `${resourceLabel(res)} +${formatNumber(n)}`);
    parts.push(`Место: ${named.join(', ')}${all ? ' и всё остальное' : ''}`);
  }
  const culture = cultureText(building.id);
  if (culture) parts.push(culture);
  // Подстанция сама ничего не выпускает: её дело — дотянуть сеть.
  if (parts.length === 0 && powerGridRadius) {
    parts.push(`Сеть на ${powerGridRadius} ${plural(powerGridRadius, 'клетку', 'клетки', 'клеток')} вокруг`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}
