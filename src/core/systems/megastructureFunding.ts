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
 *
 * Сам счёт взносов — общий с бесконечными исследованиями: `funding.ts`.
 */

import type Decimal from 'break_eternity.js';
import type { GameState, MegastructureFunds, MegastructureFundKey, MegastructureId, MegastructuresState, ResourceType } from '../gameTypes';
import { MEGASTRUCTURES, megastructureAmount } from '../constants/megastructures';
import { D } from '../math/format';
import { technologyLabel } from '../i18n/label';
import { getBuf } from './baseStock';
import { isPaidUp, laggingLine, linesOf, paidShare, planPayment, type FundingLine } from './funding';

export { addFunds, hasFunds } from './funding';

const ZERO = D(0);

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
export const fundingLines = (id: MegastructureId, funds?: MegastructureFunds): FundingLine<MegastructureFundKey>[] =>
  linesOf(megastructurePrice(id), funds);

export const isFullyFunded = (id: MegastructureId, funds?: MegastructureFunds): boolean => isPaidUp(fundingLines(id, funds));

/** Стройка идёт или закончена: внесено было всё, даже если запись о взносах уже стёрта. */
export const isMegastructureStarted = (id: MegastructureId, { built, constructionQueue }: MegastructuresState): boolean =>
  !!built[id] || constructionQueue.some((job) => job.megastructureId === id);

/**
 * Готовность для вех седьмой главы, 0..1: по САМОЙ ОТСТАЮЩЕЙ позиции (bigplan 73).
 *
 * Среднее закрывало «Половину» при пяти процентах стали: кредиты, влияние и мелкие ресурсы набирались за
 * вечер, а дальше до самого конца не было ни одной вехи — самый длинный кусок пути игрок шёл вслепую.
 *
 * Не по записи о взносах одной: постройка её стирает, и готовая Сфера выглядела бы нетронутой (bigplan 72).
 */
export const fundingProgress = (id: MegastructureId, state: MegastructuresState): number =>
  isMegastructureStarted(id, state) ? 1 : laggingLine(fundingLines(id, state.funds[id])).share;

/** Что спишется при таком взносе — `planPayment` по цене этой мегаструктуры. */
export const planContribution = (
  id: MegastructureId,
  funds: MegastructureFunds | undefined,
  stockOf: (key: MegastructureFundKey) => Decimal,
  want: MegastructureFunds,
): MegastructureFunds => planPayment(fundingLines(id, funds), stockOf, want);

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

/** Что вернётся, если забрать взносы сейчас. Одно на вопрос игроку и на само действие: иначе вопрос соврал бы. */
export const withdrawalOf = (id: MegastructureId, state: Pick<GameState, 'megastructures' | 'resources' | 'grid'>) =>
  splitWithdrawal(state.megastructures.funds[id] ?? {}, (key) => {
    if (key === 'credits' || key === 'researchPoints' || key === 'influence') return null;
    return (state.resources[key]?.max ?? ZERO).sub(getBuf(state.grid.buffers, 'base', key));
  });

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

/**
 * Мегаструктура, которой игрок занят: из доступных — та, куда внесено больше всего, без взносов — первая.
 * У неё взносы раскрыты, у остальных — строкой: четыре цены подряд занимали четыре экрана (bigplan 73).
 */
export function currentMegastructure(
  megastructures: MegastructuresState,
  technologiesOf: (id: MegastructureId) => Record<string, boolean>,
): MegastructureId | null {
  let best: { id: MegastructureId; paid: number } | null = null;
  for (const id of Object.keys(MEGASTRUCTURES) as MegastructureId[]) {
    if (!canFundMegastructure(id, { technologies: technologiesOf(id), megastructures }).ok) continue;
    const paid = paidShare(fundingLines(id, megastructures.funds[id]));
    if (!best || paid > best.paid) best = { id, paid };
  }
  return best?.id ?? null;
}
