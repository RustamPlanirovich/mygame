/**
 * С ЧЕГО НАЧАТЬ, ЧТОБЫ ЗАКРЫТЬ ЦЕЛЬ (bigplan 77).
 *
 * Карточка писала «Поставьте плавильню: не хватает — Энергия 327, Углерод 60» и вела к плавильне, которую взять нельзя.
 * Энергия при этом убывала, углерода не добывал никто: ждать было нечего, а что делать первым, игрок угадывал. Теперь
 * нехватка раскладывается на дела по порядку — энергия, место под запас, сырьё, деньги, — и ожиданием остаётся только то,
 * что правда копится само.
 *
 * Здесь — что делать и куда за этим идти; слова самой цели — scenarioGoal.ts, кнопка — goalLinks.ts.
 */
import type Decimal from 'break_eternity.js';
import type { Building, GameState, ResourceType, TechnologyId } from '../gameTypes';
import { isSectionOpen, storyPrestigeOf } from '../constants/chapters';
import { readyQuestRewards } from '../constants/quests';
import { TECHNOLOGIES, getTechnologyForBuilding } from '../constants/technologies';
import { costLabel } from '../i18n/costLabel';
import { depositLabel, resourceLabel } from '../i18n/label';
import { plural } from '../i18n/plural';
import { D, formatNumber, formatRate, formatTime } from '../math/format';
import { buildingCostMultiplierOf, nextCopyCost } from './buildingPrice';
import { formatPoints } from './confirmTexts';
import { buildCreditCost, jobRemainingMs } from './construction';
import { canPlaceOnGrid } from './defensePlacement';
import { requiredDepositForBuilding } from './deposits';
import type { GoalTarget } from './goalLinks';
import { formatRemaining } from './jobs';
import { fieldProduction } from './liveProduction';
import { missingOffer, type MissingOffer } from './missingGoods';
import { freeDepositTypes } from './oracleAdvice';
import { storageBuildingFor, storagesNeeded } from './priceWait';
import { supplyAdvice } from './supplyAdvice';

/** Одна строка порядка действий. */
export interface PlanStep {
  /** `wait` — делать нечего: копится или строится само. */
  kind: 'do' | 'wait';
  text: string;
  /** Место, где это делают; null — идти некуда. */
  target: GoalTarget | null;
  /** Недостающее продаёт рынок: готовая покупка. */
  offer?: MissingOffer;
}

export type Cost = Partial<Record<string, Decimal>>;

export const GENERATOR_ID = 'generator_mk1';
const MINER_ID = 'miner_mk1';
export const HARVESTER_ID = 'carbon_harvester_mk1';
export const SMELTER_ID = 'steel_smelter_mk1';

/** Больше стольких аварийных генераторов не просим: дефицит развитой базы закрывают станцией. */
const GENERATORS_AT_ONCE = 3;
/** Сырьё для сырья для сырья: дальше совет уже не про эту цель. */
const DEPTH_LIMIT = 3;
/** Ждать дольше — рядом стоит и покупка, а вместо ожидания энергии — её источник. */
const LONG_WAIT_SECONDS = 180;
const NEARLY_FULL = 0.9;
/** Сколько ресурсов называть в ожидании. */
const NAMED = 3;

/** Счётное — целым: «Сталь 5», а не «Сталь 5.00», как печатает formatNumber до сотни. */
export const whole = (n: Decimal): string => (n.lt(1e6) ? formatPoints(n.toNumber()) : formatNumber(n));

const buildingOf = (state: GameState, id: string): Building | undefined => state.buildings.find((b) => b.id === id);
const nameOf = (state: GameState, id: string): string => `«${buildingOf(state, id)?.name ?? ''}»`;

// ── Стройка ─────────────────────────────────────────────────────────────────

/** «Дождитесь: «Библиотека» строится, ещё 12с» — ближайшая к концу постройка этого вида; null — такой нет. */
export function buildingWait(state: GameState, buildingId: string, now = Date.now()): PlanStep | null {
  let left = Infinity;
  let at = '';
  for (const [key, job] of Object.entries(state.grid.tileJobs ?? {})) {
    if (job.kind !== 'build' || state.grid.tiles[key] !== buildingId) continue;
    const ms = jobRemainingMs(job, now);
    if (ms < left) [left, at] = [ms, key];
  }
  if (!at) return null;
  return { kind: 'wait', text: `Дождитесь: ${nameOf(state, buildingId)} строится, ещё ${formatRemaining(left)}`, target: { to: 'tile', key: at } };
}

const underConstruction = (state: GameState, buildingId: string): number =>
  Object.entries(state.grid.tileJobs ?? {}).filter(([key, job]) => job.kind === 'build' && state.grid.tiles[key] === buildingId).length;

/** Поставить здание: добытчик — на его жилу, остальное — из каталога. */
function placeStep(state: GameState, buildingId: string, count = 1, why = ''): PlanStep {
  const deposit = requiredDepositForBuilding(buildingId);
  const what = `${count > 1 ? `${count} × ` : ''}${nameOf(state, buildingId)}`;
  return {
    kind: 'do',
    text: `Поставьте ${what}${deposit ? ` на жилу «${depositLabel(deposit)}»` : ''}${why && `: ${why}`}`,
    target: deposit ? { to: 'deposit', deposit, buildingId } : { to: 'building', buildingId },
  };
}

// ── Технология ──────────────────────────────────────────────────────────────

/**
 * Технология в конце ветки: сколько технологий и очков осталось до неё, считая её саму. Одна её цена
 * обманывала бы — до «Мегаструктур» она лишь пятая часть пути (bigplan 72).
 */
export function techTask(state: GameState, id: TechnologyId, purpose = ''): string {
  const left = new Set<TechnologyId>();
  const visit = (techId: TechnologyId) => {
    if (state.research.technologies[techId] || left.has(techId)) return;
    left.add(techId);
    TECHNOLOGIES[techId].prerequisites.forEach(visit);
  };
  visit(id);
  const cost = D([...left].reduce((sum, techId) => sum + TECHNOLOGIES[techId].cost, 0));
  const points = state.currency.researchPoints;
  const before = left.size - 1;
  const path = before > 0 ? `, до неё ещё ${before} ${plural(before, 'технология', 'технологии', 'технологий')}` : '';
  const task = `Изучите «${TECHNOLOGIES[id].name}»${purpose}${path}`;
  return points.gte(cost)
    ? `${task} — очков хватает`
    : `${task}: очков исследований ${whole(points.floor())} из ${whole(cost)}`;
}

const techStep = (state: GameState, id: TechnologyId, purpose = ''): PlanStep => ({
  kind: 'do',
  text: techTask(state, id, purpose),
  target: { to: 'technology', technologyId: id },
});

/** Технология, без которой здания нет в каталоге; null — открыто. */
function techFor(state: GameState, buildingId: string): PlanStep | null {
  const id = getTechnologyForBuilding(buildingId)?.id;
  return id && !state.research.technologies[id] ? techStep(state, id) : null;
}

// ── Энергия и место под запас ───────────────────────────────────────────────

/**
 * Энергия не прибывает — ждать её нечего. Аварийный генератор ставится и при пустом накопителе, поэтому первым просим
 * его, а дефицит развитой базы — станцией. null — копится.
 */
export function energyStep(state: GameState): PlanStep | null {
  const rate = state.resources.energy.production;
  if (rate.gt(0)) return null;
  const wait = buildingWait(state, GENERATOR_ID);
  if (wait) return wait;
  const why = rate.lt(0) ? `энергия убывает, ${formatRate(rate.neg())}` : 'энергия не копится';
  const each = buildingOf(state, GENERATOR_ID)?.production?.energy?.toNumber() ?? 0;
  const count = each > 0 ? Math.floor(rate.neg().toNumber() / each) + 1 : Infinity;
  if (count <= GENERATORS_AT_ONCE) return placeStep(state, GENERATOR_ID, count, why);
  return { kind: 'do', text: `Поставьте ещё электростанцию: ${why}`, target: { to: 'catalog', category: 'energy' } };
}

/**
 * Энергия копится, но еле-еле: «подождите девять минут» при пустых клетках и полном кошельке — не совет. Генератор
 * просим, пока он прибавит не меньше нынешнего прихода; развитой базе он — капля, ей нужна станция.
 */
function slowEnergyStep(state: GameState, lack: Decimal, seconds: number): PlanStep {
  const why = `энергии нужно ещё ${whole(lack.ceil())}, ждать ${formatTime(Math.ceil(seconds))}`;
  const each = buildingOf(state, GENERATOR_ID)?.production?.energy;
  if (each?.gte(state.resources.energy.production)) return buildingWait(state, GENERATOR_ID) ?? placeStep(state, GENERATOR_ID, 1, why);
  return { kind: 'do', text: `Поставьте ещё электростанцию: ${why}`, target: { to: 'catalog', category: 'energy' } };
}

/** Цена больше самого склада: сколько конденсаторов или складов не хватает — числом, а не «поставьте конденсатор». */
export function storageStep(state: GameState, resource: ResourceType, need: Decimal): PlanStep | null {
  const cap = state.resources[resource].max;
  if (need.lte(cap)) return null;
  const storage = storageBuildingFor(resource, state.buildings);
  if (!storage) return null;
  const left = storagesNeeded(storage, resource, need.sub(cap)) - underConstruction(state, storage.id);
  if (left <= 0) return buildingWait(state, storage.id);
  const where = resource === 'energy' ? 'накопитель' : `склад под «${resourceLabel(resource)}»`;
  return placeStep(state, storage.id, left, `${where} вмещает ${whole(cap)}, а нужно ${whole(need.ceil())}`);
}

// ── Сырьё ───────────────────────────────────────────────────────────────────

/** Почему стоящее здание не работает и что с этим сделать; пусто — работает. */
export function blockersOf(state: GameState, buildingId: string, depth = 0): PlanStep[] {
  const { tiles, tileJobs, tileDisabled } = state.grid;
  const keys = Object.keys(tiles).filter((key) => tiles[key] === buildingId);
  const ready = keys.filter((key) => !tileJobs?.[key]);
  if (ready.length === 0) {
    const wait = buildingWait(state, buildingId);
    if (wait) return [wait];
    return [{ kind: 'wait', text: `Дождитесь: ${nameOf(state, buildingId)} улучшается`, target: { to: 'tile', key: keys[0] } }];
  }
  if (ready.every((key) => tileDisabled?.[key])) {
    return [{ kind: 'do', text: `Включите ${nameOf(state, buildingId)}`, target: { to: 'tile', key: ready[0] } }];
  }
  const building = buildingOf(state, buildingId);
  const outputs = Object.keys(building?.production ?? {}) as ResourceType[];
  const node = outputs[0] && fieldProduction(state).get(outputs[0]);
  if (node && !node.producers.some((p) => p.key === buildingId) && node.unpowered.some((p) => p.key === buildingId)) {
    return [placeStep(state, GENERATOR_ID, 1, `${nameOf(state, buildingId)} стоит вне энергосети`)];
  }
  if (depth >= DEPTH_LIMIT) return [];
  return (Object.keys(building?.consumption ?? {}) as ResourceType[]).flatMap((input) => {
    const stock = state.resources[input];
    return stock && stock.amount.lt(1) && !stock.production.gt(0) ? sourceSteps(state, input, null, depth + 1) : [];
  });
}

/**
 * Откуда взять ресурс, который сам не копится. `need` — сколько нужно на складе: на разовую нехватку есть и покупка;
 * null — ресурс нужен заводу постоянно, партией его не накормить.
 */
function sourceSteps(state: GameState, resource: ResourceType, need: Decimal | null, depth = 0): PlanStep[] {
  const stock = state.resources[resource];
  const offer = (need && missingOffer(resource, need, stock.amount, state)) ?? undefined;
  // Сколько — нужно только на разовую нехватку: «нужно ещё 60».
  const lack = need ? whole(need.sub(stock.amount).ceil()) : '';
  const withOffer = (step: PlanStep): PlanStep => (offer ? { ...step, offer } : step);

  const makers = state.buildings.filter((b) => b.production?.[resource]?.gt(0) && canPlaceOnGrid(b.id, 'base'));
  const standing = makers.filter((b) => Object.values(state.grid.tiles).includes(b.id));
  for (const maker of standing) {
    const [first, ...rest] = blockersOf(state, maker.id, depth);
    if (first) return [withOffer(first), ...rest];
  }

  const advice = supplyAdvice(resource, state);
  // Свой добытчик кормит и дальше, а завод ради одной партии — это ещё и его сырьё: партию быстрее купить.
  const miner = advice.buildingId && requiredDepositForBuilding(advice.buildingId);
  if (offer?.affordable && !miner) {
    return [{ kind: 'do', text: `Купите недостающее: ${resourceLabel(resource)} ${lack}`, target: null, offer }];
  }
  if (standing.length > 0) {
    const [maker] = standing;
    const deposit = requiredDepositForBuilding(maker.id);
    const used = `«${resourceLabel(resource)}» тратится быстрее, чем прибывает${lack && `, а нужно ещё ${lack}`}`;
    if (deposit && !freeDepositTypes(state.grid).has(deposit)) {
      return [withOffer({ kind: 'do', text: `Улучшите ${nameOf(state, maker.id)}: ${used}`, target: { to: 'placed', buildingId: maker.id } })];
    }
    return [withOffer({ ...placeStep(state, maker.id), text: `Поставьте ещё ${nameOf(state, maker.id)}: ${used}` })];
  }
  if (advice.buildingId) {
    const why = miner ? lack && `нужно ещё ${lack}` : `даёт «${resourceLabel(resource)}»${lack && `, нужно ещё ${lack}`}`;
    return [withOffer(placeStep(state, advice.buildingId, 1, why))];
  }
  const missing = `«${resourceLabel(resource)}»${lack && ` ${lack}`}`;
  if (advice.technologyId) return [withOffer(techStep(state, advice.technologyId as TechnologyId, ` ради ${missing}`))];
  const target = placeTarget(advice.place);
  // Идти некуда — и дела нет: первым на карточке встанет то, что сделать можно.
  return [withOffer({ kind: target || offer ? 'do' : 'wait', text: `Найдите ${missing}. ${advice.text}`, target })];
}

/** Место из совета «где взять» — целью перехода. */
function placeTarget(place: ReturnType<typeof supplyAdvice>['place']): GoalTarget | null {
  switch (place?.kind) {
    case 'prestige':
      return { to: 'prestige', tab: 'blueprints' };
    case 'spot':
      return { to: 'market', tab: 'spot' };
    case 'exchange':
      return { to: 'market', tab: 'global' };
    case 'trader':
      return { to: 'section', section: 'trader' };
    case 'platforms':
      return { to: 'section', section: 'platforms' };
    case 'build':
      return { to: 'catalog', category: place.category };
    default:
      return null;
  }
}

// ── Деньги ──────────────────────────────────────────────────────────────────

function creditsStep(state: GameState, lack: Decimal): PlanStep {
  const story = storyPrestigeOf(state);
  const isOpen = (section: 'quests' | 'market') => isSectionOpen(section, story, state.scenario);
  const ready = isOpen('quests') ? readyQuestRewards(state.quests.activeQuests).credits : 0;
  if (ready > 0) {
    return { kind: 'do', text: `Заберите награды в «Поручениях»: там ${formatPoints(ready)} ₡`, target: { to: 'section', section: 'quests' } };
  }
  const missing = `не хватает ${whole(lack.ceil())} ₡`;
  if (isOpen('market')) return { kind: 'do', text: `Продайте лишнее на «Рынке»: ${missing}`, target: { to: 'market', tab: 'spot' } };
  if (isOpen('quests')) return { kind: 'do', text: `Выполните поручение: ${missing}`, target: { to: 'section', section: 'quests' } };
  return { kind: 'wait', text: `Накопите кредиты: ${missing}`, target: null };
}

/** Влияние дают контракты — и единственные, пока нет Политического центра. */
export function influenceStep(state: GameState, need: Decimal): PlanStep {
  return {
    kind: 'do',
    text: `Сдайте контракт: влияния ${whole(state.currency.influence.floor())} из ${whole(need)}`,
    target: { to: 'market', tab: 'contracts' },
  };
}

// ── Цена целиком ────────────────────────────────────────────────────────────

/** Что сделать по порядку, чтобы хватило на цену. Пусто — хватает всего. */
export function pricePlan(state: GameState, cost: Cost): PlanStep[] {
  const first: PlanStep[] = [];
  const room: PlanStep[] = [];
  const sources: PlanStep[] = [];
  const money: PlanStep[] = [];
  const waits: { id: ResourceType; need: Decimal; lack: Decimal; seconds: number }[] = [];
  for (const [id, need] of Object.entries(cost) as Array<[string, Decimal]>) {
    if (id === 'credits' || id === 'influence') {
      const lack = need.sub(state.currency[id]);
      if (lack.gt(0)) money.push(id === 'credits' ? creditsStep(state, lack) : influenceStep(state, need));
      continue;
    }
    const resource = id as ResourceType;
    const stock = state.resources[resource];
    if (!stock || stock.amount.gte(need)) continue;
    const storage = storageStep(state, resource, need);
    if (storage) room.push(storage);
    if (stock.production.gt(0)) {
      // Не поместится — и ждать нечего: про это сказано строкой выше.
      const lack = need.sub(stock.amount);
      const seconds = lack.div(stock.production).toNumber();
      if (!storage && resource === 'energy' && seconds > LONG_WAIT_SECONDS) first.push(slowEnergyStep(state, lack, seconds));
      else if (!storage) waits.push({ id: resource, need, lack, seconds });
    } else if (resource === 'energy') {
      // Накопитель полон, а цена больше него — дело в месте, а не в приходе.
      const step = storage && stock.amount.gte(stock.max.mul(NEARLY_FULL)) ? null : energyStep(state);
      if (step) first.push(step);
    } else if (!storage) {
      sources.push(...sourceSteps(state, resource, need));
    }
  }
  return unique([...first, ...room, ...sources, ...money, ...(waits.length > 0 ? [waitStep(state, waits)] : [])]);
}

function waitStep(state: GameState, waits: { id: ResourceType; need: Decimal; lack: Decimal; seconds: number }[]): PlanStep {
  const slow = [...waits].sort((a, b) => b.seconds - a.seconds);
  const list = slow
    .slice(0, NAMED)
    .map(({ id, lack, seconds }) => `${costLabel(id)} ${whole(lack.ceil())} — через ${formatTime(Math.max(1, Math.ceil(seconds)))}`);
  const rest = slow.length - list.length;
  const [longest] = slow;
  const offer = longest.seconds > LONG_WAIT_SECONDS ? missingOffer(longest.id, longest.need, state.resources[longest.id].amount, state) : null;
  return {
    kind: 'wait',
    text: `Подождите: ${list.join(', ')}${rest > 0 ? ` и ещё ${rest}` : ''}`,
    target: null,
    ...(offer ? { offer } : {}),
  };
}

/** Один генератор нужен и плавильне, и добытчику — просим о нём один раз. */
function unique(steps: readonly PlanStep[]): PlanStep[] {
  const seen = new Set<string>();
  return steps.filter(({ text }) => !seen.has(text) && seen.add(text));
}

/** Цена следующей копии здания, вместе с кредитами. */
export function buildingPrice(state: GameState, buildingId: string): Cost {
  const building = buildingOf(state, buildingId);
  if (!building) return {};
  const multiplier = buildingCostMultiplierOf(state);
  return { ...nextCopyCost(building, multiplier), credits: buildCreditCost(building, multiplier) };
}

/** Что сделать до постройки этого здания: открыть его технологией и собрать цену. */
export function buildingPlan(state: GameState, buildingId: string): PlanStep[] {
  const tech = techFor(state, buildingId);
  return tech ? [tech] : pricePlan(state, buildingPrice(state, buildingId));
}

/**
 * Работающая станция с нуля: генератор, руда, углерод, плавильня. Контракт и форпост засчитывают только при ней, а
 * карточка говорила «запустите добычу и переработку» и вела в каталог вообще (bigplan 77).
 */
export function productionPlan(state: GameState): PlanStep[] {
  const placed = new Set(Object.values(state.grid.tiles));
  const veins = freeDepositTypes(state.grid);
  const steps: PlanStep[] = [];
  const powered = state.resources.energy.production.gt(0) || state.buildings.some((b) => placed.has(b.id) && b.production?.energy?.gt(0));
  if (!powered) steps.push(placeStep(state, GENERATOR_ID));
  for (const id of [MINER_ID, HARVESTER_ID, SMELTER_ID]) {
    if (placed.has(id)) {
      const wait = blockersOf(state, id, DEPTH_LIMIT);
      steps.push(...wait);
      continue;
    }
    const deposit = requiredDepositForBuilding(id);
    if (deposit && !veins.has(deposit)) continue;
    steps.push(techFor(state, id) ?? placeStep(state, id));
  }
  if (steps.length === 0) {
    return [{ kind: 'do', text: 'Поставьте ещё добытчики и заводы', target: { to: 'catalog', category: 'mining' } }];
  }
  // Цена — только у ближайшего: до остальных запасы ещё изменятся.
  const [next] = steps;
  const id = next.target && 'buildingId' in next.target ? next.target.buildingId : null;
  return unique([...(id ? pricePlan(state, buildingPrice(state, id)) : []), ...steps]);
}

// ── Одной строкой ───────────────────────────────────────────────────────────

const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/** «Поставьте плавильню. Сначала поставьте «Аварийный Генератор»: энергия убывает, 0.65/с» — для свёрнутой карточки. */
export function withFirstStep(task: string, plan: readonly PlanStep[]): string {
  const first = plan.find((step) => step.kind === 'do') ?? plan[0];
  if (!first) return task;
  return first.kind === 'do' ? `${task}. Сначала ${lowerFirst(first.text)}` : `${task}. ${first.text}`;
}

/** Куда идти за первым делом плана; null — всё или ждёт, или идти некуда. */
export function firstTarget(plan: readonly PlanStep[]): GoalTarget | null {
  for (const { kind, target, offer } of plan) {
    if (kind !== 'do') continue;
    if (target) return target;
    if (offer) return { to: 'market', tab: 'spot', good: offer.good, amount: offer.amount.toString() };
  }
  return null;
}
