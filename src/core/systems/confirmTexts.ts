/**
 * Что сказать перед необратимым действием (аудит 12.2026, пп. 102, 127).
 *
 * Вопрос «вы уверены?» без цены ошибки ничему не помогает: игрок привыкает жать «да». Поэтому
 * каждый текст называет, что пропадёт и что вернётся. Отдельным чистым модулем — чтобы тест держал
 * суммы: показать одну, а вернуть другую хуже, чем не показать.
 */

import Decimal from 'break_eternity.js';
import type { RepeatableFundKey, ResourceType } from '../gameTypes';
import type { PanelSectionId } from '../../features/uiStore';
import { CHAPTER_SECTION_LABEL } from '../constants/sectionLabels';
import { costLabel } from '../i18n/costLabel';
import { resourceLabel } from '../i18n/label';
import { formatNumber } from '../math/format';
import { DOWNGRADE_REFUND_RATE } from './construction';

/** «Сталь 750, Медь 30» — пустые и нулевые позиции пропускаются. */
export function formatRefund(
  refund: Partial<Record<ResourceType, Decimal>>,
  credits: Decimal = new Decimal(0),
): string {
  const parts = Object.entries(refund)
    .filter(([, amount]) => amount && amount.gt(0))
    .map(([res, amount]) => `${resourceLabel(res)} ${formatNumber(amount!)}`);
  if (credits.gt(0)) parts.push(`кредиты ${formatNumber(credits)}`);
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
    const [a, b] = [formatNumber(from), formatNumber(to)];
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
}

const upgradeShare = (): string => `${Math.round(DOWNGRADE_REFUND_RATE.get() * 100)}%`;

export function demolishMessage(facts: DemolishFacts): string {
  const lines: string[] = [];
  if (facts.evolution > 0) lines.push('Эволюция пропадёт без возврата.');
  if (facts.refund) {
    const text = formatRefund(facts.refund, facts.refundCredits);
    /*
     * Доля улучшений — та же, что у «Понизить» (bigplan 72): раньше окно честно писало «улучшения
     * пропадут без возврата», и знающий игрок сначала понижал здание до первого уровня.
     */
    const upgrades =
      facts.level > 1 ? ` Это вместе с улучшениями до ${facts.level} уровня: за них — ${upgradeShare()}, как при понижении.` : '';
    lines.push(
      text
        ? `Вернётся: ${text}.${upgrades} Излишек сверх вместимости склада пропадёт.`
        : 'Ресурсы за постройку не вернутся.',
    );
  }
  if (lines.length === 0) lines.push('Вернуть здание можно будет только новой постройкой.');
  return lines.join('\n');
}

/**
 * Очки престижа и вознесения: целиком и с пробелами («20 808 941 998»), за пределами точных целых —
 * сокращённо. Одна запись на окно и панель: раньше там стояли «986 190», «986.21K» и «1.6863e+30» об одном
 * и том же, а `formatNumber` писал дробь у целых — «21.0 QP» (bigplan 71).
 */
export function formatPoints(points: number): string {
  return Number.isSafeInteger(points) ? points.toLocaleString('ru-RU') : formatNumber(points);
}

/** «Сгорит и это: …» — строки runLossLines; без них текст не меняется. */
const alsoLost = (losses: readonly string[]): string[] =>
  losses.length > 0 ? [`Сгорит и это — ${losses.join('; ')}.`] : [];

/** Перед престижем: забег закончится. Что переживает сброс — по `performPrestige`. */
export function prestigeMessage(quantumGain: number, losses: readonly string[] = []): string {
  return [
    `Вы получите ${formatPoints(quantumGain)} Quantum Points.`,
    'Забег закончится: здания, склад, кредиты, влияние, технологии, политики, галактики, платформы, флот и мегаструктуры начнутся с нуля — кроме того, что сохраняют улучшения престижа. Банк, бумаги и долги банку обнулятся.',
    ...alsoLost(losses),
    'Останутся Quantum Points, улучшения престижа, достижения, культура, артефакты, сейф биржи и займы между игроками.',
    'Отменить нельзя.',
  ].join('\n');
}

/** Перед выходом из «Творческого режима»: тот же сброс, но без QP (аудит 12.2026, п. 68). */
export function sandboxExitMessage(losses: readonly string[] = []): string {
  return [
    'Забег закончится: здания, склад, кредиты, влияние, технологии, политики, галактики, платформы, флот и мегаструктуры начнутся с нуля. «Квантовая Память» склад песочницы не сохраняет. Банк, бумаги и долги банку обнулятся.',
    ...alsoLost(losses),
    'Quantum Points за песочницу не начисляются, счётчик престижей не вырастет.',
    'Останутся прежние Quantum Points, улучшения престижа и достижения.',
    'Отменить нельзя.',
  ].join('\n');
}

/** «глава 5 — Галактики, Платформы; глава 6 — Флот»: что закроется и когда вернётся. */
const closedUntil = (closing: readonly { chapter: number; sections: readonly PanelSectionId[] }[]): string =>
  closing
    .map(({ chapter, sections }) => `глава ${chapter} — ${sections.map((id) => CHAPTER_SECTION_LABEL[id] ?? '').filter(Boolean).join(', ')}`)
    .join('; ');

/**
 * Перед вознесением: сбрасывается ещё и сам престиж. Что остаётся — по `performAscension`.
 * `closing` — разделы, которых не будет до своих глав (sectionsClosedByAscension): игрок обнаруживал
 * их пропажу уже на пустом поле (bigplan 71).
 */
export function ascensionMessage(
  ascensionGain: number,
  losses: readonly string[] = [],
  closing: readonly { chapter: number; sections: readonly PanelSectionId[] }[] = [],
): string {
  return [
    `Вы получите ${formatPoints(ascensionGain)} Ascension Points.`,
    'Полный сброс: пропадёт всё, что пропадает при престиже, а вместе с ним Quantum Points, все улучшения престижа, уровни повторяемых исследований и взносы на них.',
    ...alsoLost(losses),
    'История начнётся с первой главы: её цели и награды придут снова.',
    ...(closing.length > 0 ? [`Разделы закроются до своих глав: ${closedUntil(closing)}.`] : []),
    'Останутся Ascension Points, бонусы вознесения, достижения, культура, артефакты, сейф биржи и займы между игроками.',
    'Отменить нельзя.',
  ].join('\n');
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
