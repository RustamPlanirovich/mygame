/**
 * НАГРАДА РЕСУРСАМИ: СКОЛЬКО ЛЕГЛО НА СКЛАД И ЧТО СТАЛО С ОСТАТКОМ (аудит 12.2026, п. 138).
 *
 * Ежедневная награда, контейнер снабжения и сигнал прибавляли ресурс к буферу базы целиком, а
 * ближайший тик срезал буфер по вместимости склада. На шестой день календарь обещал 10 000 руды,
 * склад был полон — игрок получал ноль и видел «награда получена».
 *
 * Теперь остаток меняется на кредиты, а сообщение называет то, что зачислено на самом деле.
 * Хранить остаток «до востребования» не стали: это ещё один склад со своим сейвом и панелью ради
 * редкого случая, а кредиты игрок тратит сразу.
 *
 * Обмен — по доле базовой цены (по умолчанию половина): по полной цене полный склад был бы
 * выгоднее свободного, потому что продавать руду руками уже не нужно.
 */

import type Decimal from 'break_eternity.js';
import type { ResourceType } from '../gameTypes';
import { MARKET_BASE_PRICES_BY_RESOURCE } from '../constants/market';
import { resourceLabel } from '../i18n/label';
import { wholeNumber } from '../i18n/rewardLabel';
import { D } from '../math/format';
import { balanceNumber } from '../tuning/balance';
import { checkStorageRoom } from './storageRoom';

const OVERFLOW_CREDIT_SHARE = balanceNumber({
  key: 'rewards.overflow_credit_share',
  group: 'Награды',
  section: 'Остаток сверх склада',
  label: 'Обмен остатка награды на кредиты',
  hint: 'Доля базовой цены за каждую единицу, которой не хватило места на складе. 0 — остаток пропадает.',
  default: 0.5,
  min: 0,
  max: 1,
  step: 0.05,
});

export interface RewardLine {
  resource: ResourceType;
  /** Сколько легло на склад. */
  granted: Decimal;
  /** Сколько не поместилось. */
  overflow: Decimal;
  /** Сколько кредитов пришло взамен остатка. Ноль — у ресурса нет цены (энергия). */
  credits: Decimal;
}

export interface SettledReward {
  lines: RewardLine[];
  /** Кредиты за весь остаток. */
  overflowCredits: Decimal;
}

/** Что лежит на складе и сколько он вмещает. */
export type StockOf = (resource: ResourceType) => { held: Decimal; cap: Decimal };

export function settleResourceReward(
  resources: Partial<Record<ResourceType, Decimal>> | undefined,
  stockOf: StockOf,
): SettledReward {
  const lines: RewardLine[] = [];
  let overflowCredits = D(0);

  for (const [id, amount] of Object.entries(resources ?? {})) {
    const resource = id as ResourceType;
    const { held, cap } = stockOf(resource);
    const { fits, overflow } = checkStorageRoom(amount, held, cap);
    if (fits.lte(0) && overflow.lte(0)) continue;
    const price = MARKET_BASE_PRICES_BY_RESOURCE[resource] ?? D(0);
    const credits = overflow.mul(price).mul(OVERFLOW_CREDIT_SHARE.get()).floor();
    overflowCredits = overflowCredits.add(credits);
    lines.push({ resource, granted: fits, overflow, credits });
  }

  return { lines, overflowCredits };
}

/**
 * Награда, в которой энергии не больше, чем примет накопитель (bigplan 71).
 *
 * У остальных ресурсов остаток меняется на кредиты, а у энергии цены нет: «Тайник» обещал 33 060
 * энергии при накопителе на 850, и вся она пропадала. Обещать лишнее незачем — его убирают, пока
 * награда ещё не показана.
 */
export function energyWithinRoom(
  resources: Partial<Record<ResourceType, Decimal>>,
  stock: { held: Decimal; cap: Decimal },
): Partial<Record<ResourceType, Decimal>> {
  const { energy, ...rest } = resources;
  if (!energy) return resources;
  const fits = checkStorageRoom(energy, stock.held, stock.cap).fits.floor();
  return fits.gt(0) ? { ...rest, energy: fits } : rest;
}

/** Сколько ресурсов назвать поимённо: сигнал развитой базы несёт десятки. */
const NAMED_LINES = 4;

const listLines = (lines: RewardLine[], amountOf: (l: RewardLine) => Decimal): string => {
  const named = lines.slice(0, NAMED_LINES).map((l) => `${resourceLabel(l.resource)} ${wholeNumber(amountOf(l))}`);
  const rest = lines.length - named.length;
  return named.join(', ') + (rest > 0 ? ` и ещё ${rest}` : '');
};

/** Остаток одной фразой или '' — если поместилось всё. `ahead` — предупреждение в панели, до сбора. */
export function describeOverflow(settled: SettledReward, ahead = false): string {
  const verb = ahead ? 'не поместится' : 'не поместилось';
  const paid = settled.lines.filter((l) => l.overflow.gt(0) && l.credits.gt(0));
  const lost = settled.lines.filter((l) => l.overflow.gte(1) && l.credits.lte(0));
  const parts: string[] = [];
  if (paid.length > 0) {
    parts.push(`На склад ${verb}: ${listLines(paid, (l) => l.overflow)} — вместо этого ${wholeNumber(settled.overflowCredits)} ₡.`);
  }
  // Цены нет — менять не на что, но промолчать об этом нельзя.
  if (lost.length > 0) parts.push(`${ahead ? 'Не поместится и пропадёт' : 'Не поместилось и пропало'}: ${listLines(lost, (l) => l.overflow)}.`);
  return parts.join(' ');
}

/** Полный текст сообщения о награде: что зачислено и что стало с остатком. */
export function describeGrantedReward(
  currency: { credits?: Decimal; researchPoints?: Decimal; influence?: Decimal },
  settled: SettledReward,
): string {
  const got: string[] = [];
  if (currency.credits?.gt(0)) got.push(`${wholeNumber(currency.credits)} ₡`);
  if (currency.researchPoints?.gt(0)) got.push(`${wholeNumber(currency.researchPoints)} очков исследований`);
  if (currency.influence?.gt(0)) got.push(`${wholeNumber(currency.influence)} влияния`);
  // Крошку, которой хватило места, не называем: «Руда 0» — не новость.
  const stored = settled.lines.filter((l) => l.granted.gte(1));
  if (stored.length > 0) got.push(listLines(stored, (l) => l.granted));

  const overflow = describeOverflow(settled);
  const head = got.length > 0 ? `Получено: ${got.join(', ')}.` : '';
  return [head, overflow].filter(Boolean).join(' ');
}
