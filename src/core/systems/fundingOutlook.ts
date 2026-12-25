/**
 * КОГДА ЗАКРОЕТСЯ ВЗНОС (bigplan 73).
 *
 * Форма показывала «осталось 580M, есть 3M» — и ни слова о том, прибывает ли это вообще. Седьмая глава стоила
 * игрокам часов ожидания того, что база не производит. Здесь у каждой позиции — приход, срок, а если прихода
 * нет — чем её делают и куда за этим идти.
 */
import type Decimal from 'break_eternity.js';
import type { GameState, ResourceType } from '../gameTypes';
import { blueprintForBuilding, blueprintForTechnology } from '../constants/blueprints';
import { getTechnologyForBuilding } from '../constants/technologies';
import { costLabel } from '../i18n/costLabel';
import { roughTime } from '../i18n/roughTime';
import { D } from '../math/format';
import { rankProducers } from '../plans/planChain';
import { buildingGateOf, buildingKey } from './buildingAccess';
import { getBuf } from './baseStock';
import { canPlaceOnGrid } from './defensePlacement';
import type { FundingLine } from './funding';
import type { GoalTarget } from './goalLinks';
import { influenceIncome } from './influenceIncome';
import { liveProductionGraph } from './liveProduction';
import { freeDepositTypes, isOracleCandidate } from './oracleAdvice';
import { baseOutputMeter } from './outputMeter';
import { supplyAdvice, type SupplyPlace } from './supplyAdvice';

/** Откуда взять то, что не прибывает: «делает «Завод Спутников v1»», название — ссылкой. */
export interface FundingSource {
  text: string;
  link: { label: string; target: GoalTarget } | null;
}

export interface FundingOutlook<K extends string = string> extends FundingLine<K> {
  /** Сколько есть у игрока. */
  stock: Decimal;
  /** Склад под этот ресурс полон: пока не внести, копиться не будет. */
  full: boolean;
  /** Его делают, но выпуск стоит из-за полного склада, а срок назвать нельзя: внесёшь — пойдёт дальше. */
  waits: boolean;
  /**
   * Приход в секунду; бывает и отрицательным — всё уходит на заводы. У кредитов и QP — ноль: первые идут с
   * продаж, вторые с перезапуском, и срок, посчитанный по одним зданиям, врал бы в сотни раз.
   */
  perSecond: Decimal;
  /** Через сколько секунд хватит на остаток: 0 — уже хватает, `null` — не прибывает. */
  seconds: number | null;
  /** Чем это берут; только у того, что не прибывает. */
  source: FundingSource | null;
}

const RESEARCH_CENTER = 'research_center_mk1';
const POLITICAL_CENTER = 'political_center_mk1';

const placeTarget = (place: SupplyPlace | null): FundingSource['link'] => {
  switch (place?.kind) {
    case 'build':
      return { label: 'Строительство', target: { to: 'catalog', category: place.category } };
    case 'research':
      return { label: 'Исследования', target: { to: 'research', tab: 'tree' } };
    case 'prestige':
      return { label: 'Чертежи', target: { to: 'prestige', tab: 'blueprints' } };
    case 'spot':
      return { label: 'Рынок', target: { to: 'market', tab: 'spot' } };
    case 'exchange':
      return { label: 'Глобальная биржа', target: { to: 'market', tab: 'global' } };
    case 'trader':
      return { label: 'Торговец', target: { to: 'section', section: 'trader' } };
    case 'platforms':
      return { label: 'Платформы', target: { to: 'section', section: 'platforms' } };
    default:
      return null;
  }
};

/** Кто делает ресурс: стоящее здание, открытое, закрытое технологией или чертежом — в этом порядке. */
function resourceSource(resource: ResourceType, state: GameState): FundingSource {
  const makers = rankProducers(resource, state.buildings, state.research.technologies).filter((b) => canPlaceOnGrid(b.id, 'base'));
  const standing = makers.find((b) => b.count > 0);
  if (standing) {
    return { text: 'не прибывает, хотя стоит', link: { label: `«${standing.name}»`, target: { to: 'placed', buildingId: standing.id } } };
  }
  const gate = { ...buildingGateOf(state), freeDeposits: freeDepositTypes(state.grid) };
  const ready = makers.find((b) => isOracleCandidate(b, gate));
  if (ready) return { text: 'не производится · делает', link: { label: `«${ready.name}»`, target: { to: 'building', buildingId: ready.id } } };

  const locked = makers
    .flatMap((b) => {
      const key = buildingKey(b, gate);
      return key ? [{ building: b, key }] : [];
    })
    .sort((a, b) => a.key.rank - b.key.rank)[0];
  if (!locked) {
    const { text, place } = supplyAdvice(resource, state);
    return { text: `не производится. ${text}`, link: placeTarget(place) };
  }
  const technology = getTechnologyForBuilding(locked.building.id);
  if (locked.key.kind === 'technology' && technology) {
    return { text: 'не производится · нужна технология', link: { label: `«${technology.name}»`, target: { to: 'technology', technologyId: technology.id } } };
  }
  const blueprint = blueprintForBuilding(locked.building.id) ?? (technology ? blueprintForTechnology(technology.id) : undefined);
  return {
    text: 'не производится · нужен чертёж',
    link: { label: `«${blueprint?.name ?? locked.key.name}»`, target: { to: 'prestige', tab: 'blueprints' } },
  };
}

function sourceOf(key: string, state: GameState): FundingSource {
  const building = (id: string): FundingSource['link'] => {
    const found = state.buildings.find((b) => b.id === id);
    return found ? { label: `«${found.name}»`, target: { to: found.count > 0 ? 'placed' : 'building', buildingId: id } } : null;
  };
  switch (key) {
    case 'credits':
      return { text: 'приходят с продаж', link: { label: 'Рынок', target: { to: 'market', tab: 'spot' } } };
    case 'influence':
      return { text: 'не прибывает · даёт', link: building(POLITICAL_CENTER) };
    case 'researchPoints':
      return { text: 'не прибывают · даёт', link: building(RESEARCH_CENTER) };
    case 'quantumPoints':
      return { text: 'приходят с перезапуском', link: { label: 'Престиж', target: { to: 'prestige', tab: 'prestige' } } };
    default:
      return resourceSource(key as ResourceType, state);
  }
}

type Flow = Pick<FundingOutlook, 'stock' | 'perSecond' | 'full' | 'waits'>;

/** Меньший приход — дрожь полного склада, а не приход: из «+0.00/с» выходило «ещё ≈ годы». */
const NOTICEABLE = 0.001;

/** Запас и приход по позиции цены. */
function flowOf(key: string, state: GameState): Omit<Flow, 'waits'> {
  switch (key) {
    case 'credits':
      return { stock: state.currency.credits, perSecond: D(0), full: false };
    case 'quantumPoints':
      return { stock: D(state.prestige.availableQuantumPoints), perSecond: D(0), full: false };
    case 'influence':
      return { stock: state.currency.influence, perSecond: D(influenceIncome(state)), full: false };
    case 'researchPoints':
      return { stock: state.currency.researchPoints, perSecond: D(baseOutputMeter.research), full: false };
  }
  const resource = state.resources[key as ResourceType];
  // Склад — по буферу базы: `resources` лишь его зеркало, и списывают взнос оттуда же.
  const stock = getBuf(state.grid.buffers, 'base', key as ResourceType);
  return {
    stock,
    perSecond: resource?.production ?? D(0),
    full: Boolean(resource?.max.gt(0)) && stock.gte(resource.max.mul(0.999)),
  };
}

/**
 * Приход полного склада (bigplan 77). Его изменение — ноль, и плавильня, которая ждёт места, читалась как
 * «не прибывает»: игрок шёл строить вторую вместо того, чтобы нажать «Внести». Поэтому считаем базу так, будто
 * эти склады уже освободили, — тем же расчётом, что у «Цепочек».
 */
function flowsAfterPayment(keys: readonly string[], state: GameState): (key: string) => Pick<Flow, 'perSecond' | 'waits'> {
  const resources = { ...state.resources };
  for (const key of keys as ResourceType[]) resources[key] = { ...resources[key], amount: resources[key].max.mul(0.5) };
  const graph = liveProductionGraph({ ...state, resources });
  return (key) => {
    const node = graph.get(key as ResourceType);
    if (!node || node.producers.length === 0) return { perSecond: D(0), waits: false };
    const net = node.balance.max(0);
    return { perSecond: net, waits: net.lt(NOTICEABLE) };
  };
}

/** Позиции взноса с приходом и сроком — в том же порядке. */
export function fundingOutlook<K extends string>(lines: readonly FundingLine<K>[], state: GameState): FundingOutlook<K>[] {
  const flows = lines.map((line) => {
    const flow = flowOf(line.key, state);
    return { line, flow, need: line.left.sub(flow.stock) };
  });
  const stuck = flows.filter(({ flow, need }) => flow.full && need.gt(0)).map(({ line }) => line.key);
  const after = stuck.length > 0 ? flowsAfterPayment(stuck, state) : null;
  return flows.map(({ line, flow, need }) => {
    const { perSecond, waits } = after && stuck.includes(line.key) ? after(line.key) : { perSecond: flow.perSecond, waits: false };
    const seconds = need.lte(0) ? 0 : perSecond.gte(NOTICEABLE) ? need.div(perSecond).toNumber() : null;
    return { ...line, ...flow, perSecond, waits, seconds, source: seconds === null && !waits ? sourceOf(line.key, state) : null };
  });
}

/** Их скорость зависит не от базы — в «не прибывает» они были бы упрёком не тому. */
const NOT_FROM_BASE = ['credits', 'quantumPoints'];

/** Чего ждать дольше всего — для шапки карточки; пусто — всё уже есть. */
export function slowestText(lines: readonly FundingOutlook[]): string {
  const open = lines.filter((line) => line.left.gt(0) && line.seconds !== 0 && !NOT_FROM_BASE.includes(line.key));
  if (open.length === 0) return '';
  const never = open.filter((line) => line.seconds === null && !line.waits);
  if (never.length > 0) {
    const names = never.slice(0, 2).map((line) => costLabel(line.key));
    return `не прибывает: ${names.join(', ')}${never.length > 2 ? ` и ещё ${never.length - 2}` : ''}`;
  }
  // Сырьё есть, нет места: срок узнают после взноса, а упрекать базу не в чем.
  const waiting = open.filter((line) => line.waits);
  if (waiting.length > 0) return `ждёт взноса: ${costLabel(waiting[0].key)}, склад полон`;
  const slowest = open.reduce((worst, line) => (line.seconds! > worst.seconds! ? line : worst));
  return `дольше всего — ${costLabel(slowest.key)}, ≈ ${roughTime(slowest.seconds!)}`;
}
