/**
 * МНОЖИТЕЛИ ВЫПУСКА ДЛЯ ГРАФА ПРОИЗВОДСТВА: что шаг игры умножает сверх паспорта, уровня и режима.
 *
 * «Цепочки» и «Аналитика» считают ставки по полю и этих множителей не знали: после престижа
 * занижали выпуск в разы, а штраф логистики не видели вовсе и писали «узких мест нет» при пустом
 * складе (аудит 12.2026, п. 168). Считать их второй раз — завести вторую копию шага, поэтому шаг
 * записывает готовые, раз в секунду.
 *
 * Живёт рядом со стором, а не в состоянии: это не прогресс игрока, и в сейв ему незачем.
 */

const SAMPLE_SECONDS = 1;
/** Меньшая разница ставку на экране не меняет, а граф из-за неё обходил бы всё поле заново. */
const NOTICEABLE = 0.01;

/** Отходы базы в секунду: сколько прибывает, сколько снимают переработчики и сколько может сжечь «Санитар». */
export interface WasteRates {
  waste: number;
  radioactive: number;
  recycled: number;
  burnsWaste: number;
  burnsRadioactive: number;
}

/** Чего графу не нужно, а расчёту отлучки нужно (awayPlan.ts, bigplan 77): энергия клеток и приход влияния. */
export interface AwayRates {
  /** Клетка → энергия, /с, если здание работает на полную: выработка станции и спрос здания. */
  makes: ReadonlyMap<string, number>;
  takes: ReadonlyMap<string, number>;
  /** Лаборатории и склады; отдельно культура и фермы — их гасят первыми. */
  supportMain: number;
  supportShed: number;
  /** Выработка мегаструктур: от скорости базы не зависит. */
  bonusEnergy: number;
  /**
   * Часть скорости базы, которая без игрока кончится или не начнётся: бусты, усиление гильдии, помехи боя.
   * Отлучка вынимает её и возвращает по срокам.
   */
  passing: number;
  /** Во сколько раз буст меняет расход энергии. */
  energyCost: number;
  influenceIncome: number;
}

export interface OutputMeter {
  /** Общая скорость заводов: множит и выпуск, и расход сырья. */
  speed: number;
  /** Расход сырья сверх общей скорости и режима клетки (спецэффекты политик). */
  consumption: number;
  /** Очки исследований в секунду, как их начислил шаг: со всеми множителями. */
  research: number;
  /** Отходы: по ним карточки мегаструктур говорят, что станет с экологией (ecologyOutlook.ts). */
  waste: WasteRates;
  /** Ещё не было ни одного шага — null. */
  away: AwayRates | null;
  /** Здания, которые остановила политика «авто-стоп»: ни выпуска, ни расхода. */
  stopped: ReadonlySet<string>;
  /** «клетка|ресурс» → во сколько раз выпуск отличается от паспорта × уровень × режим. */
  gains: Map<string, number>;
  /** Растёт, когда числа заметно изменились: ключ кэша графа. */
  version: number;
  elapsed: number;
}

const NONE: ReadonlySet<string> = new Set();
const NO_WASTE: WasteRates = { waste: 0, radioactive: 0, recycled: 0, burnsWaste: 0, burnsRadioactive: 0 };

export const createOutputMeter = (): OutputMeter => ({
  speed: 1, consumption: 1, research: 0, waste: NO_WASTE, away: null, stopped: NONE, gains: new Map(), version: 0, elapsed: Infinity,
});

/** Измеритель базы: его пишет шаг игры и читает `liveProduction.ts`. */
export const baseOutputMeter = createOutputMeter();

/** Новая партия на той же странице: клетки те же, а здания на них другие. */
export function resetOutputMeter(meter: OutputMeter): void {
  meter.speed = 1;
  meter.consumption = 1;
  meter.research = 0;
  meter.waste = NO_WASTE;
  meter.away = null;
  meter.stopped = NONE;
  meter.gains.clear();
  meter.version += 1;
  meter.elapsed = Infinity;
}

const differs = (a: number, b: number): boolean => Math.abs(a - b) > NOTICEABLE * Math.max(Math.abs(a), Math.abs(b));

const sameIds = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean =>
  a === b || (a.size === b.size && [...a].every((id) => b.has(id)));

const usable = (value: number): boolean => Number.isFinite(value) && value >= 0;

/** Начало шага. true — в этом шаге множители клеток пора записать. */
export function beginOutputSample(
  meter: OutputMeter,
  dt: number,
  now: { speed: number; consumption: number; stopped?: ReadonlySet<string> | null },
): boolean {
  // Шаг нулевой длины (его зовут, чтобы применить стройку) скорости не показывает.
  if (!(dt > 0)) return false;
  meter.elapsed += dt;
  if (meter.elapsed < SAMPLE_SECONDS) return false;
  meter.elapsed = 0;
  const stopped = now.stopped ?? NONE;
  if (usable(now.speed) && differs(meter.speed, now.speed)) {
    meter.speed = now.speed;
    meter.version += 1;
  }
  if (usable(now.consumption) && differs(meter.consumption, now.consumption)) {
    meter.consumption = now.consumption;
    meter.version += 1;
  }
  if (!sameIds(meter.stopped, stopped)) {
    // Копия: набор пересобирает шаг, и чужая ссылка здесь ничего не обещает.
    meter.stopped = new Set(stopped);
    meter.version += 1;
  }
  return true;
}

const gainKey = (tileKey: string, output: string): string => `${tileKey}|${output}`;

/** Записать множитель клетки: `multiplier` — весь, `nominal` — часть, которую граф считает сам. */
export function noteOutputGain(meter: OutputMeter, tileKey: string, resource: string, multiplier: number, nominal: number): void {
  const gain = multiplier / nominal;
  if (!Number.isFinite(gain)) return;
  const key = gainKey(tileKey, resource);
  const known = meter.gains.get(key);
  if (known !== undefined && !differs(known, gain)) return;
  meter.gains.set(key, gain);
  // Обычное здание без бонусов граф и так считает верно — ради него поле не пересчитываем.
  if (known !== undefined || differs(1, gain)) meter.version += 1;
}

export const outputGain = (meter: OutputMeter, tileKey: string, resource: string): number =>
  meter.gains.get(gainKey(tileKey, resource)) ?? 1;

/**
 * Тот же измеритель, в котором у ни разу не работавших клеток — средний множитель таких же зданий. Клетка вне
 * энергосети своего не записала, и без этого при престиже в сотни раз её потеря выглядела бы копейками (bigplan 77).
 */
export function borrowGains(meter: OutputMeter, tiles: Record<string, string>): OutputMeter {
  const known = new Map<string, { sum: number; count: number }>();
  const add = (key: string, gain: number) => {
    const row = known.get(key);
    if (row) { row.sum += gain; row.count += 1; } else known.set(key, { sum: gain, count: 1 });
  };
  for (const [key, gain] of meter.gains) {
    const bar = key.indexOf('|');
    const id = tiles[key.slice(0, bar)];
    if (!id) continue;
    add(gainKey(id, key.slice(bar + 1)), gain);
    add(gainKey('', key.slice(bar + 1)), gain);
  }
  if (known.size === 0) return meter;
  const gains = new Map(meter.gains);
  for (const [tileKey, id] of Object.entries(tiles)) {
    for (const [key, { sum, count }] of known) {
      const bar = key.indexOf('|');
      const owner = key.slice(0, bar);
      const own = gainKey(tileKey, key.slice(bar + 1));
      if (meter.gains.has(own) || (owner !== id && owner !== '')) continue;
      // Своё здание точнее соседних: общая запись его не перебивает.
      if (owner === '' && known.has(gainKey(id, key.slice(bar + 1)))) continue;
      gains.set(own, sum / count);
    }
  }
  return { ...meter, gains };
}
