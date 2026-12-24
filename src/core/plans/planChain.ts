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
import { isBuildingUnlocked, TECHNOLOGIES } from '../constants/technologies';
import { requiredDepositForBuilding } from '../systems/deposits';

/** Цель списка: либо ресурс, который нужно получить, либо конкретное здание. */
export interface ChainTarget {
  kind: 'resource' | 'building';
  refId: string;
}

export interface ChainSuggestion {
  /** В списке это будет пункт-здание: строят именно здания. */
  kind: 'building';
  refId: string;
  /** Название здания из каталога — подписи в JSX берём отсюда, а не из id. */
  label: string;
  /** Сколько таких зданий уже стоит: подсказка «это у тебя есть» и причина не отмечать пункт. */
  built: number;
  /** 0 — само целевое здание, 1 — то, что нужно ему, и так далее вглубь. */
  depth: number;
  /** Ресурс, из-за которого здание попало в список (для подписи «даёт сталь»). */
  producesFor: string | null;
  /** Здание закрыто технологией — построить его нельзя, пока не исследовано. */
  locked: boolean;
}

export interface ChainOptions {
  /** Разблокированные технологии из `state.research.technologies`. */
  unlockedTech?: Record<TechnologyId, boolean>;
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
): Building[] {
  const unlocked = (b: Building) => (unlockedTech ? isBuildingUnlocked(b.id, unlockedTech) : true);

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
 * Порядок результата — от самого глубокого к цели: чек-лист выполняется снизу вверх (сначала
 * добыча, потом переработка), и именно в этом порядке пункты попадают в список.
 */
export function suggestChain(
  target: ChainTarget,
  buildings: Building[],
  options: ChainOptions = {},
): ChainSuggestion[] {
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxItems = options.maxItems ?? DEFAULT_MAX_ITEMS;
  const { unlockedTech } = options;

  const byId = new Map(buildings.map((b) => [b.id, b]));
  const seenResources = new Set<string>();
  const seenBuildings = new Set<string>();
  const found: ChainSuggestion[] = [];
  /** Очередь «ресурс, который надо чем-то производить» + глубина. */
  const queue: Array<{ resource: string; depth: number }> = [];

  const add = (building: Building, depth: number, producesFor: string | null) => {
    if (seenBuildings.has(building.id) || found.length >= maxItems) return;
    seenBuildings.add(building.id);
    found.push({
      kind: 'building',
      refId: building.id,
      label: building.name,
      built: building.count,
      depth,
      producesFor,
      locked: unlockedTech ? !isBuildingUnlocked(building.id, unlockedTech) : false,
    });
    if (depth >= maxDepth) return;
    for (const input of buildingInputs(building)) {
      if (!seenResources.has(input)) queue.push({ resource: input, depth: depth + 1 });
    }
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

    const producer = pickProducer(resource, buildings, unlockedTech);
    // Ресурс без производителя — это либо сырьё с месторождений, либо покупка на бирже.
    // Пункта «построить» для него нет, и выдумывать его нельзя.
    if (!producer) continue;

    add(producer, depth, resource);
  }

  // Стабильная сортировка: глубже — раньше, внутри уровня сохраняется порядок обхода.
  return found
    .map((item, index) => ({ item, index }))
    .sort((a, b) => b.item.depth - a.item.depth || a.index - b.index)
    .map(({ item }) => item);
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
  /** Технология, без которой здание не построить; null — открыто. */
  lockedBy: TechnologyId | null;
  /** Жила под зданием, если это добытчик (bigplan 38), иначе null. */
  deposit: DepositType | null;
  /** Жила нужна, но на текущей карте её нет — построить можно будет только на другой. */
  depositAbsent: boolean;
}

/** Ресурс в строке «Нужно добыть/произвести». */
export interface RequirementInput {
  resource: string;
  /** Расход одного здания в работе, ед./с; null — в работе не тратится. */
  perSecond: Decimal | null;
  /** Сколько нужно на постройку СЛЕДУЮЩЕГО такого здания; null — в цене его нет. */
  toBuild: Decimal | null;
  /**
   * Делает ли его хоть одно здание каталога. Нет — подплан по клику ответит «только биржа»,
   * и лучше сказать это сразу, чем обещать цепочку, которой нет.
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

export interface RequirementOptions {
  /** Разблокированные технологии; без них здания считаются открытыми (как в suggestChain). */
  unlockedTech?: Record<TechnologyId, boolean>;
  /** Сколько производителей перечислить. Больше трёх в панель 400px не читается. */
  maxProducers?: number;
  /** Жилы, которых нет на текущей карте (absentOnGrid). */
  absentDeposits?: readonly DepositType[];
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

/**
 * Технология, которая держит здание закрытым. Именно «первая НЕисследованная» из упоминающих
 * его, а не просто первая упоминающая (getTechnologyForBuilding): если здание открывают две
 * технологии и одна уже есть, подпись «нужна технология» должна назвать недостающую.
 */
function lockingTechnology(
  buildingId: string,
  unlockedTech: Record<TechnologyId, boolean> | undefined,
): TechnologyId | null {
  if (!unlockedTech) return null;
  for (const tech of Object.values(TECHNOLOGIES)) {
    if (tech.unlocks.buildings?.includes(buildingId) && !unlockedTech[tech.id]) return tech.id;
  }
  return null;
}

function describeBuilding(building: Building, options: RequirementOptions): RequirementBuilding {
  const deposit = requiredDepositForBuilding(building.id);
  return {
    refId: building.id,
    label: building.name,
    built: building.count,
    lockedBy: lockingTechnology(building.id, options.unlockedTech),
    deposit,
    depositAbsent: deposit !== null && (options.absentDeposits?.includes(deposit) ?? false),
  };
}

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
  buildings: Building[],
  costOf: (building: Building) => Partial<Record<ResourceType, Decimal>>,
): Pick<Requirements, 'inputs' | 'energy'> {
  const cost = costOf(building);
  const inputs: RequirementInput[] = buildingInputs(building).map((resource) => ({
    resource,
    perSecond: positive(building.consumption?.[resource as ResourceType]),
    toBuild: positive(cost[resource as ResourceType]),
    producible: producersOf(resource, buildings).length > 0,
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
 * Ресурс без производителя даёт пустой `build`: это честный ответ «зданиями не делается»,
 * и UI говорит его словами, а не молчит.
 */
export function explainRequirements(
  target: ChainTarget,
  buildings: Building[],
  options: RequirementOptions = {},
): Requirements | null {
  const maxProducers = Math.max(1, options.maxProducers ?? DEFAULT_MAX_PRODUCERS);
  const costOf = options.costOf ?? defaultCostOf;

  let ranked: Building[];
  if (target.kind === 'building') {
    const building = buildings.find((b) => b.id === target.refId);
    if (!building) return null;
    ranked = [building];
  } else {
    if (IGNORED_RESOURCES.has(target.refId)) return null;
    ranked = rankProducers(target.refId, buildings, options.unlockedTech);
  }

  const shown = ranked.slice(0, maxProducers);
  const build = shown.map((b) => describeBuilding(b, options));
  const primary = shown[0];
  const { inputs, energy } = primary
    ? describeInputs(primary, buildings, costOf)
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
