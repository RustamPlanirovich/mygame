/**
 * ГАЛАКТИКА: БОНУСЫ И ВОПРОС ПЕРЕД ПОКУПКОЙ (bigplan 71, Б6).
 *
 * Закрытая галактика покупалась одним касанием по карточке — тем же, каким по открытой переходят, — и
 * уносила 50 000 ₡ и 1 000 влияния без единого слова. Часть бонусов при этом пряталась за «+2».
 */

import type { DepositType, ResourceType } from '../gameTypes';
import { dangerLabel, depositLabel, resourceLabel } from '../i18n/label';
import { formatNumber } from '../math/format';

export interface BonusLine {
  resource: string;
  /** «Гелий-3: +50%» */
  text: string;
  good: boolean;
}

/** Все множители галактики, а не первые два. Единица ничего не меняет и строки не стоит. */
export function bonusLines(multipliers: Partial<Record<ResourceType, number>> | undefined): BonusLine[] {
  return Object.entries(multipliers ?? {})
    .map(([resource, mult]) => ({ resource, percent: Math.round((mult - 1) * 100) }))
    .filter(({ percent }) => percent !== 0)
    .map(({ resource, percent }) => ({
      resource,
      text: `${resourceLabel(resource)}: ${percent > 0 ? '+' : '−'}${Math.abs(percent)}%`,
      good: percent > 0,
    }));
}

/**
 * Имя галактики для текста в кавычках. В каталоге перед именем стоит значок, а тосты и вопросы значки
 * вырезают — и от него оставался пробел: «Галактика « Кристальные Пояса» открыта» (bigplan 73).
 */
export const galaxyPlainName = (name: string): string => name.replace(/^[^\p{L}\p{N}]+/u, '');

export interface GalaxyOffer {
  description: string;
  dangerLevel: string;
  resourceBonuses?: Partial<Record<ResourceType, number>>;
  availableDeposits?: readonly DepositType[];
}

/** «хром, титан» — что можно добывать на платформах этой галактики. */
export const galaxyDeposits = ({ availableDeposits = [] }: Pick<GalaxyOffer, 'availableDeposits'>): string =>
  availableDeposits.map((id) => depositLabel(id).toLowerCase()).join(', ');

export interface VeinLine {
  text: string;
  /** Ради этого галактику и берут: на своей планете такого нет. */
  fresh: boolean;
}

/**
 * Жилы галактики против своей планеты (bigplan 77). «Газовые Гиганты» обещали «то, чего нет на вашей планете», а их
 * газ, нефть и углерод лежали под ногами: тысяча влияния уходила на платформу, которой нечего добавить.
 */
export function veinLines({ availableDeposits = [] }: Pick<GalaxyOffer, 'availableDeposits'>, planet: readonly string[] | undefined): VeinLine[] {
  const names = (list: readonly DepositType[]) => list.map((id) => depositLabel(id).toLowerCase()).join(', ');
  if (availableDeposits.length === 0) return [];
  if (!planet) return [{ text: `Жилы: ${names(availableDeposits)}`, fresh: false }];
  const fresh = availableDeposits.filter((id) => !planet.includes(id));
  const known = availableDeposits.filter((id) => planet.includes(id));
  return [
    { text: fresh.length > 0 ? `Новое для вас: ${names(fresh)}` : 'Новых жил нет: выгода только в бонусах', fresh: fresh.length > 0 },
    ...(known.length > 0 ? [{ text: `Есть и на вашей планете: ${names(known)}`, fresh: false }] : []),
  ];
}

/** `reward` — строка о QP за первое открытие (galaxyReward.ts). */
export function unlockGalaxyMessage(
  galaxy: GalaxyOffer,
  cost: { credits: number; influence: number },
  reward: string | null = null,
): string {
  const price = [
    cost.credits > 0 ? `${formatNumber(cost.credits)} ₡` : null,
    cost.influence > 0 ? `${formatNumber(cost.influence)} влияния` : null,
  ].filter(Boolean);
  const bonuses = bonusLines(galaxy.resourceBonuses).map((line) => line.text);
  return [
    galaxy.description,
    `Цена: ${price.length > 0 ? price.join(' и ') : 'бесплатно'}. Возврата нет.`,
    `Бонусы к выпуску: ${bonuses.length > 0 ? bonuses.join(', ') : 'нет'}.`,
    ...(galaxy.availableDeposits?.length ? [`Жилы на платформах: ${galaxyDeposits(galaxy)}.`] : []),
    `Опасность: ${dangerLabel(galaxy.dangerLevel).toLowerCase()}.`,
    ...(reward ? [`${reward}.`] : []),
  ].join('\n');
}
