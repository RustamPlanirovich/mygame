/**
 * СЕЙЧАС ИЛИ ПОДОЖДАТЬ: срок до порога QP и что купить на очки перезапуска (bigplan 77).
 *
 * «48 377 из 100 000» без срока и «9 QP» без слова о том, на что их хватит, оставляли игрока считать самому.
 * Модуль чистый: сколько очков будет через N секунд, ему говорит вызывающий (features/prestigeForecast.ts).
 */
import type { EndingId, PrestigeState } from '../gameTypes';
import { PRESTIGE_UPGRADES, quantumPointBreakdown, type QuantumPointsInput } from '../constants/prestige';
import { D } from '../math/format';
import { prestigeShop, shopLayout } from './prestigeShop';

/** Дальше прогноз по нынешним ставкам ничего не значит: база успеет стать другой. */
const HORIZON = 30 * 24 * 3600;

/**
 * Через сколько секунд `at` дорастёт до `need`; `null` — за месяц не дорастёт. Делением пополам: выше порога
 * валюты платят по корню, и срок «остаток на скорость» обещал бы втрое меньше.
 */
export function secondsUntil(at: (seconds: number) => number, need: number): number | null {
  if (at(0) >= need) return 0;
  if (at(HORIZON) < need) return null;
  let [low, high] = [0, HORIZON];
  while (high - low > Math.max(1, high * 0.005)) {
    const middle = (low + high) / 2;
    if (at(middle) >= need) high = middle;
    else low = middle;
  }
  return high;
}

const GROWING: Record<string, string> = { credits: 'кредиты', research: 'очки исследований', influence: 'влияние' };

/** Какая валюта принесёт больше всего очков за это время; `null` — ни одна. */
export function fastestSource(now: QuantumPointsInput, later: QuantumPointsInput): string | null {
  const pointsOf = (input: QuantumPointsInput) => new Map(quantumPointBreakdown(input).terms.map((term) => [term.id as string, term.qp]));
  const [before, after] = [pointsOf(now), pointsOf(later)];
  const [best] = Object.keys(GROWING)
    .map((id) => ({ id, gain: (after.get(id) ?? 0) - (before.get(id) ?? 0) }))
    .sort((a, b) => b.gain - a.gain);
  return best.gain > 0 ? GROWING[best.id] : null;
}

/** Больше стольких технологий подряд — уже не «ещё чуть-чуть», а новый план забега. */
const FEW = 3;

/**
 * «Ещё 1 технология → +1 QP»: сколько самых дешёвых изучить, чтобы очков стало больше, — если на них уже хватает.
 * Потраченные очки исследований сами шли в зачёт, поэтому сравнивается итог, а не одно слагаемое.
 */
export function technologyPoints(
  input: QuantumPointsInput,
  multiplier: number,
  costs: readonly number[],
  researchPoints: number,
): { count: number; qp: number } | null {
  const gain = (next: QuantumPointsInput) => Math.floor(quantumPointBreakdown(next).total * multiplier);
  const now = gain(input);
  let spent = 0;
  for (const [i, cost] of costs.slice(0, FEW).entries()) {
    spent += cost;
    if (spent > researchPoints) return null;
    const qp = gain({
      ...input,
      technologiesResearched: (input.technologiesResearched ?? 0) + i + 1,
      researchPoints: input.researchPoints.sub(spent).max(D(0)),
    });
    if (qp > now) return { count: i + 1, qp: qp - now };
  }
  return null;
}

/** «хватит на «А» и «Б»» — на что пойдут `points`; пусто — ни на что. */
export function shopPromise(prestige: PrestigeState, points: number, endings: readonly EndingId[]): string {
  const shop = prestigeShop({ ...prestige, availableQuantumPoints: points }, endings);
  const affordable = shop.filter((item) => item.group === 'affordable');
  if (affordable.length === 0) return '';
  if (affordable.length > 6) return `хватит на любое из ${affordable.length} улучшений`;
  // Порядок магазина: советуемое — первым.
  const [first, ...rest] = shopLayout(shop).front.map((id) => affordable.find((item) => item.id === id)).filter((item) => item !== undefined);
  const name = (item: typeof first) => `«${PRESTIGE_UPGRADES[item.id].name}»`;
  const second = rest.find((item) => first.cost + item.cost <= points);
  return second ? `хватит на ${name(first)} и ${name(second)}` : `хватит на ${name(first)}`;
}
