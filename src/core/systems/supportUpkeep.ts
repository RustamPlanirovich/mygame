/**
 * ЗДАНИЯ ПОДДЕРЖКИ ПЛАТЯТ ЗА ЭНЕРГИЮ И СЫРЬЁ (аудит 12.2026, п. 55).
 *
 * ЧТО БЫЛО СЛОМАНО. Склады, лаборатории, политцентры, фермы, культура — 41 здание без выпуска —
 * не платили ничего: цикл производства начинает с вопроса «есть ли куда складывать выпуск», у
 * них на него всегда ответ «нет», и клетка пропускалась раньше списания. Паспортный расход при
 * этом стоял и в карточке здания, и в шапке.
 *
 * ПОЧЕМУ ПЛАВНО. Базы строились под бесплатную поддержку: по модели аудита база третьей главы
 * падала до 28 % эффективности, поздняя — до 11 %. Поэтому платится ДОЛЯ расхода: и старый
 * сейв, и новая партия начинают с нуля, доля растёт на 10 % за час игры, и игрок видит, сколько станций понадобится к
 * концу. Предел доли — рычаг владельца: ноль возвращает прежнее поведение целиком.
 *
 * ПОЧЕМУ ПРЕДЕЛ — ПОЛОВИНА. База с минимумом станций, в которой ничего не достроили, при полной
 * плате оседает до 36 % мощности, при половине — до 53 %. Владелец начал с половины (24.12.2026)
 * и поднимет предел в редакторе, когда увидит настоящие базы.
 *
 * ЧТО ДЕЛАЕТ НЕХВАТКА. Склад без энергии не теряет вместимость, а подстанция — радиус: их расход
 * только нагружает сеть. Лаборатории, политцентры, фермы и культура отдают меньше — в той мере, в
 * какой уже подключены (`(1 − доля) × как раньше + доля × сколько оплачено`), поэтому скачка нет
 * ни в начале перехода, ни в конце.
 *
 * БОЕВЫЕ ЗДАНИЯ сюда не входят: они платят, как и раньше, только в бою.
 */

import type Decimal from 'break_eternity.js';
import { D, formatNumber } from '../math/format';
import type { Building, ResourceType, TechnologyId } from '../gameTypes';
import { isCultureBuilding } from '../constants/cultureBuildings';
import { isBuildingUnlocked } from '../constants/technologies';
import { CREDITS_PER_SECOND, isCurrencyBuilding } from '../production/currencyRates';
import { balanceNumber } from '../tuning/balance';
import { PLATFORM_ARMOR_IDS, PLATFORM_RADAR_IDS } from './platformDefense';

const GROUP = 'Энергия';
const SECTION = 'Плата зданий без выпуска';

export const SUPPORT_MAX_SHARE = balanceNumber({
  key: 'energy.support_max_share',
  group: GROUP,
  section: SECTION,
  label: 'Верхняя доля: сколько в итоге платят склады, лаборатории, фермы и культура',
  hint: '1 — весь паспортный расход; 0.5 — половина; 0 — не платят ничего (действует сразу)',
  default: 0.5,
  min: 0,
  max: 1,
  step: 0.05,
});

export const SUPPORT_GROWTH_PER_HOUR = balanceNumber({
  key: 'energy.support_growth_per_hour',
  group: GROUP,
  section: SECTION,
  label: 'Прирост доли за час игры',
  hint: '0.1 — при пределе 0.5 старая база подключается за 5 часов; 0 — доля не растёт',
  default: 0.1,
  min: 0,
  max: 10,
  step: 0.05,
});

export const SUPPORT_START_SHARE = balanceNumber({
  key: 'energy.support_start_share',
  group: GROUP,
  section: SECTION,
  label: 'Доля в начале новой партии',
  hint: 'Перезапуск долю не сбрасывает; на старые сейвы не влияет — они начинают с нуля',
  default: 0,
  min: 0,
  max: 1,
  step: 0.05,
});

/**
 * main — обычное здание; support — поддержка; shed — поддержка, которую при нехватке отключают
 * первой (культура и фермы); combat — платит только в бою.
 */
export type SupportRole = 'main' | 'support' | 'shed' | 'combat';

const COMBAT_WITHOUT_STATS: ReadonlySet<string> = new Set<string>([...PLATFORM_RADAR_IDS, ...PLATFORM_ARMOR_IDS]);

type RolePassport = Pick<Building, 'id' | 'production' | 'combat' | 'defense'>;

export function supportRole(b: RolePassport): SupportRole {
  for (const res in b.production) {
    if (b.production[res as ResourceType]?.gt(0)) return 'main';
  }
  if (b.combat || b.defense || COMBAT_WITHOUT_STATS.has(b.id)) return 'combat';
  return b.id in CREDITS_PER_SECOND || isCultureBuilding(b.id) ? 'shed' : 'support';
}

/**
 * Уровень, за который здание поддержки платит.
 *
 * Платят за то, что уровень даёт: складу — вместимость, лаборатории, политцентру и ферме — выпуск
 * (с п. 54 аудита 12.2026 он растёт с уровнем). Культуре, охлаждению и подстанции уровень не даёт
 * ничего, и плата за него наказывала бы за уже купленное.
 */
export function supportLevel(b: Pick<Building, 'id' | 'productionMultipliers'>, level: number): number {
  if (isCurrencyBuilding(b.id)) return level;
  for (const _res in b.productionMultipliers) return level;
  return 1;
}

/** Действующая доля. Рычаг владельца сильнее записанного в сейве. */
export const supportShareNow = (stored: number): number => Math.max(0, Math.min(stored, SUPPORT_MAX_SHARE.get()));

/**
 * Доля после шага. Опущенный предел срезает и записанное: когда владелец вернёт его, база снова
 * подключится плавно, а не сразу на прежнюю долю.
 */
export function advanceSupportShare(stored: number, dt: number): number {
  const grown = dt > 0 ? stored + (SUPPORT_GROWTH_PER_HOUR.get() * dt) / 3600 : stored;
  return supportShareNow(grown);
}

/**
 * Доля новой партии. Главы 1–4 бот проходит за одно время и с нулём, и с полной платой (103 и 107
 * минут, разброс прогонов больше), но он ставит станции заранее, по паспорту. Живой игрок строит
 * по шапке, и база из лабораторий при полной плате падает до трети выпуска — поэтому ноль.
 */
export const newRunSupportShare = (): number => supportShareNow(SUPPORT_START_SHARE.get());

/**
 * Доля после престижа и вознесения — прежняя. Сброс к нулю выключил бы плату навсегда тому, кто
 * перезапускается чаще, чем доля дорастает до предела; скачок к пределу ударил бы по пустой базе.
 */
export const nextRunSupportShare = (current: number): number => Math.max(supportShareNow(current), newRunSupportShare());

export interface SupportWorkInput {
  buildings: readonly Building[];
  tilesByBuildingId: Map<string, string[]>;
  /** Клетка остановлена, строится или вне энергосети. */
  tileDisabled: Record<string, boolean>;
  /** То же без проверки сети: разница двух наборов — клетки, до которых сеть не дотянулась. */
  tileStopped: Record<string, boolean>;
  /** Уровни клеток: вес лаборатории, фермы и политцентра в доле работы. */
  tileLevels?: Readonly<Record<string, number>>;
  share: number;
  /** Доля обычных зданий: ею здания поддержки резались и раньше. */
  efficiency: number;
  shedEfficiency: number;
  workOf: (key: string, buildingId: string) => number;
}

/**
 * Какую часть отдают здания поддержки, у которых есть что отдавать: очки, влияние, кредиты,
 * культура. `work` — для валют (раньше их резала общая доля), `cultureWork` — для очков культуры
 * и особых эффектов (их не резало ничего). Счастье остаётся полным: парк радует и без света.
 *
 * Доля валютных зданий считается по УРОВНЯМ неостановленных клеток — по тому же набору, что
 * складывает currencyRates (п. 54): иначе лаборатория 10-го уровня вне сети убавляла бы очки
 * как лаборатория первого, а выключенная — снижала бы выпуск работающих.
 */
export function computeSupportWork(input: SupportWorkInput): {
  work: Record<string, number>;
  cultureWork: Record<string, number>;
  /** Сколько таких зданий стоит вне энергосети: с ростом доли они остановятся. */
  offGrid: number;
} {
  const { share, efficiency, shedEfficiency } = input;
  const work: Record<string, number> = {};
  const cultureWork: Record<string, number> = {};
  let offGrid = 0;

  for (const b of input.buildings) {
    const culture = isCultureBuilding(b.id);
    if (!culture && !isCurrencyBuilding(b.id)) continue;
    const keys = input.tilesByBuildingId.get(b.id);
    if (!keys || keys.length === 0) continue;

    let supplied = 0;
    let total = 0;
    let running = 0;
    const power = supportRole(b) === 'shed' ? shedEfficiency : efficiency;
    for (const key of keys) {
      const weight = culture ? 1 : input.tileLevels?.[key] || 1;
      // Остановленная лаборатория в сумму ставок не входит; культуру считают по числу зданий.
      if (culture || !input.tileStopped[key]) total += weight;
      if (!input.tileStopped[key]) running += weight;
      if (!input.tileDisabled[key]) supplied += weight * power * input.workOf(key, b.id);
      else if (!input.tileStopped[key]) offGrid++;
    }
    if (total > 0) {
      supplied /= total;
      running /= total;
    }
    // Не подключённая к сети часть тоже даётся только работающим: стройка не печатает культуру (bigplan 71).
    work[b.id] = (1 - share) * efficiency * running + share * supplied;
    if (culture) cultureWork[b.id] = (1 - share) * running + share * supplied;
  }
  return { work, cultureWork, offGrid };
}

/** Счётчики зданий, умноженные на долю работы: дальше их берут обычные формулы культуры. */
export function scaleCounts(
  counts: Readonly<Record<string, number>>,
  work: Readonly<Record<string, number>>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id in counts) out[id] = counts[id] * (work[id] ?? 1);
  return out;
}

/**
 * Сырьё зданий поддержки: топливо охлаждения и уран квантовой лаборатории. Берётся со склада базы
 * ПОСЛЕ всех цехов и станций: лаборатория не должна отбирать уран у атомной станции.
 *
 * `take` снимает со склада сколько есть и возвращает закрытую часть нужды, `note` запоминает её.
 */
export function supplySupport(input: {
  buildings: readonly Building[];
  tilesByBuildingId: Map<string, string[]>;
  tileDisabled: Record<string, boolean>;
  /** Уровни клеток: сырьё, как и энергию, платят за тот уровень, который что-то даёт. */
  tileLevels?: Readonly<Record<string, number>>;
  share: number;
  dtFacilities: number;
  take: (resource: ResourceType, need: Decimal) => number;
  note: (key: string, buildingId: string, ratio: number) => void;
}): void {
  if (!(input.share > 0) || !(input.dtFacilities > 0)) return;
  for (const b of input.buildings) {
    if (b.count <= 0 || !b.consumption) continue;
    const keys = input.tilesByBuildingId.get(b.id);
    if (!keys) continue;
    const role = supportRole(b);
    if (role !== 'support' && role !== 'shed') continue;
    for (const key of keys) {
      if (input.tileDisabled[key]) continue;
      let ratio = 1;
      const level = supportLevel(b, input.tileLevels?.[key] || 1);
      for (const res in b.consumption) {
        if (res === 'energy') continue;
        const need = D(b.consumption[res as ResourceType] ?? 0).mul(input.dtFacilities * input.share * level);
        if (need.gt(0)) ratio = Math.min(ratio, input.take(res as ResourceType, need));
      }
      input.note(key, b.id, ratio);
    }
  }
}

// ============================================================================
// ПРЕДУПРЕЖДЕНИЕ
// ============================================================================

/**
 * Сколько энергии не хватит, когда доля дорастёт до предела, /с. Ноль — хватит.
 * `net` — баланс сейчас, с уже подключённой частью.
 */
export function supportShortage(net: Decimal, supportFull: number, share: number): number {
  const grows = supportFull * Math.max(0, SUPPORT_MAX_SHARE.get() - share);
  return Math.max(0, grows - net.toNumber());
}

export interface StationHint {
  id: string;
  name: string;
  count: number;
}

/** Запас и прирост на складе базы — по ним видно, есть ли чем топить. */
export type FuelStock = Partial<Record<ResourceType, { amount: Decimal; production: Decimal }>>;

/** На сколько секунд должно хватить запаса, чтобы звать строить станцию на этом топливе. */
const FUEL_RESERVE_SECONDS = 30 * 60;

/** Хватит ли топлива на `count` новых станций: прироста — навсегда или запаса — на полчаса. */
function hasFuel(b: Building, count: number, fuel: FuelStock): boolean {
  return Object.entries(b.consumption ?? {}).every(([res, perSec]) => {
    if (res === 'energy' || !perSec) return true;
    const stock = fuel[res as ResourceType];
    if (!stock) return false;
    const need = D(perSec).mul(count);
    return stock.production.gte(need) || stock.amount.gte(need.mul(FUEL_RESERVE_SECONDS));
  });
}

/**
 * Сколько станций закроет нехватку. Берётся самая мощная из доступных игроку: не требующая
 * топлива; та, на чьё топливо есть запас или прирост; или такая, какая на базе уже есть и топится.
 *
 * Без склада (`fuel`) топливная станция годится, только если уже стоит. Раньше так было всегда, и при
 * полном складе газа панель звала ставить 29 солнечных панелей (bigplan 71).
 */
export function stationsFor(
  shortage: number,
  buildings: readonly Building[],
  technologies: Record<TechnologyId, boolean>,
  outputBoost: number,
  typeMultipliers: Readonly<Record<string, number>> = {},
  fuel?: FuelStock,
): StationHint | null {
  if (!(shortage > 0)) return null;
  let best: { id: string; name: string; output: number } | null = null;
  for (const b of buildings) {
    const rate = b.production?.energy?.toNumber() ?? 0;
    // Без радиуса сети это не станция, а орбитальная колония: советовать её рано.
    if (!(rate > 0) || !b.powerGridRadius || !isBuildingUnlocked(b.id, technologies)) continue;
    const output = rate * outputBoost * (typeMultipliers[b.id] ?? 1);
    const inputs = Object.keys(b.consumption ?? {}).filter((res) => res !== 'energy') as ResourceType[];
    if (inputs.length > 0) {
      const running = b.count > 0 && (!fuel || inputs.every((res) => fuel[res]?.amount.gt(0)));
      if (!running && !(fuel && output > 0 && hasFuel(b, Math.ceil(shortage / output), fuel))) continue;
    }
    if (!best || output > best.output) best = { id: b.id, name: b.name, output };
  }
  return best && best.output > 0 ? { id: best.id, name: best.name, count: Math.ceil(shortage / best.output - 1e-9) } : null;
}

/** «120/с — это 7 × «Газовая электростанция v1»». Одинаково в уведомлении и в панели энергии. */
export function shortageText(shortage: number, stations: StationHint | null): string {
  const amount = `${formatNumber(D(shortage))}/с`;
  return stations ? `${amount} — это ${stations.count} × «${stations.name}»` : amount;
}

/** Когда о подключении говорили в последний раз. Живёт рядом со стором, в сейв не пишется. */
export interface SupportNoticeMemo {
  /** Сколько секунд прошло со входа в игру. */
  played: number;
  /** Последняя названная ступень доли; −1 — ещё не говорили. */
  step: number;
}

export const createSupportNoticeMemo = (): SupportNoticeMemo => ({ played: 0, step: -1 });

/**
 * Первые секунды после входа баланс ещё не знает, какие цеха стоят без сырья, и считает их
 * работающими: сказанное сразу число было бы завышено.
 */
const NOTICE_DELAY_SECONDS = 15;
/** Ступени по 10 %: при обычном приросте это одно напоминание в час игры. */
const NOTICE_STEPS = 10;
const NOTICE_DONE = Number.POSITIVE_INFINITY;

export interface SupportNoticeInput {
  dt: number;
  net: Decimal;
  supportFull: number;
  share: number;
  /** Лаборатории, фермы и культура вне энергосети (computeSupportWork). */
  offGrid: number;
  buildings: readonly Building[];
  technologies: Record<TechnologyId, boolean>;
  outputBoost: number;
  typeMultipliers?: Readonly<Record<string, number>>;
  fuel?: FuelStock;
}

/**
 * Предупреждение о подключении старой базы: после входа и на каждой новой ступени доли, и только
 * если энергии в итоге не хватит или часть зданий стоит вне сети. Остальным говорить не о чем.
 * МУТИРУЕТ `memo`.
 */
export function supportNotice(
  memo: SupportNoticeMemo,
  input: SupportNoticeInput,
): { type: 'warning'; title: string; message: string; section: 'power' } | null {
  if (memo.step === NOTICE_DONE) return null;
  memo.played += input.dt;
  if (memo.played < NOTICE_DELAY_SECONDS) return null;

  const max = SUPPORT_MAX_SHARE.get();
  const growing = input.share < max - 1e-9;
  // Вошли, когда всё уже подключено, — предупреждать не о чем: нехватку видно в шапке.
  if (!growing && memo.step < 0) {
    memo.step = NOTICE_DONE;
    return null;
  }
  const step = growing ? Math.floor(input.share * NOTICE_STEPS + 1e-9) : NOTICE_DONE;
  if (step <= memo.step) return null;
  memo.step = step;

  const shortage = supportShortage(input.net, input.supportFull, input.share);
  // Меньше сотой доли энергии в секунду — погрешность, а не нехватка.
  const lack = shortage < 0.01 ? null : shortageText(
    shortage,
    stationsFor(shortage, input.buildings, input.technologies, input.outputBoost, input.typeMultipliers, input.fuel),
  );
  if (!lack && input.offGrid === 0) return null;

  const perHour = Math.round(SUPPORT_GROWTH_PER_HOUR.get() * 100);
  const parts = [
    growing
      ? `Склады, лаборатории, фермы и культура подключаются к энергосети: сейчас платят ${Math.round(input.share * 100)} % своего расхода` +
        `${perHour > 0 ? `, каждый час игры +${perHour} %, предел ${supportLimitText()}` : ''}.`
      : `Склады, лаборатории, фермы и культура подключены к энергосети: платят ${supportLimitText()} своего расхода.`,
  ];
  if (lack) parts.push(growing ? `В конце не хватит ${lack}. Постройте станции заранее.` : `Не хватает ${lack}.`);
  if (input.offGrid > 0) parts.push(offGridText(input.offGrid));
  return {
    type: 'warning',
    title: !lack ? 'Здания вне энергосети' : growing ? 'Энергии скоро не хватит' : 'Энергии не хватает',
    message: parts.join(' '),
    section: 'power',
  };
}

/** Предел доли словами: «50 %». */
export const supportLimitText = (): string => `${Math.round(SUPPORT_MAX_SHARE.get() * 100)} %`;

/** Вне сети здание теряет ровно подключённую часть: при пределе ниже единицы оно не встаёт совсем. */
export const offGridText = (count: number): string => {
  const loss = SUPPORT_MAX_SHARE.get() >= 1 ? 'остановятся' : `потеряют до ${supportLimitText()} выпуска`;
  return `Лаборатории, фермы и культура вне зоны энергосети: ${count}. Без сети они ${loss} — поставьте рядом станцию или подстанцию.`;
};
