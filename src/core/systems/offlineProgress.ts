/**
 * ОТСУТСТВИЕ — что база сделала, пока игрока не было в сети, и что об этом сказать.
 *
 * ЗАЧЕМ. Игра идёт только пока открыта вкладка: тик живёт в rAF-цикле
 * (`useOptimizedGameLoop`), и закрытая страница означала полностью остановленную базу.
 * Для idle-игры это худший из возможных сигналов — «уходить нельзя». Теперь отсутствие
 * тоже приносит ресурсы, но с эффективностью ниже 100%, чтобы живая игра оставалась
 * выгоднее офлайна.
 *
 * ПОЧЕМУ НЕ ДОГОНЯЮЩИЕ ТИКИ. Прогнать 8 часов настоящими шагами нельзя: каждый — со сканом
 * сетки, логистикой, боем и рынком. База раскладывается на линии зданий с готовыми ставками
 * (awayPlan.ts), и время идёт отрезками от события до события (awayRun.ts).
 *
 * ЧТО БЫЛО ДО bigplan 77. Одна ставка, застывшая в момент ухода, умножалась на всё время: завод без
 * сырья работал ночь, буст на 30 секунд — тоже, а расход не показывали. Теперь запас и
 * тратится, и показывается: «титан −31, хватило на 1 мин».
 *
 * НАЧИСЛЯЕТСЯ СРАЗУ, окно только рассказывает. Раньше добыча ждала кнопки, и до неё партия была
 * «недоплаченной»: отметку времени в сейве сдвигали назад, и всё, что успело достроиться при открытом
 * окне, после перезагрузки считалось работавшим с самого ухода.
 *
 * ЧТО НАМЕРЕННО НЕ ДЕЛАЕТСЯ БЕЗ ИГРОКА: бой, рынок, загрязнение, культура, исследования, истощение жил.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import type { ActiveBoost, Building, GameState, PolicyId, ResourceType } from '../gameTypes';
import { boostEffects } from './activeBoosts';
import { buildAwayPlan, poweredTiles, ruinedTiles } from './awayPlan';
import { runAway, workedUntil, type AwayIdle, type AwayRunResult, type AwayStock } from './awayRun';
import { effectiveDisabledTiles, type TileJobKind } from './construction';
import { guildMultiplier, NO_GUILD_BOOSTS, type GuildBoost } from './guildBoosts';
import { policyUpkeepPerSecond } from './influenceReserve';
import { jobEndsAt } from './jobs';
import { checkStreakContinuity } from '../../utils/dailyRewardsHelpers';
import type { OutputMeter } from './outputMeter';
import { balanceNumber } from '../tuning/balance';
import { subscribeTuning } from '../tuning/tuning';

const OFFLINE_EFFICIENCY_PARAM = balanceNumber({
  key: 'offline.efficiency',
  group: 'Офлайн',
  label: 'Доля онлайн-выработки за время отсутствия',
  hint: '0.75 — три четверти; живая игра должна оставаться выгоднее',
  default: 0.75,
  min: 0,
  max: 1,
  step: 0.01,
});
const OFFLINE_MAX_SECONDS_PARAM = balanceNumber({
  key: 'offline.max_seconds',
  group: 'Офлайн',
  label: 'Потолок зачтённого отсутствия',
  hint: '43200 с — 12 часов',
  unit: 'с',
  default: 12 * 60 * 60,
  min: 60,
  // Неделя: дальше склады всё равно упираются в потолок, а вклады банка растут неоправданно.
  max: 7 * 24 * 60 * 60,
  step: 600,
});
const OFFLINE_MIN_SECONDS_PARAM = balanceNumber({
  key: 'offline.min_seconds',
  group: 'Офлайн',
  label: 'Минимальное отсутствие для окна «С возвращением»',
  unit: 'с',
  default: 60,
  min: 1,
  max: 3600,
  step: 1,
});

/** Окно «С возвращением» показывают всегда, даже если добавить нечего: молчание после ночи читалось как поломка. */
const ALWAYS_TELL_SECONDS = balanceNumber({
  key: 'offline.always_tell_seconds',
  group: 'Офлайн',
  label: 'С какого отсутствия окно «С возвращением» показывают всегда',
  hint: '600 с — 10 минут; короче — только если базе есть что показать',
  unit: 'с',
  default: 600,
  min: 60,
  max: 86400,
  step: 60,
});

/*
 * Три числа ниже — `let` с подпиской на правки, а не `const`. Их читают не только эта
 * функция, но и окно офлайн-добычи («не больше 12 часов»), и банк (потолок начисления
 * процентов): живая привязка ESM доносит правку администратора до всех без переписывания
 * потребителей, а замороженная копия развела бы обещание окна и реальное начисление.
 */

/** Доля от онлайн-выработки, которая начисляется за время отсутствия. */
export let OFFLINE_EFFICIENCY = OFFLINE_EFFICIENCY_PARAM.get();

/**
 * Потолок зачтённого отсутствия. Без него возвращение через месяц забивало бы все склады
 * до предела одним нажатием и обесценивало бы всю раннюю игру.
 */
export let OFFLINE_MAX_SECONDS = OFFLINE_MAX_SECONDS_PARAM.get();

/**
 * Ниже этого порога окно не показывается, хотя добыча начисляется: перезагрузка страницы и переход
 * между слотами тоже проходят через загрузку сейва, и окно «вы заработали 3 единицы руды» на
 * каждый F5 было бы шумом.
 */
export let OFFLINE_MIN_SECONDS = OFFLINE_MIN_SECONDS_PARAM.get();

subscribeTuning(() => {
  OFFLINE_EFFICIENCY = OFFLINE_EFFICIENCY_PARAM.get();
  OFFLINE_MAX_SECONDS = OFFLINE_MAX_SECONDS_PARAM.get();
  OFFLINE_MIN_SECONDS = OFFLINE_MIN_SECONDS_PARAM.get();
});

/**
 * Мусор офлайн не копится. Он не «добыча», а побочный продукт, который игрок разгребает
 * переработкой; начислять его за отсутствие значило бы встречать вернувшегося игрока
 * забитыми складами вместо награды.
 */
const OFFLINE_EXCLUDED: ReadonlySet<string> = new Set(['waste', 'radioactive_waste']);

export interface OfflineMiningGain {
  resource: ResourceType;
  /** На сколько прибыло на складе. */
  amount: Decimal;
  /** true — склад полон: остальное не поместилось. */
  capped: boolean;
  /** Через сколько секунд после ухода склад наполнился. */
  fullAfter?: number;
}

/** Чего на складе стало меньше: сырьё и энергия, которые съели заводы. */
export interface OfflineSpending {
  resource: ResourceType;
  amount: Decimal;
  /** На сколько секунд хватило запаса. Нет — ещё осталось. */
  lastedSeconds?: number;
}

/** Что «Ночная смена» сделала за это отсутствие. */
export interface NightShiftReport {
  /** Средняя доля обычной работы, до которой она дотянула. */
  efficiency: number;
  /** Сколько энергии она взяла. */
  energyFee: Decimal;
  /** Какую часть смены удалось оплатить, 0..1: 1 — вся ночь оплачена. */
  paidShare: number;
}

/** Работала ли база: всё время, встала на какой-то минуте или замедлилась. */
export type OfflineWork =
  | { kind: 'all' | 'none' }
  | { kind: 'stopped'; seconds: number }
  | { kind: 'slowed'; share: number };

/** Стройка или улучшение, которые закончились без игрока. */
export interface OfflineDone {
  tile: string;
  building: string;
  kind: TileJobKind;
  level?: number;
}

export interface OfflineMiningReport {
  /** Момент ухода, мс. */
  since: number;
  /** Сколько игрока реально не было, секунды. */
  elapsedSeconds: number;
  /** Сколько времени зачли — не больше OFFLINE_MAX_SECONDS, секунды. */
  creditedSeconds: number;
  /** Средняя доля от обычной работы (0..1). */
  efficiency: number;
  /** Склад какого-то товара наполнился. Накопитель энергии не в счёт: полный он почти всегда. */
  anyCapped: boolean;
  /** Прибыло, по убыванию; энергия последней. */
  gains: OfflineMiningGain[];
  spent: OfflineSpending[];
  work: OfflineWork;
  /** Что стоит к возвращению: полные склады из `goods` товаров базы, здания без сырья, выработанные жилы. */
  full: ResourceType[];
  goods: number;
  starving: AwayIdle[];
  ruined: { tile: string; building: string }[];
  done: OfflineDone[];
  /** Содержание политик сверх прихода влияния. */
  policies?: { ids: PolicyId[]; spent: Decimal; offAfter: number | null };
  contractsLost: number;
  expeditionDone: boolean;
  /** Сколько дней было в серии входов, если она прервалась. */
  streakLost: number;
  /** «Ночная смена», если она была включена при уходе. */
  nightShift?: NightShiftReport;
}

/** Часть состояния, по которой считается отсутствие. */
export type AwayState = Pick<
  GameState,
  'grid' | 'buildings' | 'resources' | 'politics' | 'currency' | 'energySupportShare' | 'signalInterception' | 'market' | 'expedition' | 'retention'
>;

export interface OfflineMiningInput {
  /** База в момент ухода: работы, запасы, бусты. */
  before: AwayState;
  /** Она же после первого шага по возвращении: всё, что достроилось, уже стоит, а ставки измерены в `meter`. */
  after: AwayState;
  meter: OutputMeter;
  /** Сколько игрока не было и сколько сейчас на часах, мс. */
  awayMs: number;
  now: number;
  /** То же «сейчас» для календаря наград: переводом часов его не листают (features/awayClock.ts). */
  calendarNow?: number;
  nightShift?: { rentPerSecond: number; efficiency: number };
  /** Усиления гильдии, которые действовали при уходе: дальше они идут до своего срока. */
  guildBoosts?: readonly GuildBoost[];
}

export interface OfflineOutcome {
  report: OfflineMiningReport;
  /** На сколько изменить запас базы. */
  delta: Partial<Record<ResourceType, Decimal>>;
  /** Сделано всего, вместе с тем, что тут же съели заводы, — в счёт «произведено за всё время». */
  made: Partial<Record<ResourceType, Decimal>>;
  influenceSpent: Decimal;
}

const number = (value: Decimal | undefined): number => {
  const n = value?.toNumber() ?? 0;
  return Number.isFinite(n) ? n : 1e300;
};

/** Меньшее на складе не заметить: «+0.01» в окне — шум, а не добыча. */
const NOTICEABLE = 0.05;

/** Здания, чья работа закончилась без игрока, и те, кому они дали энергию: клетка → с какой секунды работает. */
function startsOf(before: AwayState, after: AwayState, since: number, now: number): { startOf: Map<string, number>; done: OfflineDone[]; lastDone: number } {
  const startOf = new Map<string, number>();
  const done: OfflineDone[] = [];
  let lastDone = 0;
  let powerAt = -1;
  for (const [tile, job] of Object.entries(before.grid.tileJobs ?? {})) {
    const endsAt = jobEndsAt(job);
    if (endsAt > now || after.grid.tileJobs?.[tile]) continue;
    const from = Math.max(0, (endsAt - since) / 1000);
    startOf.set(tile, from);
    lastDone = Math.max(lastDone, from);
    done.push({ tile, building: job.buildingId, kind: job.kind, ...(job.targetLevel === undefined ? {} : { level: job.targetLevel }) });
    if (after.buildings.find((b) => b.id === job.buildingId)?.powerGridRadius) powerAt = Math.max(powerAt, from);
  }
  if (powerAt > 0) {
    // Достроенная подстанция подключила соседей: до неё они стояли без энергии.
    const stopped = { ...effectiveDisabledTiles(before.grid.tileDisabled, before.grid.tileJobs) };
    for (const key of ruinedTiles(before.grid)) stopped[key] = true;
    const wasOff = poweredTiles(before.grid, before.buildings as Building[], stopped).stopped;
    for (const key in after.grid.tiles) {
      if (wasOff[key] && !stopped[key] && !startOf.has(key)) startOf.set(key, powerAt);
    }
  }
  return { startOf, done, lastDone };
}

/** Ход времени: бусты и усиление гильдии действуют до своего срока и ни секундой дольше. */
function tempoOf(boosts: readonly ActiveBoost[], guild: readonly GuildBoost[], since: number) {
  const moments = [...boosts.map((b) => b.expiresAt), ...guild.flatMap((b) => [b.from, b.until])];
  if (moments.length === 0) return undefined;
  return {
    edges: moments.map((at) => (at - since) / 1000),
    at: (second: number) => {
      // Полмиллисекунды — чтобы граница отрезка попала по ту сторону срока, а не на него.
      const at = since + second * 1000 + 0.5;
      const boost = boostEffects(boosts, at);
      return { production: boost.production * guildMultiplier(guild, 'production', at), energyCost: boost.energyCost };
    },
  };
}

function workOf(run: AwayRunResult, seconds: number): OfflineWork {
  const { activity } = run;
  if (activity.length === 0 || run.goods === 0) return { kind: 'all' };
  const until = workedUntil(activity);
  if (until <= 0) return { kind: 'none' };
  if (until < seconds * 0.98) return { kind: 'stopped', seconds: until };
  const share = activity[activity.length - 1].share;
  const best = Math.max(...activity.map((a) => a.share));
  return share < best * 0.8 ? { kind: 'slowed', share } : { kind: 'all' };
}

/** Посчитать отсутствие. null — считать нечего: времени не прошло. */
export function computeOfflineMining(input: OfflineMiningInput): OfflineOutcome | null {
  const { before, after, now } = input;
  const elapsed = input.awayMs / 1000;
  if (!(elapsed > 0) || !Number.isFinite(elapsed) || !Number.isFinite(now)) return null;
  const since = now - input.awayMs;
  const seconds = Math.min(elapsed, OFFLINE_MAX_SECONDS_PARAM.get());
  const efficiency = OFFLINE_EFFICIENCY_PARAM.get();

  const { startOf, done, lastDone } = startsOf(before, after, since, now);
  const activePolicies = before.politics.activePolicies;
  const plan = buildAwayPlan({
    grid: after.grid, buildings: after.buildings, activePolicies,
    supportShare: after.energySupportShare, meter: input.meter, startOf,
  });

  const stocks: Partial<Record<ResourceType, AwayStock>> = {};
  for (const key of Object.keys(after.resources) as ResourceType[]) {
    const was = before.resources[key];
    const is = after.resources[key];
    if (!was || !is) continue;
    // Без достроенного места ничего не прибавило: вместимость та, что посчитал первый шаг.
    stocks[key] = { amount: number(was.amount), max: number(done.length > 0 ? was.max : is.max), laterMax: number(is.max) };
  }

  const upkeep = policyUpkeepPerSecond(activePolicies);
  const nightShift = input.nightShift;
  const run = runAway({
    seconds, efficiency, stocks, nightShift,
    lines: plan.lines,
    maxFrom: lastDone,
    bonusEnergy: plan.bonusEnergy,
    deficitRelief: plan.deficitRelief,
    noGrowth: OFFLINE_EXCLUDED,
    tempo: tempoOf(before.signalInterception.activeBoosts, input.guildBoosts ?? NO_GUILD_BOOSTS, since),
    influence: { amount: number(before.currency.influence), drain: Math.max(0, upkeep - plan.influenceIncome) },
  });

  const gains: OfflineMiningGain[] = [];
  const spent: OfflineSpending[] = [];
  const delta: OfflineOutcome['delta'] = {};
  const made: OfflineOutcome['made'] = {};
  for (const key of Object.keys(run.stocks) as ResourceType[]) {
    const row = run.stocks[key]!;
    if (!stocks[key]) continue;
    if (row.made > 0 && !OFFLINE_EXCLUDED.has(key)) made[key] = D(row.made);
    const change = row.end - row.start;
    if (change !== 0) delta[key] = D(change);
    if (OFFLINE_EXCLUDED.has(key)) continue;
    const capped = run.full.includes(key);
    if (change >= NOTICEABLE) {
      gains.push({ resource: key, amount: D(change), capped, ...(capped && row.fullAt !== null ? { fullAfter: row.fullAt } : {}) });
    } else if (change <= -NOTICEABLE) {
      // «Хватило на минуту» — только если больше не прибыло: пустой на миг склад не новость.
      const ranOut = row.emptyAt !== null && row.end < NOTICEABLE;
      spent.push({ resource: key, amount: D(-change), ...(ranOut ? { lastedSeconds: row.emptyAt! } : {}) });
    }
  }
  const byAmount = (a: { resource: ResourceType; amount: Decimal }, b: { resource: ResourceType; amount: Decimal }) =>
    Number(a.resource === 'energy') - Number(b.resource === 'energy') || b.amount.cmp(a.amount);
  gains.sort(byAmount);
  spent.sort(byAmount);

  const isPast = (at: number) => at > since && at <= now;
  const login = before.retention.dailyLogin;
  const streakBroken = login.currentStreak > 1 && !checkStreakContinuity(login.lastLoginDate, input.calendarNow ?? now);
  const influenceSpent = D(run.influenceSpent);
  return {
    delta,
    made,
    influenceSpent,
    report: {
      since,
      elapsedSeconds: Math.floor(elapsed),
      creditedSeconds: Math.floor(seconds),
      efficiency: run.efficiency,
      anyCapped: gains.some((g) => g.capped && g.resource !== 'energy'),
      gains,
      spent,
      work: workOf(run, seconds),
      full: run.full,
      goods: run.goods,
      starving: run.starving,
      ruined: [...ruinedTiles(after.grid)].map((tile) => ({ tile, building: after.grid.tiles[tile] })),
      done,
      ...(run.influenceSpent > NOTICEABLE || run.policiesOffAt !== null
        ? { policies: { ids: [...activePolicies], spent: influenceSpent, offAfter: run.policiesOffAt } }
        : {}),
      contractsLost: (before.market.contracts ?? []).filter((c) => c.acceptedAt > 0 && isPast(c.expiresAt)).length,
      expeditionDone: before.expedition.active && isPast(before.expedition.endsAt),
      streakLost: streakBroken ? login.currentStreak : 0,
      ...(nightShift
        ? { nightShift: { efficiency: run.efficiency, energyFee: D(run.nightFee), paidShare: run.nightShare } }
        : {}),
    },
  };
}

/** Показывать ли окно. Короткое отсутствие начисляется молча, длинное — всегда со словами. */
export function isWorthTelling(report: OfflineMiningReport): boolean {
  if (report.elapsedSeconds >= ALWAYS_TELL_SECONDS.get()) return true;
  if (report.elapsedSeconds < OFFLINE_MIN_SECONDS_PARAM.get()) return false;
  return report.gains.length > 0 || report.spent.length > 0 || report.done.length > 0;
}
