/**
 * ГЕНЕРАЦИЯ ВАЛЮТ — подсистема тика как чистая функция (bigplan.md, пункт 22).
 *
 * Всё, что за тик прибавляется к кредитам, очкам исследований и влиянию, плюс единственное
 * списание — содержание активных политик.
 *
 * ПОЧЕМУ ЭТО ОДИН МОДУЛЬ, А НЕ ЧЕТЫРЕ РАЗБРОСАННЫХ БЛОКА
 * Внутри тика это были четыре независимых куска, каждый со своим `nextCurrency = {...}`.
 * Из-за этого было невозможно увидеть главное: ВСЁ здесь умножается на `energyEfficiency`
 * (кроме фиксированных выплат от политик и содержания), и любой новый источник валюты
 * легко забывал этот множитель — то есть при полном обесточивании базы продолжал капать.
 *
 * КОНТРАКТ. Функция ничего не мутирует и возвращает НОВОЕ значение валют плюс приход и содержание
 * влияния. По ним вызывающий предупреждает о нуле и отключает политики (influenceReserve.ts):
 * политики — не валюта, и трогать их отсюда было бы смешением слоёв.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import type { CurrencyState } from '../gameTypes';
import { policyUpkeepPerSecond } from './influenceReserve';
import {
  baseCreditsPerSecond,
  baseInfluencePerSecond,
  baseResearchPointsPerSecond,
  poweredMultipliers,
  type PlacedState,
  type ProximityMultipliers,
} from '../production/currencyRates';

export interface CurrencyGenerationInput {
  currency: CurrencyState;
  /** Клетки базы: по ним считаются ставки очков исследований и влияния. */
  tiles: Record<string, string>;
  /** Уровни клеток и остановленные клетки (п. 54). Не заданы — каждая клетка первого уровня и работает. */
  placed?: PlacedState;
  /** Секунды тика. */
  dt: number;
  /**
   * Эффективность энергосети (0..1). Обесточенная база не должна печатать ни очки, ни
   * кредиты — это тот множитель, который легче всего забыть в новом источнике дохода.
   */
  energyEfficiency: number;
  /**
   * Какую часть отдаёт каждый вид зданий поддержки (supportUpkeep.ts). Не задана — всех режет
   * `energyEfficiency`.
   */
  supportWork?: Readonly<Record<string, number>>;
  /** Кредиты, вырученные Smart-Broker'ом в этом тике. Уже посчитаны, множители не нужны. */
  autoSellCredits: Decimal;
  /** Множители скорости исследований: артефакты, вознесение, повторяемые, политики, культура. */
  researchMultipliers: {
    artifacts: number | Decimal;
    ascension: number | Decimal;
    repeatable: number | Decimal;
    policies: number | Decimal;
    /** Университеты и Вечный маяк (bigplan 52). Не задан — эффекта нет. */
    culture?: number;
    /** Улучшения престижа за QP (bigplan 59). Не задан — эффекта нет. */
    prestige?: number;
    /** «Общий архив» гильдии (guildBoosts.ts). Не задан — эффекта нет. */
    guild?: number;
    /** Бонус планеты (mapBonuses.ts). Не задан — его нет. */
    planet?: number;
    /** Работающие мегаструктуры (аудит 12.2026, п. 69). Не задан — эффекта нет. */
    megastructures?: number;
  };
  /**
   * Очки исследований от культурных зданий в секунду — их бывшая «наука» (bigplan 52,
   * cultureResearchPerSecond). Идут через те же множители, что и выпуск лабораторий. Вместе с
   * `supportWork` приходят уже урезанными по энергии.
   */
  cultureResearchPerSecond?: Decimal;
  /** Фиксированная выплата кредитов от политик, в секунду. */
  policyCreditsPerSecond: Decimal;
  /** Прибавка «идеологических» политик к притоку влияния. */
  influenceMultiplier: number;
  /** Активные политики: с них берётся содержание. */
  activePolicies: readonly string[];
  /**
   * Множители соседства и районов по id (currencyProximityMultipliers): научный кампус для
   * лабораторий, охлаждение для ферм. Без них — ставка без соседства.
   */
  proximityMultipliers?: ProximityMultipliers;
}

export interface CurrencyGenerationResult {
  currency: CurrencyState;
  /** Очки исследований в секунду со всеми множителями: это число и показывает шапка. */
  researchIncome: number;
  /** Приход влияния со всеми множителями и содержание политик, /с. */
  influenceIncome: number;
  influenceUpkeep: number;
}

export function generateCurrencies(input: CurrencyGenerationInput): CurrencyGenerationResult {
  const {
    currency,
    tiles,
    placed,
    dt,
    energyEfficiency,
    autoSellCredits,
    researchMultipliers,
    policyCreditsPerSecond,
    influenceMultiplier,
    activePolicies,
    cultureResearchPerSecond,
  } = input;

  // Энергия — здесь, до сложения: у каждого вида зданий своя доля работы.
  const multipliers = poweredMultipliers(input.proximityMultipliers, input.supportWork, energyEfficiency);

  let credits = currency.credits;
  let researchPoints = currency.researchPoints;
  let influence = currency.influence;
  let researchIncome = 0;

  // Выручка биржевого автопродавца: уже итоговая сумма, домножать нечем.
  if (autoSellCredits.gt(0)) credits = credits.add(autoSellCredits);

  /*
   * Очки исследований. Ставка живёт в production/currencyRates, чтобы панель валют
   * показывала ровно то число, которое тик и производит: раньше она читала
   * несуществующее поле Building.production.researchPoints и всегда рисовала +0/с.
   */
  let rpPerSec = baseResearchPointsPerSecond(tiles, multipliers, placed);
  if (cultureResearchPerSecond && cultureResearchPerSecond.gt(0)) {
    rpPerSec = rpPerSec.add(input.supportWork ? cultureResearchPerSecond : cultureResearchPerSecond.mul(energyEfficiency));
  }
  if (rpPerSec.gt(0)) {
    let gained = rpPerSec
      .mul(dt)
      .mul(D(researchMultipliers.artifacts))
      .mul(D(researchMultipliers.ascension))
      .mul(D(researchMultipliers.repeatable))
      .mul(D(researchMultipliers.policies));
    const culture = researchMultipliers.culture ?? 1;
    if (culture !== 1 && Number.isFinite(culture) && culture > 0) gained = gained.mul(culture);
    const prestige = researchMultipliers.prestige ?? 1;
    if (prestige !== 1 && Number.isFinite(prestige) && prestige > 0) gained = gained.mul(prestige);
    const planet = researchMultipliers.planet ?? 1;
    if (planet !== 1) gained = gained.mul(planet);
    const guild = researchMultipliers.guild ?? 1;
    if (guild !== 1) gained = gained.mul(guild);
    const megastructures = researchMultipliers.megastructures ?? 1;
    if (megastructures !== 1 && Number.isFinite(megastructures) && megastructures > 0) gained = gained.mul(megastructures);
    researchPoints = researchPoints.add(gained);
    if (dt > 0) researchIncome = gained.toNumber() / dt;
  }

  // Биткоин-фермы печатают кредиты (ставка — в currencyRates, там же, где у очков и влияния).
  const farmCreditsPerSec = baseCreditsPerSecond(tiles, multipliers, placed);
  if (farmCreditsPerSec.gt(0)) {
    credits = credits.add(farmCreditsPerSec.mul(dt));
  }

  /*
   * Фиксированная выплата от политик. Умышленно БЕЗ energyEfficiency: это не производство,
   * а бюджетная строка — она не зависит от того, есть ли на базе свет.
   */
  if (policyCreditsPerSecond.gt(0)) {
    credits = credits.add(policyCreditsPerSecond.mul(dt));
  }

  // Влияние с политических центров.
  const influenceIncome = baseInfluencePerSecond(tiles, multipliers, placed).mul(influenceMultiplier);
  if (influenceIncome.gt(0)) influence = influence.add(influenceIncome.mul(dt));

  // Содержание активных политик — единственное списание в этом модуле.
  const influenceUpkeep = policyUpkeepPerSecond(activePolicies);
  if (influenceUpkeep > 0) influence = influence.sub(D(influenceUpkeep).mul(dt)).max(D(0));

  return {
    currency: { ...currency, credits, researchPoints, influence },
    researchIncome,
    influenceIncome: influenceIncome.toNumber(),
    influenceUpkeep,
  };
}
