/**
 * ВЗНОСЫ НА МЕГАСТРУКТУРУ (аудит 12.2026, п. 44).
 *
 * ЧТО ЛОМАЛОСЬ. Мегаструктуру можно было только оплатить целиком со склада, а просила она от
 * 1 млрд стали при честном пределе склада 150–530 млн. Ни одна не строилась, шаг седьмой главы
 * не закрывался, и после шестого престижа игра заходила в тупик.
 *
 * КАК ТЕПЕРЬ. Игрок вносит, сколько есть и сколько хочет; внесённое лежит в сейве отдельно от
 * склада (`megastructures.funds`) и предела не имеет. Внесено всё — стройка начинается сама.
 * Цена ниже прежней: делители — параметры редактора, полная цена остаётся в каталоге.
 *
 * ВНЕСЁННОЕ НЕ ПРОПАДАЕТ И НЕ ПЕЧАТАЕТСЯ. Запись держится до конца стройки, поэтому отмена
 * возвращает ровно то, что лежит в записи. Забрать можно столько, сколько влезет на склад;
 * остальное остаётся во взносах, а не сгорает. Если администратор снизил цену и внесено уже
 * больше неё, позиция считается закрытой, а сама запись не меняется.
 */

import type Decimal from 'break_eternity.js';
import type { MegastructureFunds, MegastructureFundKey, MegastructureId, MegastructuresState, ResourceType } from '../gameTypes';
import { MEGASTRUCTURES, megastructureAmount } from '../constants/megastructures';
import { D } from '../math/format';
import { technologyLabel } from '../i18n/label';

const ZERO = D(0);

export interface FundingLine {
  key: MegastructureFundKey;
  price: Decimal;
  paid: Decimal;
  /** Сколько ещё внести; 0 — позиция закрыта. */
  left: Decimal;
  /** Доля внесённого, 0..1. */
  share: number;
}

/** Цена с учётом делителей редактора. Каталог хранит полную, до делителей. */
export function megastructurePrice(id: MegastructureId): MegastructureFunds {
  const { credits, researchPoints, influence, resources } = MEGASTRUCTURES[id].buildCost;
  const price: MegastructureFunds = {
    credits: megastructureAmount('credits', credits),
    researchPoints: megastructureAmount('researchPoints', researchPoints),
    influence: megastructureAmount('influence', influence),
  };
  for (const [res, amount] of Object.entries(resources)) {
    price[res as ResourceType] = megastructureAmount('resources', amount);
  }
  return price;
}

/** Цена и внесённое по позициям — в порядке каталога: валюты, потом ресурсы. */
export function fundingLines(id: MegastructureId, funds: MegastructureFunds = {}): FundingLine[] {
  return (Object.entries(megastructurePrice(id)) as Array<[MegastructureFundKey, Decimal]>).map(([key, price]) => {
    const paid = funds[key] ?? ZERO;
    const rest = price.sub(paid);
    // Хвост двоичного округления (внесли 0,1 десять раз) не должен держать стройку вечно.
    const left = rest.lte(price.mul(1e-9)) ? ZERO : rest;
    return { key, price, paid, left, share: left.lte(0) ? 1 : paid.div(price).toNumber() };
  });
}

export const isFullyFunded = (id: MegastructureId, funds?: MegastructureFunds): boolean =>
  fundingLines(id, funds).every((line) => line.left.lte(0));

/** Общая готовность: среднее по позициям — цены у них разного масштаба, складывать их нельзя. */
export function fundingShare(id: MegastructureId, funds?: MegastructureFunds): number {
  const lines = fundingLines(id, funds);
  return lines.reduce((sum, line) => sum + line.share, 0) / lines.length;
}

/** Стройка идёт или закончена: внесено было всё, даже если запись о взносах уже стёрта. */
export const isMegastructureStarted = (id: MegastructureId, { built, constructionQueue }: MegastructuresState): boolean =>
  !!built[id] || constructionQueue.some((job) => job.megastructureId === id);

/**
 * Готовность для вех седьмой главы, 0..1 (bigplan 72). Не `fundingShare`: постройка стирает взносы, и
 * по ним готовая Сфера выглядела бы нетронутой, а веха «внести четверть» — невыполнимой.
 */
export const fundingProgress = (id: MegastructureId, state: MegastructuresState): number =>
  isMegastructureStarted(id, state) ? 1 : fundingShare(id, state.funds[id]);

export const hasFunds = (funds?: MegastructureFunds): boolean =>
  Object.values(funds ?? {}).some((amount) => !!amount && amount.gt(0));

/**
 * Что спишется, если игрок хочет внести `want`: не больше имеющегося и не больше недостающего.
 * Пустой результат — вносить нечего.
 */
export function planContribution(
  id: MegastructureId,
  funds: MegastructureFunds | undefined,
  stockOf: (key: MegastructureFundKey) => Decimal,
  want: MegastructureFunds,
): MegastructureFunds {
  const payment: MegastructureFunds = {};
  for (const { key, left } of fundingLines(id, funds)) {
    const wanted = want[key];
    if (!wanted) continue;
    const amount = wanted.min(left).min(stockOf(key));
    if (amount.gt(0)) payment[key] = amount;
  }
  return payment;
}

export function addFunds(funds: MegastructureFunds | undefined, payment: MegastructureFunds): MegastructureFunds {
  const next: MegastructureFunds = { ...funds };
  for (const [key, amount] of Object.entries(payment) as Array<[MegastructureFundKey, Decimal]>) {
    next[key] = (next[key] ?? ZERO).add(amount);
  }
  return next;
}

/**
 * Возврат взносов: `back` — уходит игроку, `stay` — не влезло и осталось во взносах.
 * `roomOf` не задаёт предела для валют — им склад не нужен.
 */
export function splitWithdrawal(
  funds: MegastructureFunds,
  roomOf: (key: MegastructureFundKey) => Decimal | null,
): { back: MegastructureFunds; stay: MegastructureFunds } {
  const back: MegastructureFunds = {};
  const stay: MegastructureFunds = {};
  for (const [key, amount] of Object.entries(funds) as Array<[MegastructureFundKey, Decimal]>) {
    if (!amount || amount.lte(0)) continue;
    const room = roomOf(key);
    const taken = room === null ? amount : amount.min(room.max(ZERO));
    if (taken.gt(0)) back[key] = taken;
    const rest = amount.sub(taken);
    if (rest.gt(0)) stay[key] = rest;
  }
  return { back, stay };
}

/** Можно ли вносить: чертёж открыт, мегаструктура не построена и не строится. */
export function canFundMegastructure(
  id: MegastructureId,
  state: { technologies: Record<string, boolean>; megastructures: MegastructuresState },
): { ok: boolean; reason?: string } {
  const { requiredTechnology } = MEGASTRUCTURES[id];
  if (state.megastructures.built[id]) return { ok: false, reason: 'Мегаструктура уже построена' };
  if (state.megastructures.constructionQueue.some((job) => job.megastructureId === id)) {
    return { ok: false, reason: 'Мегаструктура уже строится' };
  }
  if (!state.technologies[requiredTechnology]) {
    // Раньше сюда попадал сырой id технологии.
    return { ok: false, reason: `Требуется технология: «${technologyLabel(requiredTechnology)}»` };
  }
  return { ok: true };
}

/** Можно ли начать стройку: можно вносить, и внесено всё. */
export function canStartMegastructure(
  id: MegastructureId,
  state: { technologies: Record<string, boolean>; megastructures: MegastructuresState },
): boolean {
  return canFundMegastructure(id, state).ok && isFullyFunded(id, state.megastructures.funds[id]);
}
