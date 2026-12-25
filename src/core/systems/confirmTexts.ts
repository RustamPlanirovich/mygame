/**
 * Что сказать перед необратимым действием (аудит 12.2026, пп. 102, 127).
 *
 * Вопрос «вы уверены?» без цены ошибки ничему не помогает: игрок привыкает жать «да». Поэтому
 * каждый текст называет, что пропадёт и что вернётся. Отдельным чистым модулем — чтобы тест держал
 * суммы: показать одну, а вернуть другую хуже, чем не показать. Престиж, вознесение и выход из песочницы —
 * в `restartSummary.ts`: их список общий с экраном.
 */

import Decimal from 'break_eternity.js';
import type { Building, GameState, MegastructureFunds, MegastructureId, RepeatableFundKey, ResourceType } from '../gameTypes';
import { MEGASTRUCTURES } from '../constants/megastructures';
import { costLabel } from '../i18n/costLabel';
import { resourceLabel } from '../i18n/label';
import { formatHave, formatNumber } from '../math/format';
import { downgradeRefund, upgradePrice } from './baseStock';
import { DOWNGRADE_REFUND_RATE } from './construction';
import { paidShare } from './funding';
import { fundingLines, withdrawalOf } from './megastructureFunding';
import type { OutcomeBlock } from './restartSummary';

/** «Сталь 750, Медь 30» — пустые и нулевые позиции пропускаются. */
export function formatRefund(
  refund: Partial<Record<ResourceType, Decimal>>,
  credits: Decimal = new Decimal(0),
): string {
  const parts = Object.entries(refund)
    .filter(([, amount]) => amount && amount.gt(0))
    .map(([res, amount]) => `${resourceLabel(res)} ${formatHave(amount!)}`);
  if (credits.gt(0)) parts.push(`кредиты ${formatHave(credits)}`);
  return parts.join(', ');
}

interface Refund {
  refund: Partial<Record<ResourceType, Decimal>>;
  refundCredits: Decimal;
}

/**
 * Сколько вернёт руина: «Сталь 75–150, кредиты 300–600». Долю бросают кубиком при разборе, поэтому сумма —
 * от и до (bigplan 73).
 */
export function formatRefundRange(least: Refund, most: Refund): string {
  const range = (from: Decimal, to: Decimal): string => {
    const [a, b] = [formatHave(from), formatHave(to)];
    return a === b ? a : `${a}–${b}`;
  };
  const parts = Object.entries(most.refund)
    .filter(([, amount]) => amount && amount.gt(0))
    .map(([res, amount]) => `${resourceLabel(res)} ${range(least.refund[res as ResourceType] ?? new Decimal(0), amount!)}`);
  if (most.refundCredits.gt(0)) parts.push(`кредиты ${range(least.refundCredits, most.refundCredits)}`);
  return parts.join(', ');
}

export interface DemolishFacts {
  name: string;
  /** Уровень клетки, от 1. */
  level: number;
  /** Ступень эволюции, 0 — не развивалось. */
  evolution: number;
  /** Возврат по плану сноса; null — на этой сетке его не посчитать, и число не показываем. */
  refund: Partial<Record<ResourceType, Decimal>> | null;
  refundCredits?: Decimal;
  /** Доля цены постройки, которая вернётся; у недостроенного её нет — возвращается всё уплаченное. */
  rate?: number;
}

const upgradeShare = (): string => `${Math.round(DOWNGRADE_REFUND_RATE.get() * 100)}%`;

export function demolishMessage(facts: DemolishFacts): string {
  const lines: string[] = [];
  if (facts.evolution > 0) lines.push('Эволюция пропадёт без возврата.');
  if (facts.refund) {
    const text = formatRefund(facts.refund, facts.refundCredits);
    /*
     * Доля улучшений — та же, что у «Понизить» (bigplan 72): раньше окно честно писало «улучшения
     * пропадут без возврата», и знающий игрок сначала понижал здание до первого уровня. Слова — как у сноса
     * нескольких: перенести здание нельзя, и по этим долям решают, стоит ли строить его заново (bigplan 77).
     */
    const shares = [
      ...(facts.rate === undefined ? [] : [`${Math.round(facts.rate * 100)}% постройки`]),
      ...(facts.level > 1 ? [`${upgradeShare()} улучшений`] : []),
    ].join(' и ');
    lines.push(
      text
        ? `Вернётся: ${text}${shares && ` — ${shares}`}. Излишек сверх вместимости склада пропадёт.`
        : 'Ресурсы за постройку не вернутся.',
    );
  }
  if (lines.length === 0) lines.push('Вернуть здание можно будет только новой постройкой.');
  return lines.join('\n');
}

/**
 * Вопрос перед понижением, если уплаченные ₡ не вернутся; `null` — вернутся, и спрашивать не о чем (bigplan 73).
 *
 * Уровни, поднятые до того, как игра стала записывать уплаченное, возвращают одни ресурсы. На 205-м уровне
 * это стоило 138 трлн ₡ и снималось одним нажатием — рядом с «Улучшить».
 */
export function downgradeMessage(building: Building, level: number, paidCredits: string | undefined): string | null {
  const rate = DOWNGRADE_REFUND_RATE.get();
  const { credits, ...price } = upgradePrice(building, level - 1);
  if (!credits?.gt(0)) return null;
  const { credits: back = new Decimal(0), ...refund } = downgradeRefund(building, level, rate, paidCredits).refund;
  // Меньше обычной доли — значит, за часть цены запись не отвечает, и она пропадёт.
  if (back.gt(0) && back.gte(credits.mul(rate).mul(0.999))) return null;
  const returned = formatRefund(refund, back);
  return [
    back.gt(0)
      ? `Кредиты вернутся не все: записано меньше, чем стоил уровень ${level}.`
      : `Кредиты за уровень ${level} не вернутся: игра не знает, сколько за него заплачено.`,
    `Поднять обратно: ${formatRefund(price, credits)}.`,
    ...(returned ? [`Вернётся: ${returned}.`] : []),
  ].join('\n');
}

/**
 * Очки престижа и вознесения: целиком и с пробелами («20 808 941 998»), за пределами точных целых —
 * сокращённо. Одна запись на окно и панель: раньше там стояли «986 190», «986.21K» и «1.6863e+30» об одном
 * и том же, а `formatNumber` писал дробь у целых — «21.0 QP» (bigplan 71).
 */
export function formatPoints(points: number): string {
  return Number.isSafeInteger(points) ? points.toLocaleString('ru-RU') : formatNumber(points);
}

/** Взнос на повторяемое исследование, после которого запас почти пуст (bigplan 72). */
export function repeatableEmptyMessage(emptied: readonly RepeatableFundKey[]): string {
  return [
    `Запас опустеет: ${emptied.map(costLabel).join(', ')}.`,
    ...(emptied.includes('energy') ? ['Пока накопитель не наполнится, база живёт только на том, что вырабатывает.'] : []),
    'Назад взнос не отдаётся.',
  ].join('\n');
}

/** Доля стоимости постройки, которую возвращает утилизация корабля (gameStore, scrapShip). */
export const SHIP_SCRAP_REFUND_RATE = 0.3;

export function scrapShipMessage(
  buildCost: Partial<Record<string, Decimal>>,
  level: number,
): string {
  const refund: Partial<Record<ResourceType, Decimal>> = {};
  for (const [res, amount] of Object.entries(buildCost)) {
    // Кредиты утилизация не возвращает — так считает стор.
    if (res === 'credits' || !amount) continue;
    refund[res as ResourceType] = amount.mul(SHIP_SCRAP_REFUND_RATE);
  }
  const lost = level > 1 ? 'Корабль и все его улучшения пропадут.' : 'Корабль пропадёт.';
  const text = formatRefund(refund);
  return text ? `${lost}\nВернётся: ${text}. Кредиты не возвращаются.` : `${lost}\nНичего не вернётся.`;
}

/**
 * «Забрать внесённое?» — кнопка возвращала взносы сразу, и часы копления исчезали с полосы от одного промаха
 * (bigplan 73). Что вернётся, считает то же правило, что и само действие.
 */
export function withdrawQuestion(
  id: MegastructureId,
  state: Pick<GameState, 'megastructures' | 'resources' | 'grid'>,
): { title: string; message: string; blocks: OutcomeBlock[] } {
  const { back, stay } = withdrawalOf(id, state);
  const percent = (funds: MegastructureFunds | undefined) => Math.floor(paidShare(fundingLines(id, funds)) * 100);
  const list = (funds: MegastructureFunds) => Object.entries(funds).map(([key, amount]) => `${costLabel(key)} ${formatNumber(amount!)}`);
  const blocks: OutcomeBlock[] = [{ tone: 'gain', title: 'Вернётся', items: list(back) }];
  if (Object.keys(stay).length > 0) blocks.push({ tone: 'keep', title: 'Не поместится на склад и останется во взносах', items: list(stay) });
  return {
    title: `Забрать внесённое: ${MEGASTRUCTURES[id].name}?`,
    message: `Внесено станет ${percent(stay)}% вместо ${percent(state.megastructures.funds[id])}%.`,
    blocks,
  };
}
