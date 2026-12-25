/**
 * ПОДСКАЗКА ЦЕПОЧКИ ДЛЯ СПИСКА ПРОИЗВОДСТВА (bigplan.md, пункт 37)
 *
 * Игрок формулирует задачу так: «мне нужен процессор — какое здание его делает, и что нужно
 * этому зданию». Руками это разворачивается в 5-10 пунктов, и половина забывается: чтобы
 * поставить плавильню, нужны не только руда с углеродом на вход, но и здания, которые их добывают.
 *
 * Модуль ЧИСТЫЙ и ничего не знает ни про стор, ни про UI: на входе каталог зданий (тот же
 * `state.buildings`), на выходе — плоский список пунктов от сырья к цели. Клиент показывает его
 * с галочками, а добавляет только то, что игрок оставил отмеченным.
 *
 * Тесты — planChain.test.ts.
 */

import type Decimal from 'break_eternity.js';
import type { Building, DepositType, ResourceType, TechnologyId } from '../gameTypes';
import { isBuildingUnlocked } from '../constants/technologies';
import { resourceLabel } from '../i18n/label';
import { requiredDepositForBuilding } from '../systems/deposits';

/** Цель списка: либо ресурс, который нужно получить, либо конкретное здание. */
export interface ChainTarget {
  kind: 'resource' | 'building';
  refId: string;
}

export interface ChainSuggestion {
  /** Здания строят, а `resource` — достают: его добытчик поставить здесь некуда (bigplan 77). */
  kind: 'building' | 'resource';
  refId: string;
  /** Название здания или ресурса — подписи в JSX берём отсюда, а не из id. */
  label: string;
  /** Сколько таких зданий уже стоит: подсказка «это у тебя есть» и причина не отмечать пункт. */
  built: number;
  /** 0 — само целевое здание, 1 — то, что нужно ему, и так далее вглубь. */
  depth: number;
  /** Ресурс, из-за которого здание попало в список (для подписи «даёт сталь»). */
  producesFor: string | null;
  /** Здание закрыто — построить его нельзя, пока не откроется. */
  locked: boolean;
  /** Каким зданиям списка нужен этот ресурс; у зданий пусто. */
  usedBy: string[];
}

export interface ChainOptions {
  /** Разблокированные технологии из `state.research.technologies`. */
  unlockedTech?: Record<TechnologyId, boolean>;
  /** Открыто ли здание со всеми замками — чертежом, культурой, главой; вместо `unlockedTech`. */
  isOpen?: (building: Building) => boolean;
  /**
   * Встанет ли здание на базе. Шахта без свободной жилы стояла в списке отмеченной, и советовали строить то, чего
   * построить нельзя (bigplan 77). Стоящее уже встало: его не спрашиваем.
   */
  canPlace?: (building: Building) => boolean;
  /** Насколько глубоко разворачивать цепочку. */
  maxDepth?: number;
  /** Ограничение на размер результата — панель 400px шириной, а bulk-запрос тоже не бесконечный. */
  maxItems?: number;
}

const DEFAULT_MAX_DEPTH = 5;
const DEFAULT_MAX_ITEMS = 40;

/**
 * Энергию из цепочки исключаем.
 *
 * Её потребляет и стоит почти каждое здание, поэтому «нужен генератор» приписывалось бы к
 * каждому уровню и вытесняло полезные пункты. Энергобаланс — отдельный раздел игры со своим
 * экраном, и подсказка списка его не заменит.
 */
const IGNORED_RESOURCES = new Set<string>(['energy']);

/** Производит ли здание этот ресурс (а не просто упоминает его в множителях склада). */
function producesResource(building: Building, resource: string): boolean {
  const amount = building.production?.[resource as ResourceType];
  return Boolean(amount && amount.gt(0));
}

/**
 * Что нужно зданию: и постоянный вход (`consumption` — то, из чего оно делает продукт), и
 * материалы на постройку (`baseCost`). Для чек-листа это одно и то же: без обоих здание
 * не заработает.
 */
export function buildingInputs(building: Building): string[] {
  const out: string[] = [];
  const push = (resource: string) => {
    if (IGNORED_RESOURCES.has(resource)) return;
    if (!out.includes(resource)) out.push(resource);
  };

  for (const [resource, amount] of Object.entries(building.consumption ?? {})) {
    if (amount && amount.gt(0)) push(resource);
  }
  for (const [resource, amount] of Object.entries(building.baseCost ?? {})) {
    if (amount && amount.gt(0)) push(resource);
  }
  return out;
}

/** Стоящему заводу материалы на постройку уже не нужны; цели — нужны и тогда: хотят ещё один такой. */
const neededBy = (building: Building, isTarget: boolean): string[] =>
  building.count === 0 || isTarget
    ? buildingInputs(building)
    : buildingInputs(building).filter((resource) => building.consumption?.[resource as ResourceType]?.gt(0));

/** Все здания, производящие ресурс. Порядок — как в каталоге. */
export function producersOf(resource: string, buildings: Building[]): Building[] {
  if (IGNORED_RESOURCES.has(resource)) return [];
  return buildings.filter((b) => producesResource(b, resource));
}

/**
 * Производители ресурса в порядке предпочтения.
 *
 * Ресурс обычно делают несколько тиров (v1/v2/v3), и вываливать все — значит утопить подсказку.
 * Порядок предпочтения: разблокированное → уже построенное (значит, игрок пользуется именно этим
 * тиром) → более дешёвое. Сортировка полная и детерминированная: одинаковый ввод даёт одинаковый
 * список, иначе подсказка «прыгала» бы между открытиями панели.
 */
export function rankProducers(
  resource: string,
  buildings: Building[],
  unlockedTech?: Record<TechnologyId, boolean>,
  isOpen?: (building: Building) => boolean,
): Building[] {
  const unlocked = isOpen ?? ((b: Building) => (unlockedTech ? isBuildingUnlocked(b.id, unlockedTech) : true));

  return producersOf(resource, buildings).sort((a, b) => {
    const byUnlocked = Number(unlocked(b)) - Number(unlocked(a));
    if (byUnlocked !== 0) return byUnlocked;

    const byBuilt = Number(b.count > 0) - Number(a.count > 0);
    if (byBuilt !== 0) return byBuilt;

    const costA = a.creditCost ? a.creditCost.toNumber() : Number.POSITIVE_INFINITY;
    const costB = b.creditCost ? b.creditCost.toNumber() : Number.POSITIVE_INFINITY;
    if (costA !== costB) return costA - costB;

    return a.id.localeCompare(b.id);
  });
}

/** Какое из производящих зданий предложить — первое в порядке rankProducers. */
export function pickProducer(
  resource: string,
  buildings: Building[],
  unlockedTech?: Record<TechnologyId, boolean>,
): Building | null {
  return rankProducers(resource, buildings, unlockedTech)[0] ?? null;
}

/**
 * Развернуть цель в список пунктов «что построить».
 *
 * Обход в ширину вниз по входам с двумя защитами:
 *   - посещённые ресурсы и здания не разворачиваются повторно. Циклы здесь настоящие: сталь
 *     нужна для зданий, которые сами стоят в цепочке стали, и наивный обход не завершился бы;
 *   - maxDepth/maxItems — потолок на случай новых длинных цепочек в данных.
 *
 * Порядок результата — `inBuildOrder`: чек-лист выполняют сверху вниз.
 */
export function suggestChain(
  target: ChainTarget,
  buildings: Building[],
  options: ChainOptions = {},
): ChainSuggestion[] {
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxItems = options.maxItems ?? DEFAULT_MAX_ITEMS;
  const { unlockedTech, canPlace } = options;
  const isOpen = options.isOpen ?? ((b: Building) => (unlockedTech ? isBuildingUnlocked(b.id, unlockedTech) : true));
  const canStand = (b: Building) => b.count > 0 || !canPlace || canPlace(b);

  const byId = new Map(buildings.map((b) => [b.id, b]));
  const seenResources = new Set<string>();
  const found: ChainSuggestion[] = [];
  /** Какой пункт даёт ресурс: и завод, и «достать». */
  const sourceOf = new Map<string, ChainSuggestion>();
  /** Очередь «ресурс, который надо чем-то производить» + глубина. */
  const queue: Array<{ resource: string; depth: number }> = [];

  const add = (building: Building, depth: number, producesFor: string | null) => {
    const known = found.find((item) => item.refId === building.id);
    if (known || found.length >= maxItems) return known;
    const item: ChainSuggestion = {
      kind: 'building',
      refId: building.id,
      label: building.name,
      built: building.count,
      depth,
      producesFor,
      locked: !isOpen(building),
      usedBy: [],
    };
    found.push(item);
    if (depth < maxDepth) {
      for (const input of neededBy(building, depth === 0)) {
        if (!seenResources.has(input)) queue.push({ resource: input, depth: depth + 1 });
      }
    }
    return item;
  };

  if (target.kind === 'building') {
    const building = byId.get(target.refId);
    if (!building) return [];
    add(building, 0, null);
  } else {
    if (IGNORED_RESOURCES.has(target.refId)) return [];
    queue.push({ resource: target.refId, depth: 0 });
  }

  while (queue.length > 0 && found.length < maxItems) {
    const { resource, depth } = queue.shift()!;
    if (seenResources.has(resource) || depth > maxDepth) continue;
    seenResources.add(resource);

    const ranked = rankProducers(resource, buildings, unlockedTech, isOpen);
    // Ресурс без производителя — это сырьё, которого не делает ни одно здание: выдумывать пункт нельзя.
    if (ranked.length === 0) continue;

    const producer = ranked.find(canStand);
    let source: ChainSuggestion | undefined;
    if (producer) source = add(producer, depth, resource);
    else {
      source = { kind: 'resource', refId: resource, label: resourceLabel(resource), built: 0, depth, producesFor: null, locked: false, usedBy: [] };
      found.push(source);
    }
    if (source) sourceOf.set(resource, source);
  }

  return inBuildOrder(found, sourceOf, byId);
}

/**
 * Порядок стройки: здание — после всех, кто снабжает его в работе. Сортировка по глубине ставила Завод Экранов раньше
 * Завода Полупроводников: до обоих два шага, если считать кратчайшей дорогой, а экранам нужны полупроводники (bigplan 77).
 *
 * То, из чего здание строят, тоже встаёт раньше, но здесь круги настоящие — сталь нужна заводам, которые делают сталь,
 * — и круг рвётся на цене постройки: её можно купить один раз, а вход нужен всегда. Равные идут от сырья к цели.
 * Покупка — прямо перед тем, кому нужна: купленный в начале списка хром лежал бы без дела.
 */
function inBuildOrder(
  found: readonly ChainSuggestion[],
  sourceOf: ReadonlyMap<string, ChainSuggestion>,
  byId: ReadonlyMap<string, Building>,
): ChainSuggestion[] {
  const waiting = found
    .filter((item) => item.kind === 'building')
    .map((item) => {
      const building = byId.get(item.refId)!;
      const inputs = new Set<ChainSuggestion>();
      const price = new Set<ChainSuggestion>();
      for (const resource of neededBy(building, item.depth === 0)) {
        const source = sourceOf.get(resource);
        if (!source || source === item) continue;
        (building.consumption?.[resource as ResourceType]?.gt(0) ? inputs : price).add(source);
        if (source.kind === 'resource') source.usedBy.push(item.refId);
      }
      return { item, inputs, price };
    });
  const placed = new Set<ChainSuggestion>(found.filter((item) => item.kind === 'resource'));
  const missing = (list: ReadonlySet<ChainSuggestion>) => [...list].filter((source) => !placed.has(source)).length;

  const order: ChainSuggestion[] = [];
  const bought = new Set<ChainSuggestion>();
  while (waiting.length > 0) {
    // Пунктов не больше сорока: перебор проще очереди с приоритетами.
    const next = waiting.reduce((best, one) => {
      const diff =
        missing(best.inputs) - missing(one.inputs) ||
        missing(best.price) - missing(one.price) ||
        one.item.depth - best.item.depth;
      return diff > 0 ? one : best;
    });
    waiting.splice(waiting.indexOf(next), 1);
    for (const source of [...next.inputs, ...next.price]) {
      if (source.kind !== 'resource' || bought.has(source)) continue;
      bought.add(source);
      order.push(source);
    }
    placed.add(next.item);
    order.push(next.item);
  }
  // Цель — ресурс, который здесь не делают: покупать его некому, кроме самого списка.
  return [...order, ...found.filter((item) => item.kind === 'resource' && !bought.has(item))];
}

/* ───────────────────────── Расшифровка пункта: «что нужно» ─────────────────────────
 *
 * Жалоба владельца игры: пункт «Пластик 0/100» показывал только число и полоску, и из него
 * нельзя было понять, ЧТО делать. Игроку нужен ответ одним взглядом: «построй такие-то здания,
 * добудь такие-то ресурсы». suggestChain отвечает на другой вопрос (развернуть всю цепочку
 * вглубь до сырья, чтобы добавить пачкой), а здесь — ровно один шаг: кто делает этот ресурс
 * и что нужно этому зданию. Шаг глубже игрок открывает сам кликом по ресурсу (подплан) —
 * так дерево растёт только там, где он правда не знает ответа.
 */

/** Здание в строке «Нужно построить». */
export interface RequirementBuilding {
  refId: string;
  /** Название из каталога — подпись в JSX берётся отсюда, а не из id. */
  label: string;
  /** Сколько таких уже стоит. */
  built: number;
  /** Жила под зданием, если это добытчик (bigplan 38), иначе null. */
  deposit: DepositType | null;
}

/** Ресурс в строке «Нужно добыть/произвести». */
export interface RequirementInput {
  resource: string;
  /** Расход одного здания в работе, ед./с; null — в работе не тратится. */
  perSecond: Decimal | null;
  /** Сколько нужно на постройку СЛЕДУЮЩЕГО такого здания; null — в цене его нет. */
  toBuild: Decimal | null;
  /**
   * Сделает ли его хоть одно здание здесь. Нет — подплан по клику ответит «купить», и лучше сказать
   * это сразу, чем обещать цепочку, которой нет.
   */
  producible: boolean;
}

export interface Requirements {
  /** Что построить: производители ресурса (лучший первым) или само здание пункта. */
  build: RequirementBuilding[];
  /** Сколько производителей не влезло в `build` — строка «и ещё N». */
  moreProducers: number;
  /** Чей вход расписан в `inputs` — первое здание из `build`. */
  inputsFor: RequirementBuilding | null;
  inputs: RequirementInput[];
  /**
   * Энергия отдельно, одной строкой, а не пунктом «добыть»: по той же причине, по которой её
   * нет в цепочке (IGNORED_RESOURCES) — её тратит почти всё, у неё свой экран баланса, и
   * «подплан: энергия» вырождался бы в генератор под каждым пунктом. Но и молчать о ней нельзя:
   * нефтезавод без 2 ⚡/с просто не заработает. null — энергия зданию не нужна.
   */
  energy: { perSecond: Decimal | null; toBuild: Decimal | null } | null;
  /** Кредиты на постройку того же здания (аудит 12.2026, п. 72); null — не нужны или цена не передана. */
  credits: Decimal | null;
}

export interface RequirementOptions extends Pick<ChainOptions, 'unlockedTech' | 'isOpen' | 'canPlace'> {
  /** Сколько производителей перечислить. Больше трёх в панель 400px не читается. */
  maxProducers?: number;
  /**
   * Цена следующего здания. Передаётся снаружи, потому что настоящая цена живёт в gameStore
   * (calculateCost: рост по costFactor плюс множитель политик), а показанная и списанная цены
   * обязаны совпадать. По умолчанию — baseCost × costFactor^count, без политик.
   */
  costOf?: (building: Building) => Partial<Record<ResourceType, Decimal>>;
  /** Кредиты за следующее здание — тоже снаружи и по той же причине. */
  creditCostOf?: (building: Building) => Decimal;
}

const DEFAULT_MAX_PRODUCERS = 3;

function defaultCostOf(building: Building): Partial<Record<ResourceType, Decimal>> {
  const cost: Partial<Record<ResourceType, Decimal>> = {};
  const factor = Math.pow(building.costFactor, building.count);
  for (const [resource, amount] of Object.entries(building.baseCost ?? {})) {
    if (amount) cost[resource as ResourceType] = amount.mul(factor);
  }
  return cost;
}

const describeBuilding = (building: Building): RequirementBuilding => ({
  refId: building.id,
  label: building.name,
  built: building.count,
  deposit: requiredDepositForBuilding(building.id),
});

/** Положительное количество или null — «ноль в данных» и «нет в данных» для игрока одно и то же. */
function positive(amount: Decimal | undefined): Decimal | null {
  return amount && amount.gt(0) ? amount : null;
}

/**
 * Вход здания с количествами: то же множество, что buildingInputs (сначала расход в работе,
 * потом цена постройки), но с цифрами — «вход 0,5/с», «50 на постройку».
 */
function describeInputs(
  building: Building,
  makers: readonly Building[],
  costOf: (building: Building) => Partial<Record<ResourceType, Decimal>>,
): Pick<Requirements, 'inputs' | 'energy'> {
  const cost = costOf(building);
  const inputs: RequirementInput[] = buildingInputs(building).map((resource) => ({
    resource,
    perSecond: positive(building.consumption?.[resource as ResourceType]),
    toBuild: positive(cost[resource as ResourceType]),
    producible: makers.some((b) => producesResource(b, resource)),
  }));

  // Пассивное потребление (energyConsumption) и расход в рецепте — для игрока одна и та же «энергия в работе».
  const recipeEnergy = positive(building.consumption?.energy);
  const passiveEnergy = positive(building.energyConsumption);
  const perSecond =
    recipeEnergy && passiveEnergy ? recipeEnergy.add(passiveEnergy) : (recipeEnergy ?? passiveEnergy);
  const toBuild = positive(cost.energy);

  return { inputs, energy: perSecond || toBuild ? { perSecond, toBuild } : null };
}

/**
 * Что нужно, чтобы выполнить пункт списка: какие здания построить и какие ресурсы им добыть.
 *
 * Для ресурса «Построить» — его производители (до maxProducers, остальные числом), а вход
 * расписан для первого из них — того же, кого выбрал бы pickProducer. Для здания «Построить» —
 * оно само. null — цель неизвестна каталогу (пункт из старой версии, здание убрали) или это
 * энергия, которая сюда не относится.
 *
 * Ресурс, которого здесь не сделать, даёт пустой `build`: это честный ответ «купите», и UI говорит его
 * словами, а не молчит.
 */
export function explainRequirements(
  target: ChainTarget,
  buildings: Building[],
  options: RequirementOptions = {},
): Requirements | null {
  const maxProducers = Math.max(1, options.maxProducers ?? DEFAULT_MAX_PRODUCERS);
  const costOf = options.costOf ?? defaultCostOf;
  const makers = options.canPlace ? buildings.filter((b) => b.count > 0 || options.canPlace!(b)) : buildings;

  let ranked: Building[];
  if (target.kind === 'building') {
    const building = buildings.find((b) => b.id === target.refId);
    if (!building) return null;
    ranked = [building];
  } else {
    if (IGNORED_RESOURCES.has(target.refId)) return null;
    ranked = rankProducers(target.refId, makers, options.unlockedTech, options.isOpen);
  }

  const shown = ranked.slice(0, maxProducers);
  const build = shown.map(describeBuilding);
  const primary = shown[0];
  const { inputs, energy } = primary
    ? describeInputs(primary, makers, costOf)
    : { inputs: [], energy: null };

  return {
    build,
    moreProducers: ranked.length - shown.length,
    inputsFor: build[0] ?? null,
    inputs,
    energy,
    credits: primary && options.creditCostOf ? positive(options.creditCostOf(primary)) : null,
  };
}
