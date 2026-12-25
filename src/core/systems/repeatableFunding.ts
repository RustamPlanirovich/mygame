/**
 * ВЗНОСЫ НА ПОВТОРЯЕМЫЕ ИССЛЕДОВАНИЯ (bigplan 72).
 *
 * ЧТО ЛОМАЛОСЬ. Уровень оплачивался целиком со склада, а просил тысячи складов: главная награда вознесения
 * была витриной.
 *
 * КАК ТЕПЕРЬ. Вносится любая доля любой позиции; внесено всё — уровень поднимается сам. Взносы:
 *   — переживают престиж, как и сами уровни: иначе исследование, на которое нужен не один забег, не купить;
 *   — сгорают при вознесении вместе с уровнями: иначе взнос на двадцатый уровень купил бы пятнадцать первых
 *     в новом круге, и сброс перестал бы сбрасывать;
 *   — назад не отдаются. Склад престиж сжигает, и взнос, который можно забрать, стал бы сейфом мимо
 *     «Квантовой Памяти». Об этом написано на карточке до первого взноса;
 *   — не принимаются в песочнице: её выпуск ×10, а уровни ушли бы в настоящую игру.
 */

import { plural } from '../i18n/plural';
import Decimal from 'break_eternity.js';
import type {
  GameState, RepeatableFundKey, RepeatableResearch, RepeatableResearchId, RepeatableResearchState,
} from '../gameTypes';
import { isSandboxMap } from '../constants/maps';
import { REPEATABLE_RESEARCHES } from '../constants/repeatableResearch';
import { D } from '../math/format';
import { getMaxLevelPerAscension } from '../../utils/repeatableResearchHelpers';
import { getBuf } from './baseStock';
import { addFunds, isPaidUp, linesOf, planPayment, type FundingLine, type Funds } from './funding';

export type RepeatableFunds = Funds<RepeatableFundKey>;

/** Цена уровня, следующего за `level`. Целая: Quantum Points и компьютеры дробными не бывают. */
export function repeatablePrice(id: RepeatableResearchId, level: number): RepeatableFunds {
  const { baseCost, costScaling } = REPEATABLE_RESEARCHES[id];
  // Степень числами: Decimal.pow(2, 3) даёт 7,999…, и целая цена теряла единицу. Сверх double — уже им.
  const plain = Math.pow(costScaling, level);
  const growth = Number.isFinite(plain) ? D(plain) : Decimal.pow(costScaling, level);
  return Object.fromEntries(
    Object.entries(baseCost).map(([key, amount]) => [key, D(amount).mul(growth).floor()]),
  ) as RepeatableFunds;
}

export const repeatableLevel = (state: Pick<RepeatableResearchState, 'researches'>, id: RepeatableResearchId): number =>
  state.researches[id] ?? 0;

export const repeatableLines = (
  state: Pick<RepeatableResearchState, 'researches' | 'funds'>,
  id: RepeatableResearchId,
): FundingLine<RepeatableFundKey>[] => linesOf(repeatablePrice(id, repeatableLevel(state, id)), state.funds[id]);

/** Можно ли вносить. Причина отказа — готовая фраза для карточки. */
export function canFundRepeatable(
  id: RepeatableResearchId,
  state: Pick<GameState, 'ascension' | 'maps' | 'repeatableResearch'>,
): { ok: boolean; reason?: string } {
  if (!state.ascension.unlocks.infiniteResearch) return { ok: false, reason: 'Открывается после первого вознесения' };
  if (isSandboxMap(state.maps.currentMapId)) {
    return { ok: false, reason: 'В «Творческом режиме» взносы не принимаются: добыча здесь ускорена, а уровни остались бы и в настоящей игре.' };
  }
  const max = getMaxLevelPerAscension(state.ascension.ascensionCount);
  if (repeatableLevel(state.repeatableResearch, id) >= max) {
    return { ok: false, reason: `Предел этого круга — ${max} ${plural(max, 'уровень', 'уровня', 'уровней')}. Следующее вознесение его поднимет.` };
  }
  return { ok: true };
}

/** Сколько есть у игрока. Склад — по буферу базы: `resources` лишь его зеркало. */
export function repeatableStock(state: Pick<GameState, 'currency' | 'prestige' | 'grid'>, key: RepeatableFundKey): Decimal {
  if (key === 'credits') return state.currency.credits;
  if (key === 'quantumPoints') return D(state.prestige.availableQuantumPoints);
  return getBuf(state.grid.buffers, 'base', key);
}

/** Что спишется. Quantum Points — только целыми: дробного остатка в магазине престижа не бывает. */
export function planRepeatablePayment(
  lines: readonly FundingLine<RepeatableFundKey>[],
  stockOf: (key: RepeatableFundKey) => Decimal,
  want: RepeatableFunds,
): RepeatableFunds {
  const payment = planPayment(lines, stockOf, want);
  if (payment.quantumPoints) {
    payment.quantumPoints = payment.quantumPoints.floor();
    if (payment.quantumPoints.lte(0)) delete payment.quantumPoints;
  }
  return payment;
}

/** Взнос забирает почти весь запас: столько оставить — всё равно что ничего. */
const EMPTIES_FROM = 0.9;

/** Позиции, запас которых этот взнос опустошит: про них переспрашивают. */
export const emptiedBy = (payment: RepeatableFunds, stockOf: (key: RepeatableFundKey) => Decimal): RepeatableFundKey[] =>
  (Object.entries(payment) as Array<[RepeatableFundKey, Decimal]>)
    .filter(([key, amount]) => amount.gte(stockOf(key).mul(EMPTIES_FROM)))
    .map(([key]) => key);

/**
 * Принять взнос; внесено всё — поднять уровень. `null` — ни взноса, ни уровня.
 *
 * Излишек остаётся на следующий уровень: он бывает, если администратор снизил цену уже после взноса.
 */
export function payRepeatable(
  state: RepeatableResearchState,
  id: RepeatableResearchId,
  payment: RepeatableFunds,
): { next: RepeatableResearchState; raisedTo: number | null } | null {
  const level = repeatableLevel(state, id);
  const price = repeatablePrice(id, level);
  const funds = addFunds(state.funds[id], payment);
  if (!isPaidUp(linesOf(price, funds))) {
    if (Object.keys(payment).length === 0) return null;
    return { next: { ...state, funds: { ...state.funds, [id]: funds } }, raisedTo: null };
  }

  const surplus: RepeatableFunds = {};
  const before = state.stats[id] ?? { totalLevels: 0, highestLevel: 0, totalSpent: {} };
  const totalSpent = { ...before.totalSpent };
  for (const [key, amount] of Object.entries(price) as Array<[RepeatableFundKey, Decimal]>) {
    const rest = (funds[key] ?? D(0)).sub(amount);
    if (rest.gt(0)) surplus[key] = rest;
    totalSpent[key] = (totalSpent[key] ?? 0) + amount.toNumber();
  }
  const { [id]: _spent, ...others } = state.funds;
  return {
    raisedTo: level + 1,
    next: {
      ...state,
      researches: { ...state.researches, [id]: level + 1 },
      funds: Object.keys(surplus).length > 0 ? { ...others, [id]: surplus } : others,
      totalLevelsThisAscension: state.totalLevelsThisAscension + 1,
      stats: {
        ...state.stats,
        [id]: { totalLevels: before.totalLevels + 1, highestLevel: Math.max(before.highestLevel, level + 1), totalSpent },
      },
    },
  };
}

/** Предел одного нажатия: цену без роста администратор может поставить любую. */
const MAX_LEVELS_AT_ONCE = 1000;

/**
 * До `want` уровней разом, но не больше, чем хватает запаса и чем пускает предел круга (bigplan 77): с квадриллионом
 * на счету каждый уровень был отдельным нажатием. `cost` — всё, что спишется, `next` — исследования после.
 */
export function repeatableBulk(
  state: Pick<GameState, 'ascension' | 'repeatableResearch'>,
  id: RepeatableResearchId,
  stockOf: (key: RepeatableFundKey) => Decimal,
  want: number,
): { levels: number; cost: RepeatableFunds; next: RepeatableResearchState } {
  const max = getMaxLevelPerAscension(state.ascension.ascensionCount);
  let next = state.repeatableResearch;
  let cost: RepeatableFunds = {};
  let levels = 0;
  while (levels < Math.min(want, MAX_LEVELS_AT_ONCE) && repeatableLevel(next, id) < max) {
    const rest = Object.fromEntries(repeatableLines(next, id).filter((line) => line.left.gt(0)).map((line) => [line.key, line.left])) as RepeatableFunds;
    const total = addFunds(cost, rest);
    if ((Object.entries(total) as Array<[RepeatableFundKey, Decimal]>).some(([key, amount]) => amount.gt(stockOf(key)))) break;
    const paid = payRepeatable(next, id, rest);
    if (!paid || paid.raisedTo === null) break;
    next = paid.next;
    cost = total;
    levels += 1;
  }
  return { levels, cost, next };
}

/** «+3 %» — сколько дают `levels` уровней. */
export function repeatablePercentText(research: RepeatableResearch, levels: number): string {
  const percent = Math.round(research.valuePerLevel * levels * 1000) / 10;
  return `${levels === 0 || percent === 0 ? '+0' : `${research.effect.less ? '−' : '+'}${percent}`} %`;
}

/** «Скорость зданий базы +3 %» — эффект `levels` уровней словами. */
export const repeatableEffectText = (research: RepeatableResearch, levels: number): string =>
  `${research.effect.label} ${repeatablePercentText(research, levels)}`;
