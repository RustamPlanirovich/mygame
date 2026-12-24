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
 * Простоя из-за нехватки сырья в расчёте нет: рядом показывается ФАКТ — как реально менялся склад.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import type { Building, DepositType, ResourceType } from '../gameTypes';
import { BUILDING_MODES, type BuildingMode } from '../gameTypes.buildings';
import { getEvolutionMultiplier } from '../constants/buildingEvolutions';
import { requiredDepositForBuilding } from './deposits';
import { effectiveDisabledTiles, type TileJobs } from './construction';
import type { EnergyRow } from './energyBalance';
import { resourceLabel } from '../i18n/label';
import { scanGrid } from './gridScan';
import { outputGain, type OutputMeter } from './outputMeter';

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
   * 1, если ресурс вообще производится, иначе 0.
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
   * Производители, которых держит полный склад ДРУГОГО их продукта: тик останавливает здание
   * целиком, когда некуда девать хотя бы один выход. Их ставка в узле уже урезана (bigplan 71).
   */
  held?: HeldSource[];
  /** Ресурс тратят, но на базе не делают: чем это закрыть прямо сейчас (supplyAdvice.ts). */
  supply?: string;
  /** Излишек можно продать прямо сейчас: ресурс торгуется, и «Рынок» уже открыт (liveProduction.ts). */
  sellable?: boolean;
}

/** Здание без ставки: сколько его клеток стоит и почему — решает поле узла. */
export type IdleSource = Omit<FlowSource, 'rate'>;

/** Здание, вставшее из-за полного склада ресурса `by`. */
export interface HeldSource extends IdleSource {
  by: ResourceType;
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

  holdByFullOutputs(graph);

  const energy = energyNode(live, stockOf('energy'));
  if (energy) graph.set('energy', energy);
  return graph;
}

/**
 * Полный склад одного продукта держит и остальные продукты того же здания (`outputsBlocked` в тике).
 *
 * «Цепочки» обещали пластик по паспорту, пока нефтезавод стоял из-за полного бензина (bigplan 71).
 * Здание работает ровно ту долю времени, за какую полный продукт успевают потратить.
 */
function holdByFullOutputs(graph: ProductionGraph): void {
  const holders = new Map<string, { by: ResourceType; share: number }>();
  for (const node of graph.values()) {
    if (!isOverflowing(node)) continue;
    const share = Number(node.consumption.div(node.production).toString());
    for (const maker of node.producers) {
      const known = holders.get(maker.key);
      if (!known || share < known.share) holders.set(maker.key, { by: node.resource, share });
    }
  }
  if (holders.size === 0) return;

  for (const [resource, node] of graph) {
    // Свой склад тоже полон — причина простоя уже видна на самом ресурсе.
    if (isOverflowing(node)) continue;
    const held: HeldSource[] = [];
    const producers = node.producers.map((maker) => {
      const holder = holders.get(maker.key);
      if (!holder) return maker;
      held.push({ key: maker.key, label: maker.label, tiles: maker.tiles, by: holder.by });
      return { ...maker, rate: maker.rate.mul(holder.share) };
    });
    if (held.length > 0) {
      graph.set(resource, { ...finishNode(resource, producers, node.consumers, node.stock, node.unpowered), held });
    }
  }
}

// ============================================================================
// ПОДСКАЗКИ ПО СКЛАДУ
// ============================================================================

/** С этой заполненности склад считается полным: тик режет выпуск уже на потолке. */
export const STOCK_FULL_RATIO = 0.99;

/** Склад полон, а расчёт даёт плюс: производители ждут, пока освободится место. */
export function isOverflowing(node: GraphNode): boolean {
  const s = node.stock;
  if (!s || s.max.lte(0)) return false;
  return s.amount.gte(s.max.mul(STOCK_FULL_RATIO)) && node.balance.gt(0);
}

/** Кто простаивает и из-за какого склада, без точки в конце; null — никого не держат. */
export function heldText(node: GraphNode): string | null {
  if (!node.held?.length) return null;
  return node.held.map((row) => `«${row.label}» простаивает: полон склад «${resourceLabel(row.by)}»`).join('; ');
}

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
