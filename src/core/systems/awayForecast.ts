/**
 * ЕСЛИ УЙТИ СЕЙЧАС (bigplan 77): что без игрока встанет первым.
 *
 * О полных складах узнавали, вернувшись. Расчёт тот же, что оплатит отлучку (offlineProgress.ts), только вперёд — и
 * по ставкам последнего живого шага, поэтому обещание и окно «С возвращением» не расходятся.
 */
import type { ResourceType } from '../gameTypes';
import { awaySpan, goodsName, listNames } from '../i18n/away';
import { plural } from '../i18n/plural';
import type { GuildBoost } from './guildBoosts';
import { OFFLINE_EFFICIENCY, OFFLINE_MAX_SECONDS, computeOfflineMining, type AwayState } from './offlineProgress';
import type { OutputMeter } from './outputMeter';

export interface AwayStop {
  resource: ResourceType;
  /** Склад наполнится или запас кончится. */
  kind: 'full' | 'dry';
  /** Через сколько секунд после ухода. */
  after: number;
}

export interface AwayForecast {
  /** По времени, ближайшее первым. */
  stops: AwayStop[];
  /** Сколько товаров база делает и сколько из них уже некуда класть. */
  goods: number;
  fullNow: number;
  /** До какой доли обычной работы база дотянет без игрока. */
  efficiency: number;
}

/** null — шага ещё не было, считать не по чему. */
export function forecastAway(
  state: AwayState,
  meter: OutputMeter,
  now: number,
  extra: { nightShift?: { rentPerSecond: number; efficiency: number }; guildBoosts?: readonly GuildBoost[] } = {},
): AwayForecast | null {
  if (!meter.away) return null;
  const awayMs = OFFLINE_MAX_SECONDS * 1000;
  const outcome = computeOfflineMining({ before: state, after: state, meter, awayMs, now: now + awayMs, ...extra });
  if (!outcome) return null;
  const { report } = outcome;
  const stops: AwayStop[] = [];
  for (const g of report.gains) if (g.fullAfter !== undefined && g.resource !== 'energy') stops.push({ resource: g.resource, kind: 'full', after: g.fullAfter });
  for (const s of report.spent) if (s.lastedSeconds !== undefined) stops.push({ resource: s.resource, kind: 'dry', after: s.lastedSeconds });
  stops.sort((a, b) => a.after - b.after);
  // Полон сейчас, а не к концу: рядом «Склад» считает полные сам, и числа обязаны совпасть.
  const isFull = (r: ResourceType) => state.resources[r].max.gt(0) && state.resources[r].amount.gte(state.resources[r].max);
  return {
    stops,
    goods: report.goods,
    fullNow: report.full.filter((r) => r !== 'energy' && isFull(r)).length,
    efficiency: report.nightShift ? report.efficiency : OFFLINE_EFFICIENCY,
  };
}

/** Ближайших двух хватает: дальше игрок откроет список сам, он отсортирован по этому же времени. */
const NEAREST = 2;

/** «Если уйти сейчас: 2 склада из 14 уже полны; через 20 мин встанет газ, через 1 ч — сталь.» Пусто — говорить не о чем: базы ещё нет. */
export function forecastText(forecast: AwayForecast): string {
  if (forecast.goods === 0) return '';
  if (forecast.fullNow >= forecast.goods) return 'Если уйти сейчас, база стоит: полны все склады.';
  const near = forecast.stops.filter((s) => s.after < OFFLINE_MAX_SECONDS).slice(0, NEAREST);
  // Полные склады стоят уже сейчас: без этих слов «база не встанет» звучало бы при тринадцати полных из четырнадцати.
  const full = forecast.fullNow > 0
    ? `${forecast.fullNow} ${plural(forecast.fullNow, 'склад', 'склада', 'складов')} из ${forecast.goods} уже ${plural(forecast.fullNow, 'полон', 'полны', 'полны')}`
    : '';
  if (near.length === 0) return full ? `Если уйти сейчас: ${full}, остальное не встанет.` : 'Если уйти сейчас, база не встанет.';
  const parts = near.map((stop, i) => {
    const what = stop.kind === 'full' ? 'встанет' : 'кончится';
    const verb = i > 0 && near[i - 1].kind === stop.kind ? '—' : what;
    const when = stop.after < 60 ? 'меньше чем через минуту' : `через ${awaySpan(stop.after)}`;
    return `${when} ${verb} ${goodsName(stop.resource)}`;
  });
  return `Если уйти сейчас: ${full ? `${full}; ` : ''}${listNames(parts, NEAREST)}.`;
}
