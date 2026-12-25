/**
 * ГРАФ ПРОИЗВОДСТВА С ПОЛЯ — на чём стоит вкладка «Цепочки» (пункт 5 от Rustam).
 *
 * ПОЧЕМУ ПЕРЕПИСАНО. Прежний buildProductionGraph (utils/productionChainHelpers.ts) брал
 * «потребление» как 1% от ЦЕНЫ ПОСТРОЙКИ каждого здания каталога, а «производство» — как
 * паспорт × building.count, без уровней, режимов и отключённых клеток. Отсюда «Энергия 40%,
 * дефицит 12/с» при полном накопителе и «энергия идёт в руду и сталь»: в цене майнера и
 * плавильни есть энергия. Вкладка целиком показывала выдуманные числа.
 *
 * ДВА ШАГА, потому что у данных две скорости:
 *   1. `buildFieldGraph` — обход клеток поля теми же правилами, по которым тик считает
 *      витринные ставки (`productionRatesCache` в gameStore). Зависит только от структуры поля, мемоизируется по ссылкам и
 *      пересчитывается при постройке/сносе/смене режима, а не 20 раз в секунду.
 *   2. `applyLiveData` — сверка с тем, что меняется каждый тик: энергия из энергобаланса
 *      (ровно те числа, что игрок видит в верхней строке) и склад с фактической динамикой.
 *      Дешёвый проход по готовым узлам, его можно звать с троттлингом.
 *
 * ПОЛИТИКИ, ПРЕСТИЖ, АРТЕФАКТЫ, ЛОГИСТИКА считаются внутри тика из десятка подсистем; повторять их
 * здесь значило бы завести вторую копию тика. Он отдаёт готовые множители сам (`outputMeter.ts`).
 * Простой — без сырья и из-за полного склада — вычитает `markIdle`; рядом показывается ФАКТ: как реально
 * менялся склад.
 */

import type Decimal from 'break_eternity.js';
import { D, formatPercent } from '../math/format';
import type { Building, DepositType, ResourceType } from '../gameTypes';
import { BUILDING_MODES, type BuildingMode } from '../gameTypes.buildings';
import { getEvolutionMultiplier } from '../constants/buildingEvolutions';
import { requiredDepositForBuilding } from './deposits';
import { effectiveDisabledTiles, type TileJobs } from './construction';
import type { EnergyRow } from './energyBalance';
import { resourceLabel } from '../i18n/label';
import { scanGrid } from './gridScan';
import { outputGain, type OutputMeter } from './outputMeter';
import { activityPlan, solveActivity, stockLimits } from './productionActivity';
import { isStorageFull } from './storageAlarm';
import type { SupplyPlace } from './supplyAdvice';

// ============================================================================
// ТИПЫ
// ============================================================================

/**
 * Строка «кто производит / кто потребляет».
 *
 * Для здания — все его клетки на поле одной строкой («Авто-Майнер v1 ×4»): игроку нужно
 * «сколько каких зданий», а не список координат.
 */
export interface FlowSource {
  /**
   * id здания из каталога или служебный ключ строки (`FLOW_KEY_*`). Нужен, чтобы связать
   * узлы между собой (что потребляет производитель), в интерфейс не выводится.
   */
  key: string;
  /** Подпись для игрока: название здания из каталога или готовая русская строка. */
  label: string;
  /** Сколько клеток поля дают эту строку; 0 — у служебной строки (аренда, бонусы). */
  tiles: number;
  /** Ставка в секунду, всегда ≥ 0. */
  rate: Decimal;
}

/** Склад базы по ресурсу: что лежит и как он реально менялся. */
export interface StockInfo {
  amount: Decimal;
  max: Decimal;
  /**
   * Фактическое изменение склада базы за секунду по последнему тику
   * (`resources[r].production`: тик пишет туда дельту базового буфера / dt).
   */
  actual: Decimal;
}

export interface GraphNode {
  resource: ResourceType;
  /** Расчётное производство в секунду. */
  production: Decimal;
  /** Расчётное потребление в секунду. */
  consumption: Decimal;
  /** production − consumption. */
  balance: Decimal;
  producers: FlowSource[];
  consumers: FlowSource[];
  /**
   * Покрытие потребности 0..1: min(1, производство / потребление). Никто не потребляет —
   * доля мощности, на которую работают производители: 1, если простоя нет, 0, если все стоят.
   */
  efficiency: number;
  /** null, пока не сверено со складом (шаг 1) или если ресурса нет в сторе. */
  stock: StockInfo | null;
  /**
   * Здания этого ресурса, стоящие вне энергосети: в тике они не производят и не потребляют
   * вовсе. В ставки не входят, но показываются отдельно — «поставил шахту за зоной
   * генератора» самая частая причина, по которой расчёт есть, а склад пуст.
   */
  unpowered: IdleSource[];
  /**
   * Сколько выпускали бы те же здания без простоя. `production` — уже за вычетом простоя: «Цепочки»
   * обещали +0.54/с заводу, который стоял без хрома (bigplan 73).
   */
  capacity: Decimal;
  /** Производители, которых держит полный склад: свой или другого их продукта (bigplan 71). */
  held?: IdleShare[];
  /** Производители, которым не хватает сырья, и сколько выпуска они из-за этого не дают. */
  starved?: IdleShare[];
  starvedLoss?: Decimal;
  /** Ресурс тратят, но на базе не делают: чем это закрыть прямо сейчас (supplyAdvice.ts). */
  supply?: string;
  /** То же в пять слов: «на этой планете жил нет». */
  supplyShort?: string;
  /** Куда идти за названным в `supply`. */
  supplyPlace?: SupplyPlace;
  /** Излишек можно продать прямо сейчас: ресурс торгуется, и «Рынок» уже открыт (liveProduction.ts). */
  sellable?: boolean;
}

/** Здание без ставки: сколько его клеток стоит и почему — решает поле узла. */
export type IdleSource = Omit<FlowSource, 'rate'>;

/** Здание, которое работает не всё время, и ресурс `by`, из-за которого. */
export interface IdleShare extends IdleSource {
  by: ResourceType;
  /** Какую часть мощности оно выдаёт, 0..1. */
  share: number;
}

export type ProductionGraph = Map<ResourceType, GraphNode>;

/** Настройки клетки, которые влияют на ставки. Полный TileBuildingSettings сюда подходит. */
export interface TileRateSettings {
  mode?: BuildingMode;
  /**
   * @deprecated в сторе (bigplan 42, флаг остановки — `tileDisabled`), но витрина тика
   * (`productionRatesCache`) до сих пор его уважает, и граф считает так же.
   */
  enabled?: boolean;
}

export interface FieldInput {
  /** grid.tiles: ключ "x,y" → id здания. */
  tiles: Record<string, string>;
  /** Каталог state.buildings: паспорт здания и proximityMultiplier после тика. */
  buildings: readonly Building[];
  tileLevels?: Record<string, number>;
  tileEvolutionLevels?: Record<string, number>;
  tileSettings?: Record<string, TileRateSettings>;
  tileDisabled?: Record<string, boolean>;
  /** Стройка и улучшение: клетка занята, но не работает (effectiveDisabledTiles). */
  tileJobs?: TileJobs;
  /** grid.deposits: добытчик работает, только стоя на своей жиле. */
  deposits?: Record<string, DepositType>;
  /**
   * Клетки с выработанной жилой. Отдельным набором, а не grid.depositReserves: запасы
   * меняются на каждом тике добычи, и мемоизация по их ссылке пересчитывала бы граф
   * 20 раз в секунду. Набор же меняется, только когда жила кончилась.
   */
  exhaustedTiles?: ReadonlySet<string>;
  /**
   * Размер поля (grid.width/height) — для зоны энергосети. Без него покрытие не
   * проверяется и все клетки считаются запитанными (так удобнее в тестах ставок).
   */
  width?: number;
  height?: number;
  /** Множители последнего шага игры. Нет — ставки паспортные. */
  meter?: OutputMeter;
}

export interface LiveResource {
  amount: Decimal;
  max: Decimal;
  production: Decimal;
}

export interface LiveInput {
  /** state.resources — склад и фактическая динамика. */
  resources: Partial<Record<ResourceType, LiveResource>>;
  /** state.energyProduction — выработка, как в верхней строке. */
  energyProduction: Decimal;
  /** state.energyConsumption — расход работающих зданий и обороны. */
  energyConsumption: Decimal;
  /** state.energyDemonRent — аренда подпрограмм «Ядра ИКАРа» за секунду. */
  energyDemonRent: Decimal;
  /** state.energyOther — сдельные траты подпрограмм и закупок (минус — выручка экспорта). */
  energyOther: Decimal;
  /** Вклад зданий: energyByBuilding(grid.tiles, energyFlow.tiles, buildings). */
  energyRows: readonly EnergyRow[];
  /** Доля мощности, которую зданию даёт энергосеть (liveProduction.buildingPower). Нет — вся. */
  power?: (key: string) => number;
}

/** Служебные строки узла энергии: не здания, поэтому ключ не совпадает ни с одним id. */
export const FLOW_KEY_DEMON_RENT = '@demon_rent';
export const FLOW_KEY_ENERGY_BONUS = '@energy_bonus';
export const FLOW_KEY_ENERGY_OTHER = '@energy_other';
export const FLOW_KEY_ENERGY_COMBAT = '@energy_combat';

const ZERO = D(0);

// ============================================================================
// ШАГ 1: ПОЛЕ
// ============================================================================

/** Накопитель строк одного узла: здание → (клеток, суммарная ставка). */
type SideAcc = Map<string, { label: string; tiles: number; rate: Decimal }>;

interface NodeAcc {
  producers: SideAcc;
  consumers: SideAcc;
  /** Клетки вне энергосети по зданиям. Множество ключей: здание может и делать, и есть ресурс. */
  unpowered: Map<string, { label: string; keys: Set<string> }>;
}

function nodeAcc(acc: Map<ResourceType, NodeAcc>, resource: ResourceType): NodeAcc {
  let node = acc.get(resource);
  if (!node) {
    node = { producers: new Map(), consumers: new Map(), unpowered: new Map() };
    acc.set(resource, node);
  }
  return node;
}

function addUnpowered(acc: Map<ResourceType, NodeAcc>, resource: ResourceType, building: Building, key: string): void {
  const side = nodeAcc(acc, resource).unpowered;
  const row = side.get(building.id);
  if (row) row.keys.add(key);
  else side.set(building.id, { label: building.name, keys: new Set([key]) });
}

function addFlow(
  acc: Map<ResourceType, NodeAcc>,
  resource: ResourceType,
  side: 'producers' | 'consumers',
  building: Building,
  rate: Decimal,
): void {
  const node = nodeAcc(acc, resource);
  const row = node[side].get(building.id);
  if (row) {
    row.tiles += 1;
    row.rate = row.rate.add(rate);
  } else {
    node[side].set(building.id, { label: building.name, tiles: 1, rate });
  }
}

function toSources(side: SideAcc): FlowSource[] {
  const out: FlowSource[] = [];
  for (const [key, row] of side) out.push({ key, label: row.label, tiles: row.tiles, rate: row.rate });
  // Крупные первыми: в строке «Куда идёт» важнее всего главный потребитель.
  return out.sort((a, b) => b.rate.cmp(a.rate) || a.label.localeCompare(b.label, 'ru'));
}

function sumRates(rows: readonly FlowSource[]): Decimal {
  let total = ZERO;
  for (const row of rows) total = total.add(row.rate);
  return total;
}

function coverage(production: Decimal, consumption: Decimal): number {
  if (consumption.gt(0)) {
    const ratio = Number(production.div(consumption).toString());
    return Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  }
  return production.gt(0) ? 1 : 0;
}

function finishNode(
  resource: ResourceType,
  producers: FlowSource[],
  consumers: FlowSource[],
  stock: StockInfo | null,
  unpowered: IdleSource[],
  totals?: { production: Decimal; consumption: Decimal },
): GraphNode {
  const production = totals?.production ?? sumRates(producers);
  const consumption = totals?.consumption ?? sumRates(consumers);
  return {
    resource,
    production,
    consumption,
    balance: production.sub(consumption),
    capacity: production,
    producers,
    consumers,
    efficiency: coverage(production, consumption),
    stock,
    unpowered,
  };
}

/** Разбор ключа клетки "x,y". Локальный, как в gridScan: модуль не зависит от стора. */
function parseKey(key: string): { x: number; y: number } | null {
  const comma = key.indexOf(',');
  if (comma === -1) return null;
  const x = Number(key.slice(0, comma));
  const y = Number(key.slice(comma + 1));
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

/**
 * Расчётные ставки по клеткам поля.
 *
 * Правила — дословно из тика, со ссылками на оригинал:
 *   - клетка не работает, если она в `tileDisabled`, строится/улучшается (tileJobs) или у
 *     неё `tileSettings.enabled === false` (последнее — как в productionRatesCache);
 *   - выпуск = паспорт × уровень клетки × эволюция × режим × близость (productionRatesCache) и
 *     множители из последнего шага игры, если переданы (outputMeter);
 *   - расход = паспорт × уровень × режим (там же) и множители расхода оттуда же;
 *   - добытчик на выработанной жиле — руина: тик дописывает его в остановленные клетки
 *     (withRuinedTiles в gameStore);
 *   - добытчик не на своей жиле ничего не добывает (в тике ratio = 0);
 *   - здание вне энергосети (кроме самих источников) в тике пропускается целиком: в
 *     материальные ставки не входит и попадает в `unpowered`;
 *   - ЭНЕРГИИ здесь нет: её вклад по зданиям приносит applyLiveData из энергобаланса тика.
 */
export function buildFieldGraph(input: FieldInput): ProductionGraph {
  const catalog = new Map<string, Building>();
  for (const b of input.buildings) catalog.set(b.id, b);

  const stopped = withExhausted(effectiveDisabledTiles(input.tileDisabled, input.tileJobs), input);
  // Тот же скан, что в тике: остановленные источники зону не раздают.
  const power =
    input.width && input.height
      ? scanGrid({ tiles: input.tiles, buildingsById: catalog, tileDisabled: stopped, width: input.width, height: input.height })
      : null;
  const acc = new Map<ResourceType, NodeAcc>();
  const speed = input.meter?.speed ?? 1;
  const intake = speed * (input.meter?.consumption ?? 1);

  for (const key in input.tiles) {
    const building = catalog.get(input.tiles[key]);
    if (!building) continue;
    if (stopped[key] || input.meter?.stopped.has(building.id)) continue;
    const settings = input.tileSettings?.[key];
    if (settings && settings.enabled === false) continue;

    const level = input.tileLevels?.[key] || 1;
    const evolutionLevel = input.tileEvolutionLevels?.[key] || 0;
    const evolutionMult = evolutionLevel > 0 ? getEvolutionMultiplier(building.id, evolutionLevel) : 1;
    const mode = BUILDING_MODES[settings?.mode ?? 'normal'];
    const prodModeMult = mode?.productionMultiplier ?? 1;
    const consModeMult = mode?.consumptionMultiplier ?? 1;
    const proximity = building.proximityMultiplier ?? 1;

    const requiredDeposit = requiredDepositForBuilding(building.id);
    const offDeposit = requiredDeposit !== null && input.deposits?.[key] !== requiredDeposit;
    const isPowerSource = !!building.powerGridRadius && building.powerGridRadius > 0;
    const pos = power && !isPowerSource ? parseKey(key) : null;
    const powered = !power || isPowerSource || (pos !== null && power.isPowered(pos.x, pos.y));

    // --- остальные ресурсы: формула productionRatesCache ---
    if (!powered) {
      for (const res in building.production) if (res !== 'energy') addUnpowered(acc, res as ResourceType, building, key);
      for (const res in building.consumption ?? {}) if (res !== 'energy') addUnpowered(acc, res as ResourceType, building, key);
      continue;
    }
    if (offDeposit) continue;

    for (const res in building.production) {
      const r = res as ResourceType;
      if (r === 'energy') continue;
      const base = building.production[r];
      if (!base) continue;
      let rate = D(base).mul(level).mul(evolutionMult).mul(prodModeMult);
      if (proximity !== 1) rate = rate.mul(proximity);
      if (input.meter) rate = rate.mul(speed * outputGain(input.meter, key, r));
      if (rate.gt(0)) addFlow(acc, r, 'producers', building, rate);
    }
    for (const res in building.consumption ?? {}) {
      const r = res as ResourceType;
      if (r === 'energy') continue;
      const base = building.consumption?.[r];
      if (!base) continue;
      const rate = D(base).mul(level).mul(consModeMult).mul(intake);
      if (rate.gt(0)) addFlow(acc, r, 'consumers', building, rate);
    }
  }

  const graph: ProductionGraph = new Map();
  for (const [resource, node] of acc) {
    const unpowered: IdleSource[] = [...node.unpowered]
      .map(([k, row]) => ({ key: k, label: row.label, tiles: row.keys.size }))
      .sort((a, b) => b.tiles - a.tiles || a.label.localeCompare(b.label, 'ru'));
    graph.set(resource, finishNode(resource, toSources(node.producers), toSources(node.consumers), null, unpowered));
  }
  return graph;
}

/**
 * Руины — в остановленные клетки, как withRuinedTiles в тике: разрушенная шахта не
 * работает. Руин нет — возвращается исходный объект.
 */
function withExhausted(stopped: Record<string, boolean>, input: FieldInput): Record<string, boolean> {
  const exhausted = input.exhaustedTiles;
  if (!exhausted || exhausted.size === 0) return stopped;
  let next: Record<string, boolean> | null = null;
  for (const key of exhausted) {
    const id = input.tiles[key];
    if (!id || stopped[key] || !requiredDepositForBuilding(id)) continue;
    if (!next) next = { ...stopped };
    next[key] = true;
  }
  return next ?? stopped;
}

// ============================================================================
// ШАГ 2: СВЕРКА С ТИКОМ
// ============================================================================

/** Разница меньше миллионной доли — это округление Decimal, а не отдельный источник. */
function isNoise(diff: Decimal, scale: Decimal): boolean {
  return diff.abs().lte(scale.abs().mul(1e-6).max(1e-9));
}

/**
 * Узел энергии — целиком из энергобаланса тика (аудит 12.2026, п. 56).
 *
 * Раньше строки считались здесь второй формулой, без режимов, ускорений и простоя, а потом
 * растягивались до итога верхней строки: итог сходился, доли зданий — нет. Теперь вклад каждой
 * клетки приходит готовым. Чего нет на клетках — отдельными строками: мегаструктуры, оборона в
 * бою, аренда подпрограмм и их сдельные траты.
 */
function energyNode(live: LiveInput, stock: StockInfo | null): GraphNode | null {
  const producers: FlowSource[] = [];
  const consumers: FlowSource[] = [];
  for (const row of live.energyRows) {
    if (row.output > 0) producers.push({ key: row.id, label: row.name, tiles: row.tiles, rate: D(row.output) });
    if (row.demand > 0) consumers.push({ key: row.id, label: row.name, tiles: row.tiles, rate: D(row.demand) });
  }

  const extra = live.energyProduction.sub(sumRates(producers));
  if (extra.gt(0) && !isNoise(extra, live.energyProduction)) {
    producers.push({ key: FLOW_KEY_ENERGY_BONUS, label: 'Мегаструктуры', tiles: 0, rate: extra });
  }
  const combat = live.energyConsumption.sub(sumRates(consumers));
  if (combat.gt(0) && !isNoise(combat, live.energyConsumption)) {
    consumers.push({ key: FLOW_KEY_ENERGY_COMBAT, label: 'Оборона в бою', tiles: 0, rate: combat });
  }
  if (live.energyDemonRent.gt(0)) {
    consumers.push({ key: FLOW_KEY_DEMON_RENT, label: 'Подпрограммы', tiles: 0, rate: live.energyDemonRent });
  }
  // Экспорт за энергию приносит больше, чем стоят закупки, — тогда это источник, а не трата.
  if (live.energyOther.neq(0)) {
    const row = { key: FLOW_KEY_ENERGY_OTHER, label: 'Закупки и работа подпрограмм', tiles: 0, rate: live.energyOther.abs() };
    if (live.energyOther.gt(0)) consumers.push(row);
    else producers.push({ ...row, label: 'Выручка экспорта' });
  }
  if (producers.length === 0 && consumers.length === 0) return null;

  const byRate = (a: FlowSource, b: FlowSource) => b.rate.cmp(a.rate) || a.label.localeCompare(b.label, 'ru');
  return finishNode('energy', producers.sort(byRate), consumers.sort(byRate), stock, []);
}

/**
 * Сверить расчёт поля с тем, что прямо сейчас в сторе. Возвращает новый граф; входной не
 * меняется — он мемоизирован и нужен следующему вызову.
 */
export function applyLiveData(field: ProductionGraph, live: LiveInput): ProductionGraph {
  const stockOf = (resource: ResourceType): StockInfo | null => {
    const r = live.resources[resource];
    if (!r) return null;
    return { amount: r.amount, max: r.max, actual: r.production };
  };

  const graph: ProductionGraph = new Map();
  for (const [resource, node] of field) {
    graph.set(resource, { ...node, stock: stockOf(resource) });
  }

  markIdle(field, graph, live.power);

  const energy = energyNode(live, stockOf('energy'));
  if (energy) graph.set('energy', energy);
  return graph;
}

/** Простой меньше процента — дрожь ставок, а не простой. */
const IDLE_NOISE = 0.01;

/**
 * Убрать из выпуска простой и назвать его причину. Считает тот же расчёт, по которому шапка решает,
 * что держит выпуск (productionActivity.ts): раньше «Цепочки» обещали пластик, пока нефтезавод стоял
 * из-за полного бензина (bigplan 71), и сплав заводу, у которого не было хрома (bigplan 73).
 *
 * РАСХОД не урезается: по нему видно, сколько сырья нужно, чтобы завод пошёл.
 */
function markIdle(field: ProductionGraph, graph: ProductionGraph, power?: (key: string) => number): void {
  const plan = activityPlan(field);
  const limits = stockLimits(plan, (resource) => graph.get(resource)?.stock);
  if (!limits.full.some(Boolean) && !limits.empty.some(Boolean)) return;
  const activity = solveActivity(plan, { ...limits, power });
  const makerIndex = new Map(plan.makers.map((maker, i) => [maker.key, i]));

  plan.resources.forEach((resource, r) => {
    const node = graph.get(resource)!;
    // Свой склад полон, а едят меньше, чем делают: излишек уже виден на самом ресурсе.
    const overflow = isOverflowing(node);
    const held: IdleShare[] = [];
    const starved: IdleShare[] = [];
    let starvedLoss = ZERO;
    const producers = node.producers.map((source) => {
      const i = makerIndex.get(source.key)!;
      // Добытчик складывает каждый продукт сам по себе: его держит только склад этого ресурса.
      const raw = plan.makers[i].ins.length === 0;
      const share = raw ? activity.room[r] : activity.share[i];
      const blocked = raw || activity.blocked[i];
      if (share >= 1 - IDLE_NOISE || (blocked && overflow)) return source;
      const by = raw ? resource : plan.resources[activity.by[i]];
      (blocked ? held : starved).push({ key: source.key, label: source.label, tiles: source.tiles, by, share });
      const rate = source.rate.mul(share);
      if (!blocked) starvedLoss = starvedLoss.add(source.rate.sub(rate));
      return { ...source, rate };
    });
    if (held.length === 0 && starved.length === 0) return;
    const next = finishNode(resource, producers, node.consumers, node.stock, node.unpowered);
    graph.set(resource, {
      ...next,
      capacity: node.capacity,
      // Без потребителей покрывать нечего: доля говорит, на сколько работают сами заводы.
      efficiency: node.consumption.gt(0) ? next.efficiency : coverage(next.production, node.capacity),
      ...(held.length > 0 ? { held } : {}),
      ...(starved.length > 0 ? { starved, starvedLoss } : {}),
    });
  });
}

// ============================================================================
// ПОДСКАЗКИ ПО СКЛАДУ
// ============================================================================

/** Склад полон, а расчёт даёт плюс: производители ждут, пока освободится место. */
export function isOverflowing(node: GraphNode): boolean {
  const s = node.stock;
  return s !== null && isStorageFull(s) && node.balance.gt(0);
}

/**
 * Ресурса с избытком: склад полон, и его же производители из-за этого стоят. Расчёт у такого показывает минус —
 * выпуск простоя вычтен, а расход нет, — и руда при полном складе краснела «0 %» (bigplan 73).
 */
export function isStuffed(node: GraphNode): boolean {
  const s = node.stock;
  if (s === null || !isStorageFull(s)) return false;
  return node.balance.gt(0) || Boolean(node.held?.some((row) => row.by === node.resource));
}

const idleRow = (row: IdleShare, stopped: string, slowed: string): string => {
  const name = `«${row.label}»`;
  const by = `«${resourceLabel(row.by)}»`;
  return row.share < IDLE_NOISE ? `${name} простаивает: ${stopped} ${by}` : `${name} работает на ${formatPercent(row.share, 0)}: ${slowed} ${by}`;
};

/** Кто простаивает и из-за какого склада, без точки в конце; null — никого не держат. */
export function heldText(node: GraphNode): string | null {
  if (!node.held?.length) return null;
  return node.held.map((row) => idleRow(row, 'полон склад', 'полон склад')).join('; ');
}

/** Кто простаивает без сырья, без точки в конце; null — сырья всем хватает. */
export function starvedText(node: GraphNode): string | null {
  if (!node.starved?.length) return null;
  return node.starved.map((row) => idleRow(row, 'нет', 'не хватает')).join('; ');
}

/**
 * Сколько ресурса не хватает само по себе, а не потому, что его заводу не дали сырья: там не хватает
 * сырья, и ещё один такой же завод встал бы рядом с первым.
 */
export const ownDeficit = (node: GraphNode): Decimal => node.consumption.sub(node.production).sub(node.starvedLoss ?? ZERO);

/**
 * На сколько секунд хватит запаса при текущем минусе, или null, если склад не убывает.
 *
 * Берётся ФАКТ, если он отрицательный: он уже учитывает простои, рынок и всё, чего нет в
 * расчёте. Если факт не отрицательный — склад не тает, и никакого «хватит на» нет.
 */
export function stockRunwaySeconds(node: GraphNode): number | null {
  const s = node.stock;
  if (!s || s.amount.lte(0)) return null;
  if (s.actual.gte(0)) return null;
  const seconds = Number(s.amount.div(s.actual.abs()).toString());
  return Number.isFinite(seconds) ? seconds : null;
}
