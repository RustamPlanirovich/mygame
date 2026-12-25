/**
 * СДВИНУТЬ ВСЕ СРОКИ БАЗЫ (bigplan 77).
 *
 * Стройка, экспедиция, контракт, волна, сигнал и буст хранят не «сколько осталось», а миг по часам компьютера. Когда
 * эти часы переводят — или вкладка просыпается, и сколько прошло на самом деле, скажет только сервер, — мгновения
 * надо подвинуть вместе с ними. Раньше так чинили один бой (bigplan 73): волна вставала на место, а стройка и рейсы
 * оставались в будущем на все лишние часы.
 *
 * Здесь только то, что ещё должно случиться или по чему считают паузу. История — когда было уведомление, запись
 * журнала, находка артефакта — не двигается.
 */
import type { GameState, GridState } from '../gameTypes';

/** Части партии, где есть сроки. */
export type TimedParts = Pick<
  GameState,
  | 'grid'
  | 'galaxies'
  | 'fleet'
  | 'megastructures'
  | 'expedition'
  | 'intergalacticLogistics'
  | 'market'
  | 'combat'
  | 'randomEvents'
  | 'retention'
  | 'signalInterception'
  | 'npcTrader'
  | 'icarus'
  | 'daily'
>;

const gridShifted = (grid: GridState, move: (at: number) => number): GridState => {
  const jobs = grid.tileJobs;
  if (!jobs || Object.keys(jobs).length === 0) return grid;
  return { ...grid, tileJobs: Object.fromEntries(Object.entries(jobs).map(([key, job]) => [key, jobShifted(job, move)])) };
};

const jobShifted = <T extends { startedAt: number; pausedAt?: number }>(job: T, move: (at: number) => number): T => ({
  ...job,
  startedAt: move(job.startedAt),
  ...(job.pausedAt !== undefined ? { pausedAt: move(job.pausedAt) } : {}),
});

/** Все сроки партии на `ms` позже (отрицательное — раньше). Ноль в поле значит «не назначено» и нулём остаётся. */
export function shiftTimers<S extends TimedParts>(state: S, ms: number): TimedParts {
  const move = (at: number): number => (at > 0 ? Math.max(1, at + ms) : at);
  const { market, combat, randomEvents, retention, signalInterception: signals } = state;
  return {
    grid: gridShifted(state.grid, move),
    galaxies: {
      ...state.galaxies,
      platforms: state.galaxies.platforms.map((platform) => ({
        ...platform,
        grid: gridShifted(platform.grid, move),
        ...(platform.combat
          ? { combat: { ...platform.combat, waveEndsAt: move(platform.combat.waveEndsAt), nextWaveAt: move(platform.combat.nextWaveAt) } }
          : {}),
      })),
    },
    fleet: { ...state.fleet, buildQueue: state.fleet.buildQueue.map((job) => jobShifted(job, move)) },
    megastructures: {
      ...state.megastructures,
      constructionQueue: state.megastructures.constructionQueue.map((job) => jobShifted(job, move)),
    },
    expedition: { ...state.expedition, endsAt: move(state.expedition.endsAt) },
    intergalacticLogistics: {
      ...state.intergalacticLogistics,
      caravans: state.intergalacticLogistics.caravans.map((caravan) => ({
        ...caravan,
        departureTime: move(caravan.departureTime),
        arrivalTime: move(caravan.arrivalTime),
      })),
    },
    market: {
      ...market,
      nextUpdateAt: move(market.nextUpdateAt),
      ...(market.contracts
        ? { contracts: market.contracts.map((c) => ({ ...c, acceptedAt: move(c.acceptedAt), expiresAt: move(c.expiresAt) })) }
        : {}),
      ...(market.orders
        ? { orders: market.orders.map((o) => ({ ...o, placedAt: move(o.placedAt), expiresAt: move(o.expiresAt) })) }
        : {}),
    },
    combat: {
      ...combat,
      nextWaveAt: move(combat.nextWaveAt),
      waveEndsAt: move(combat.waveEndsAt),
      nextSpawnAt: move(combat.nextSpawnAt),
      lastDamageAt: move(combat.lastDamageAt),
    },
    randomEvents: {
      ...randomEvents,
      nextEventAt: move(randomEvents.nextEventAt),
      activeEvents: randomEvents.activeEvents.map((e) => (e.expiresAt === undefined ? e : { ...e, expiresAt: move(e.expiresAt) })),
    },
    retention: {
      ...retention,
      timeBasedRewards: {
        ...retention.timeBasedRewards,
        lastCollectionTime: move(retention.timeBasedRewards.lastCollectionTime),
        containers: retention.timeBasedRewards.containers.map((c) => ({ ...c, availableAt: move(c.availableAt) })),
      },
    },
    signalInterception: {
      ...signals,
      nextSignalAt: move(signals.nextSignalAt),
      activeSignal: signals.activeSignal
        ? { ...signals.activeSignal, spawnedAt: move(signals.activeSignal.spawnedAt), expiresAt: move(signals.activeSignal.expiresAt) }
        : null,
      activeBoosts: signals.activeBoosts.map((b) => ({ ...b, startedAt: move(b.startedAt), expiresAt: move(b.expiresAt) })),
    },
    npcTrader: { ...state.npcTrader, refreshAt: move(state.npcTrader.refreshAt) },
    icarus: {
      ...state.icarus,
      lastSpokeAt: move(state.icarus.lastSpokeAt),
      said: Object.fromEntries(Object.entries(state.icarus.said).map(([key, at]) => [key, move(at)])),
    },
    daily: { ...state.daily, startedAt: move(state.daily.startedAt) },
  };
}

/** Обычное расхождение часов: из-за него сроки не трогаем. */
const TOLERANCE_MS = 60_000;

/**
 * На сколько подвинуть сроки сейва, записанного «в будущем»: часы спешили, партия записалась, часы поправили —
 * и «Атака · 13 669 с» вместо сорока секунд. Годится, когда времени сервера у сейва нет.
 */
export function futureShiftMs(writtenAt: number, now: number): number {
  const ahead = writtenAt - now;
  return ahead > TOLERANCE_MS ? -ahead : 0;
}
