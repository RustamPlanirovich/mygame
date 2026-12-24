/**
 * ВИТРИНА КАРТЫ ДЛЯ АДМИНИСТРАТОРА (bigplan 47): ЧИСТЫЙ СЛОЙ.
 *
 * ЗАЧЕМ. Новую иконку здания или жилы нужно видеть НА КАРТЕ и во всех состояниях сразу:
 * отключённой (красный тинт), недостроенной (45 % прозрачности), разрушенной (серая с
 * трещинами), с бейджем уровня и звездой эволюции. На живом сейве так не собрать: ставить
 * сотню зданий долго, жилы лежат где попало, а руину можно получить, только выработав жилу.
 *
 * ПОЧЕМУ ОТДЕЛЬНАЯ СЕТКА, А НЕ ПРАВКА СЕЙВА. Витрина — только вид. Она не попадает в
 * GameState, поэтому автосейв её не видит, тик её не трогает, и выход из витрины возвращает
 * ровно ту базу, что была. Правка `grid.tiles` через консоль (так делали раньше) уезжала в
 * слот ближайшим автосейвом.
 *
 * ПОЧЕМУ РИСУЕТ НАСТОЯЩИЙ FactoryGrid. Второй рендер разъехался бы с первым, и иконка на
 * витрине выглядела бы не так, как на карте. Витрина отдаёт ему сетку того же формата плюс
 * несколько подмен — то, что в игре вычисляется из окружения клетки (кто запитан, где штраф
 * логистики, идёт ли бой), а здесь задаётся явно, по одной клетке на каждое состояние.
 */

import type { DepositType, GridCoord } from '../gameTypes';
import { D } from '../math/format';
import type { TileJob } from '../systems/construction';
import { describeBuilding } from '../systems/mapSignature';
import { requiredDepositForBuilding, type DepositReserves } from '../systems/deposits';
import {
  BASE_SHIELD_ID,
  BASE_TURRET_ID,
  type BaseDefenseCombatInput,
} from '../systems/baseDefenseStatus';

/**
 * Состояния клетки со зданием — ровно те, что FactoryGrid умеет рисовать. Новое состояние
 * на карте — новая строка здесь, иначе на витрине его не увидеть.
 */
export type ShowcaseStatus =
  | 'normal'
  | 'disabled'
  | 'build'
  | 'upgrade'
  | 'ruined'
  | 'unpowered'
  | 'starved'
  | 'logistics'
  | 'highlighted'
  | 'selected'
  | 'level'
  | 'evolution';

export const SHOWCASE_STATUS_LABELS: Record<ShowcaseStatus, string> = {
  normal: 'Работает',
  disabled: 'Отключено',
  build: 'Строится',
  upgrade: 'Улучшается',
  ruined: 'Разрушено (жила выработана)',
  unpowered: 'Без питания',
  starved: 'Пусто на входе',
  logistics: 'Штраф логистики',
  highlighted: 'Подсветка',
  selected: 'Массовое выделение',
  level: 'Уровень 25',
  evolution: 'Эволюция 3',
};

/** Бой базы: турели и щит подсвечиваются только во время волны, и по-разному. */
export type ShowcaseDefenseMode = 'calm' | 'defended' | 'strained';

export const SHOWCASE_DEFENSE_LABELS: Record<ShowcaseDefenseMode, string> = {
  calm: 'Тихо',
  defended: 'Волна: оборона держит',
  strained: 'Волна: турели без энергии, щит пробит',
};

/** Что витрине нужно знать о здании. Полный Building не нужен — и тест проще собрать. */
export interface ShowcaseBuildingInput {
  id: string;
  production?: Partial<Record<string, unknown>>;
  consumption?: Partial<Record<string, unknown>>;
  powerGridRadius?: number;
  logisticsRadius?: number;
}

/** Что стоит на клетке витрины — для плашки, по клику. */
export interface ShowcaseCell {
  kind: 'building' | 'deposit' | 'base';
  /** id здания, тип жилы или 'base'. */
  id: string;
  /** Подпись состояния: «Отключено», «Остаток 50 %», «Уровень 500». */
  status: string;
  /**
   * Запрошенное состояние, которого у этого здания не бывает (руина у не-добытчика, штраф
   * логистики у склада). Клетка тогда рисуется обычной, а плашка объясняет почему — иначе
   * «сломанная» витрина выглядела бы как баг рендера.
   */
  unsupported?: string;
}

export interface ShowcaseTitle {
  y: number;
  text: string;
}

export interface ShowcaseGrid {
  width: number;
  height: number;
  basePos: GridCoord;
  tiles: Record<string, string>;
  deposits: Record<string, DepositType>;
  depositReserves: DepositReserves;
  tileLevels: Record<string, number>;
  tileEvolutionLevels: Record<string, number>;
  tileDisabled: Record<string, boolean>;
  tileJobs: Record<string, TileJob>;
  buffers: Record<string, Record<string, string>>;
  /** Запитанные клетки: в игре это радиус станций, здесь — все, кроме клетки «без питания». */
  powered: Record<string, true>;
  /** Логистическая эффективность по клеткам; нет ключа — 1 (без штрафа). */
  logistics: Record<string, number>;
  highlighted: Record<string, true>;
  massSelected: string[];
  cells: Record<string, ShowcaseCell>;
  titles: ShowcaseTitle[];
}

export interface BuildShowcaseOptions {
  buildings: readonly ShowcaseBuildingInput[];
  deposits: readonly DepositType[];
  /** В каком состоянии показать весь каталог (переключатель на плашке). */
  catalogStatus: ShowcaseStatus;
  /** id зданий, у которых есть эволюция: для строки «эволюция» берём такое, если найдётся. */
  evolutionIds?: readonly string[];
  now: number;
}

/** Ширина витрины. 16 колонок: жилы (10) и строка состояний (11) помещаются в один ряд. */
export const SHOWCASE_WIDTH = 16;

/*
 * Длительность работы на витрине. Прогресс считается от абсолютного времени (jobProgress),
 * и обычная стройка на витрине доехала бы до конца за минуты. С такой длительностью дуга
 * стоит на месте: за час сдвигается на 4e-6.
 */
const FROZEN_JOB_MS = 1e12;
const BUILD_PROGRESS = 0.35;
const UPGRADE_PROGRESS = 0.7;

/** Остатки жил в секции месторождений: полная, половина, почти пустая, выработанная. */
export const SHOWCASE_DEPOSIT_RATIOS = [1, 0.5, 0.1, 0] as const;
const RESERVE_TOTAL = 1000;

/** Уровни в строке бейджей: 1 (белый), 2 (зелёный) и ширина под одну, две и три цифры. */
export const SHOWCASE_LEVELS = [1, 2, 10, 99, 500] as const;
const CATALOG_LEVEL = 25;
const EVOLUTION_TIERS = [1, 2, 3] as const;

/*
 * Штраф логистики на витрине — 40 %. В игре он растёт с расстоянием до базы; здесь важно
 * только, что он есть: жёлтая рамка, «-40%» в углу и жёлтая полоса эффективности.
 */
const LOGISTICS_PENALTY = 0.6;

/*
 * Запас во входном буфере «сытого» здания. Полоса эффективности краснеет, если во входе
 * меньше секунды работы (flowMap.isInputStarved), и на витрине все здания стали бы красными.
 */
const FULL_BUFFER = '1e12';

const keyOf = (x: number, y: number) => `${x},${y}`;

/** Входы здания, кроме энергии: только они делают полосу красной «пусто на входе». */
function materialInputs(b: ShowcaseBuildingInput): string[] {
  return Object.keys(b.consumption ?? {}).filter((res) => res !== 'energy');
}

const isPowerSource = (b: ShowcaseBuildingInput) => (b.powerGridRadius ?? 0) > 0;
const isLogisticsHub = (b: ShowcaseBuildingInput) => (b.logisticsRadius ?? 0) > 0;

/**
 * Представитель для строки состояний: обычный цех — со входами, выходом, не станция и не
 * склад. На нём видно всё, включая «пусто на входе» и штраф логистики.
 */
function pickRepresentative(buildings: readonly ShowcaseBuildingInput[]): ShowcaseBuildingInput | null {
  return (
    buildings.find(
      (b) =>
        materialInputs(b).length > 0 &&
        Object.keys(b.production ?? {}).length > 0 &&
        !isPowerSource(b) &&
        !isLogisticsHub(b) &&
        !requiredDepositForBuilding(b.id),
    ) ??
    buildings[0] ??
    null
  );
}

interface TileSpec {
  status: ShowcaseStatus;
  level?: number;
  evolution?: number;
}

/**
 * Витрина: жилы во всех остатках, строка состояний здания, уровни и эволюция, оборона с
 * базой — и весь каталог зданий рядами в выбранном состоянии.
 */
export function buildShowcaseGrid(opts: BuildShowcaseOptions): ShowcaseGrid {
  const { buildings, deposits, catalogStatus, now } = opts;
  const byId = new Map(buildings.map((b) => [b.id, b]));

  const g: Omit<ShowcaseGrid, 'width' | 'height' | 'basePos'> = {
    tiles: {},
    deposits: {},
    depositReserves: {},
    tileLevels: {},
    tileEvolutionLevels: {},
    tileDisabled: {},
    tileJobs: {},
    buffers: {},
    powered: {},
    logistics: {},
    highlighted: {},
    massSelected: [],
    cells: {},
    titles: [],
  };

  const job = (kind: TileJob['kind'], buildingId: string, progress: number): TileJob => ({
    kind,
    buildingId,
    startedAt: now - progress * FROZEN_JOB_MS,
    duration: FROZEN_JOB_MS,
    ...(kind === 'upgrade' ? { targetLevel: 2 } : {}),
  });

  /**
   * Поставить здание в заданном состоянии. Возвращает подпись, которую увидит плашка.
   * Каждое состояние выставляется тем же полем сетки, по которому его рисует FactoryGrid.
   */
  const place = (x: number, y: number, b: ShowcaseBuildingInput, spec: TileSpec) => {
    const k = keyOf(x, y);
    g.tiles[k] = b.id;

    // Добытчик стоит на своей жиле, как в игре: без неё его не поставить.
    const dep = requiredDepositForBuilding(b.id);
    if (dep) g.deposits[k] = dep;

    const inputs = materialInputs(b);
    if (inputs.length > 0) {
      g.buffers[k] = Object.fromEntries(inputs.map((res) => [res, FULL_BUFFER]));
    }
    g.powered[k] = true;

    let label = SHOWCASE_STATUS_LABELS[spec.status];
    let unsupported: string | undefined;
    const refuse = (why: string) => {
      unsupported = `${SHOWCASE_STATUS_LABELS[spec.status]}: ${why}`;
      label = SHOWCASE_STATUS_LABELS.normal;
    };

    switch (spec.status) {
      case 'normal':
        break;
      case 'disabled':
        g.tileDisabled[k] = true;
        break;
      case 'build':
        g.tileJobs[k] = job('build', b.id, BUILD_PROGRESS);
        label = `Строится, ${Math.round(BUILD_PROGRESS * 100)} %`;
        break;
      case 'upgrade':
        g.tileJobs[k] = job('upgrade', b.id, UPGRADE_PROGRESS);
        label = `Улучшается до ур. 2, ${Math.round(UPGRADE_PROGRESS * 100)} %`;
        break;
      case 'ruined':
        if (dep) g.depositReserves[k] = { left: '0', total: String(RESERVE_TOTAL) };
        else refuse('бывает только у добытчика на жиле');
        break;
      case 'unpowered':
        if (!isPowerSource(b)) delete g.powered[k];
        else refuse('станция питает себя сама');
        break;
      case 'starved':
        if (inputs.length > 0) delete g.buffers[k];
        else refuse('у здания нет входов, кроме энергии');
        break;
      case 'logistics':
        // Те же исключения, что на карте: добытчики, сами узлы и здания, которым нечего везти.
        if (!describeBuilding(b).delivers) refuse('штраф режет только выпуск ресурсов, а его у здания нет');
        else if (!dep && !isLogisticsHub(b)) g.logistics[k] = LOGISTICS_PENALTY;
        else refuse(dep ? 'добытчики штрафа не получают' : 'логистический узел штрафа не получает');
        break;
      case 'highlighted':
        g.highlighted[k] = true;
        break;
      case 'selected':
        g.massSelected.push(k);
        break;
      case 'level': {
        const level = spec.level ?? CATALOG_LEVEL;
        g.tileLevels[k] = level;
        label = `Уровень ${level}`;
        break;
      }
      case 'evolution': {
        const tier = spec.evolution ?? EVOLUTION_TIERS[EVOLUTION_TIERS.length - 1];
        g.tileEvolutionLevels[k] = tier;
        label = `Эволюция ${tier}`;
        break;
      }
    }

    g.cells[k] = { kind: 'building', id: b.id, status: label, ...(unsupported ? { unsupported } : {}) };
  };

  let y = 0;
  const title = (text: string) => {
    g.titles.push({ y, text });
    y++;
  };

  // ─── Месторождения: столбец — тип, строка — остаток ─────────────────────────
  title('Месторождения: полные, 50 %, 10 %, выработанные');
  for (const ratio of SHOWCASE_DEPOSIT_RATIOS) {
    deposits.forEach((dep, x) => {
      const k = keyOf(x, y);
      g.deposits[k] = dep;
      // Полная жила — без записи запаса, как свежая клетка старого сейва (depositRatio = 1).
      if (ratio < 1) {
        g.depositReserves[k] = { left: String(RESERVE_TOTAL * ratio), total: String(RESERVE_TOTAL) };
      }
      g.cells[k] = {
        kind: 'deposit',
        id: dep,
        status: ratio === 0 ? 'Выработана' : `Остаток ${Math.round(ratio * 100)} %`,
      };
    });
    y++;
  }

  // ─── Состояния одного и того же здания ──────────────────────────────────────
  const rep = pickRepresentative(buildings);
  const extractor = buildings.find((b) => requiredDepositForBuilding(b.id));
  if (rep) {
    title('Состояния здания');
    const states: ShowcaseStatus[] = [
      'normal',
      'disabled',
      'build',
      'upgrade',
      'unpowered',
      'starved',
      'logistics',
      'highlighted',
      'selected',
    ];
    states.forEach((status, x) => place(x, y, rep, { status }));
    if (extractor) {
      place(states.length, y, extractor, { status: 'normal' });
      place(states.length + 1, y, extractor, { status: 'ruined' });
    }
    y++;

    // ─── Уровни и эволюция ────────────────────────────────────────────────────
    title('Уровни и эволюция');
    SHOWCASE_LEVELS.forEach((level, x) => place(x, y, rep, { status: 'level', level }));
    const evolving = opts.evolutionIds?.map((id) => byId.get(id)).find(Boolean) ?? rep;
    EVOLUTION_TIERS.forEach((tier, i) =>
      place(SHOWCASE_LEVELS.length + 1 + i, y, evolving, { status: 'evolution', evolution: tier }),
    );
    y++;
  }

  // ─── Оборона и база ─────────────────────────────────────────────────────────
  title('База и оборона: режим боя — на плашке');
  const basePos = { x: 0, y };
  g.cells[keyOf(0, y)] = { kind: 'base', id: 'base', status: 'Ядро базы' };
  const turret = byId.get(BASE_TURRET_ID);
  const shield = byId.get(BASE_SHIELD_ID);
  let dx = 1;
  // Выключенная и недостроенная оборона в бою не участвует — и не подсвечивается.
  if (turret) {
    place(dx++, y, turret, { status: 'normal' });
    place(dx++, y, turret, { status: 'disabled' });
  }
  if (shield) {
    place(dx++, y, shield, { status: 'normal' });
    place(dx++, y, shield, { status: 'build' });
  }
  y++;

  // ─── Весь каталог в выбранном состоянии ─────────────────────────────────────
  title(`Все здания (${buildings.length}): ${SHOWCASE_STATUS_LABELS[catalogStatus].toLowerCase()}`);
  buildings.forEach((b, i) => {
    place(i % SHOWCASE_WIDTH, y + Math.floor(i / SHOWCASE_WIDTH), b, { status: catalogStatus });
  });
  y += Math.ceil(buildings.length / SHOWCASE_WIDTH);

  // Пустая строка снизу: без неё нижний ряд прижат к краю поля.
  const height = y + 1;
  const width = Math.max(SHOWCASE_WIDTH, deposits.length);

  return { width, height, basePos, ...g };
}

/**
 * Бой для витрины. Подсветку обороны FactoryGrid считает через computeBaseDefenseStatus, и
 * витрина кормит ту же функцию выдуманным боем — иначе на ней была бы своя трактовка
 * «турели без энергии» и «щит пробит», отличная от карты.
 */
export function showcaseCombatInput(mode: ShowcaseDefenseMode): BaseDefenseCombatInput {
  const wave = mode !== 'calm';
  return {
    baseHp: D(mode === 'strained' ? 400 : 1000),
    baseMaxHp: D(1000),
    shieldHp: D(mode === 'strained' ? 0 : 600),
    shieldMaxHp: D(1000),
    // Содержимое врагов функции не нужно — только их наличие.
    enemies: wave ? [{}] : [],
    // Волна «не кончается»: иначе подсветка погасла бы, пока админ разглядывает иконку.
    waveEndsAt: wave ? Number.MAX_SAFE_INTEGER : 0,
    defenseFireRatio: D(mode === 'defended' ? 1 : 0),
    baseDamageTakenPerSecond: D(mode === 'strained' ? 5 : 0),
  };
}
