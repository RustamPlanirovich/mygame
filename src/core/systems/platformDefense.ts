/**
 * ОБОРОНА ОРБИТАЛЬНОЙ ПЛАТФОРМЫ (bigplan.md, пункт 46).
 *
 * ЧТО БЫЛО СЛОМАНО. Оборона базы и оборона платформы были склеены не тем концом.
 *
 *   • Бой базы считал турели и щиты по СЧЁТЧИКУ КАТАЛОГА (`state.buildings[].count`), а этот
 *     счётчик растёт и когда здание ставят на платформу: турель, стоящая на орбите в другой
 *     галактике, стреляла по волне у главной базы и тратила её энергию. Платформа при этом
 *     оставалась в космосе без единого ствола.
 *   • Оборона самой платформы жила в `platform.combat.turretCount`, который заполняло
 *     действие `updatePlatformDefenses` — а его никто никогда не вызывал. Считало оно
 *     `platform.buildings`, куда постройка на платформе тоже ничего не пишет. То есть
 *     `turretCount` был вечным нулём: «Защитная Турель» на платформе не стреляла никогда,
 *     а панель платформ честно показывала «Турели: 0» рядом с построенными турелями.
 *
 * КАК СТАЛО. Считаем от СЕТКИ, а не от глобального счётчика: обороняет только то, что
 * реально стоит на этой платформе. Ровно тем же способом теперь считается и оборона базы
 * (`baseDefenseStatus.countBaseDefense`) — одно правило на обе стороны.
 *
 * ХАРАКТЕРИСТИКИ БЕРУТСЯ ИЗ КАТАЛОГА (`combat.dps`, `defense.shieldRegenPerSecond`), а не из
 * магических чисел в тике: там стояло «10 DPS за турель», из-за чего Mk.II приходилось
 * подпирать костылём «считается за две». Каталог уже описывает 25 и 60 DPS — этому и верим.
 *
 * УРОВЕНЬ КЛЕТКИ НА БОЙ НЕ ВЛИЯЕТ: на базе турель тоже стреляет паспортным DPS независимо от
 * уровня. Одно правило на две сетки дороже, чем лишний множитель.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import type { Building, TechnologyId } from '../gameTypes';
import { getTechnologyForBuilding } from '../constants/technologies';
import { balanceNumber } from '../tuning/balance';
import { subscribeTuning } from '../tuning/tuning';

/** Турели платформы. Обычная `turret_mk1` — здание БАЗЫ, платформу оно не защищает. */
export const PLATFORM_TURRET_IDS = ['defense_turret_mk1', 'defense_turret_mk2'] as const;
export const PLATFORM_SHIELD_IDS = ['shield_generator_mk1', 'shield_generator_mk2'] as const;
export const PLATFORM_RADAR_IDS = ['radar_station_mk1'] as const;
/**
 * Бронепластины (bigplan 52). Раньше их не читала ни одна строка кода: здание ставилось,
 * стоило 20 000 кредитов и не делало ничего. Теперь каждая пластина гасит долю урона.
 */
export const PLATFORM_ARMOR_IDS = ['armor_plating_mk1'] as const;

/**
 * ПЛАТФОРМА — ТОЛЬКО КОГДА ЕЁ ЕСТЬ ЧЕМ ЗАЩИТИТЬ (bigplan 58).
 *
 * Глава 5 открывает платформы с первой минуты забега, а турель платформы — 4-я эра, после
 * престижа это часы исследований. Платформа строилась за кредиты и влияние, первая волна шла
 * через 2 минуты, и без единого ствола она гибла за 3–6 минут вместе со зданиями и складом.
 * Отсрочка волны, как у базы (FIRST_WAVE_DELAY_SECONDS), тут не спасает: до турели не минуты,
 * а часы. Поэтому платформу можно строить, только когда открыта хоть одна турель платформы.
 *
 * Технология берётся из дерева по самой турели, а не выписана строкой: переедет турель в
 * другую технологию — замок поедет за ней. Щит и бронепластины в счёт не идут: врагов они не
 * убивают, а без урона волна не кончается.
 *
 * @returns технология, которой не хватает, или null — строить можно.
 */
export function platformBuildLock(researched: Partial<Record<TechnologyId, boolean>>): TechnologyId | null {
  let missing: TechnologyId | null = null;
  for (const id of PLATFORM_TURRET_IDS) {
    const tech = getTechnologyForBuilding(id);
    if (!tech || researched[tech.id]) return null;
    // Первая в списке — Mk.I: именно её технологию и стоит назвать игроку.
    missing ??= tech.id;
  }
  return missing;
}

/**
 * Щит платформы восстанавливается и без генераторов — так было до вынесения правил сюда,
 * и снимать этот запас «заодно» значит менять баланс молча.
 */
const PLATFORM_BASE_SHIELD_REGEN_PARAM = balanceNumber({
  key: 'platform.base_shield_regen',
  group: 'Платформы',
  section: 'Оборона',
  label: 'Восстановление щита платформы без генераторов',
  unit: '/с',
  default: 5,
  min: 0,
  max: 1e6,
  step: 0.5,
});
/*
 * ЗАПАС ЩИТА (аудит 12.2026, п. 150). Каталог обещает генератору «+500 HP» и «+1500 HP», но
 * складывалась только его регенерация: запас платформы оставался стартовым, сколько
 * генераторов ни ставь. Теперь запас каждый шаг считается заново от сетки — как и остальная
 * оборона: снесённый или выключенный генератор уносит свою долю сразу.
 */
const PLATFORM_BASE_SHIELD_PARAM = balanceNumber({
  key: 'platform.base_shield',
  group: 'Платформы',
  section: 'Оборона',
  label: 'Запас щита платформы без генераторов',
  unit: 'ед.',
  default: 500,
  min: 0,
  max: 1e12,
  step: 50,
});
const PLATFORM_SHIELD_PER_DEFENSE_LEVEL_PARAM = balanceNumber({
  key: 'platform.shield_per_defense_level',
  group: 'Платформы',
  section: 'Оборона',
  label: 'Рост собственного щита за уровень «Защиты»',
  hint: '1.5 — каждый уровень умножает щит в полтора раза; щит генераторов не умножается',
  default: 1.5,
  min: 1,
  max: 10,
  step: 0.05,
});

/** Запас щита платформы: свой, растущий с улучшением «Защита», плюс щиты генераторов. */
export function platformShieldMax(defenseLevel: number, generatorsShield: Decimal = D(0)): Decimal {
  return D(PLATFORM_BASE_SHIELD_PARAM.get())
    .mul(PLATFORM_SHIELD_PER_DEFENSE_LEVEL_PARAM.get() ** Math.max(0, defenseLevel))
    .add(generatorsShield);
}

/*
 * Улучшение «Защита» всегда писало платформе «реген щита ×1.3», карточка его показывала, а бой брал
 * константу: пятнадцатый уровень восстанавливал щит теми же пятью единицами (аудит 12.2026, п. 149).
 */
const PLATFORM_REGEN_PER_DEFENSE_LEVEL_PARAM = balanceNumber({
  key: 'platform.regen_per_defense_level',
  group: 'Платформы',
  section: 'Оборона',
  label: 'Рост собственного восстановления щита за уровень «Защиты»',
  hint: '1.3 — каждый уровень умножает его в 1.3 раза; восстановление от генераторов не умножается',
  default: 1.3,
  min: 1,
  max: 10,
  step: 0.05,
});

/*
 * РАДАР — НАВЕДЕНИЕ, А НЕ ДАЛЬНОСТЬ (bigplan 52). Радар раньше «расширял зону турелей», но
 * бой платформы дальности не знает: урон считается суммой DPS без координат. Число писалось в
 * `combat.radarRange` и не читалось никем. На базе у радара уже был настоящий эффект —
 * «наведение: +25 % урона турели за радар, до двух» (proximityRules.ts), — его и перенесли
 * сюда. Платформа мала, поэтому радиуса нет: радар наводит все турели платформы.
 */
const PLATFORM_RADAR_DPS_BONUS_PARAM = balanceNumber({
  key: 'platform.radar_dps_bonus',
  group: 'Платформы',
  section: 'Оборона',
  label: 'Прибавка радара к урону турелей',
  hint: '0.25 — +25 % за каждый радар',
  default: 0.25,
  min: 0,
  max: 5,
  step: 0.05,
});
const PLATFORM_RADAR_MAX_STACK_PARAM = balanceNumber({
  key: 'platform.radar_max_stack',
  group: 'Платформы',
  section: 'Оборона',
  label: 'Сколько радаров складываются',
  hint: 'Остальные радары на платформе урон не прибавляют',
  default: 2,
  min: 0,
  max: 20,
  int: true,
});
const PLATFORM_ARMOR_PLATING_REDUCTION_PARAM = balanceNumber({
  key: 'platform.armor_plating_reduction',
  group: 'Платформы',
  section: 'Оборона',
  label: 'Снижение урона от бронепластины',
  hint: '0.3 — каждая пластина гасит 30 % оставшегося урона: две — 51 %, три — 66 %',
  default: 0.3,
  min: 0,
  // Единица сделала бы платформу неуязвимой одной пластиной.
  max: 0.9,
  step: 0.05,
});
const PLATFORM_ARMOR_ABSORB_PARAM = balanceNumber({
  key: 'platform.armor_absorb',
  group: 'Платформы',
  section: 'Оборона',
  label: 'Доля урона, которую гасит броня',
  hint: '0.5 — половину; меньше нуля и больше единицы не бывает',
  default: 0.5,
  // Ноль недопустим: на него делится запас брони при оценке живучести.
  min: 0.05,
  max: 1,
  step: 0.05,
});

/*
 * Экспорт остаётся числом — им сверяются тесты, и так же его прочтёт любая панель. `let` с
 * подпиской, а не `const`: живая привязка ESM доносит правку без переписывания читателей,
 * а замороженная копия показывала бы значение из кода. Функции ниже читают параметры сами.
 */
export let PLATFORM_BASE_SHIELD_REGEN = PLATFORM_BASE_SHIELD_REGEN_PARAM.get();

/**
 * Броня гасит 50% урона, но списывается со своего запаса (см. боевой блок тика). Значит по
 * корпусу броня «стоит» вдвое больше очков, чем в ней написано.
 */
export let PLATFORM_ARMOR_ABSORB = PLATFORM_ARMOR_ABSORB_PARAM.get();

subscribeTuning(() => {
  PLATFORM_BASE_SHIELD_REGEN = PLATFORM_BASE_SHIELD_REGEN_PARAM.get();
  PLATFORM_ARMOR_ABSORB = PLATFORM_ARMOR_ABSORB_PARAM.get();
});

/** Урон врага, у которого в сейве не оказалось dps, — тот же дефолт, что и в тике. */
const ENEMY_FALLBACK_DPS = 10;

export interface PlatformDefenseInput {
  /** Клетки платформы: `"x,y"` → id здания. */
  tiles: Record<string, string>;
  /** Идущие работы: строящаяся турель не стреляет — как и на базе. */
  tileJobs?: Record<string, unknown>;
  /** Выключенные вручную клетки. */
  tileDisabled?: Record<string, boolean>;
  /** Каталог зданий по id (общий для базы и платформ). */
  buildingsById: Map<string, Building>;
  /** Уровень улучшения «Защита»: от него растёт собственное восстановление щита. */
  defenseLevel?: number;
  /**
   * Военные политики — `aggregatePolicyEffects().specials`. «Укрепление обороны» обещает платформам
   * вдвое больше прочности и урона, а действовало только на турели и щиты базы (аудит 12.2026,
   * п. 164). `defense` умножает урон турелей и делит урон по платформе, `damage` — только урон.
   */
  policy?: { damage: number; defense: number };
}

export interface PlatformDefenseLoadout {
  /** Сколько турелей реально стоит на платформе (Mk.I и Mk.II — каждая по одной). */
  turretCount: number;
  /** Суммарный DPS турелей платформы — уже с наведением радаров и военными политиками. */
  turretDps: Decimal;
  radarCount: number;
  /** Множитель урона турелей от радаров: 1 без радара. */
  radarDpsMultiplier: number;
  armorCount: number;
  /** Какая доля урона врагов доходит до платформы: 1 без бронепластин и политик. */
  damageTakenMultiplier: number;
  shieldCount: number;
  /** Сколько HP щита добавляют генераторы — слагаемое platformShieldMax. */
  shieldMaxHp: Decimal;
  /** Регенерация щита в секунду: своя (растёт с «Защитой») + вклад генераторов. */
  shieldRegenPerSecond: Decimal;
}

const ZERO = D(0);

export function emptyPlatformDefense(defenseLevel = 0): PlatformDefenseLoadout {
  return {
    turretCount: 0,
    turretDps: ZERO,
    radarCount: 0,
    radarDpsMultiplier: 1,
    armorCount: 0,
    damageTakenMultiplier: 1,
    shieldCount: 0,
    shieldMaxHp: ZERO,
    shieldRegenPerSecond: D(
      PLATFORM_BASE_SHIELD_REGEN_PARAM.get() * PLATFORM_REGEN_PER_DEFENSE_LEVEL_PARAM.get() ** Math.max(0, defenseLevel),
    ),
  };
}

const isTurret = (id: string) => (PLATFORM_TURRET_IDS as readonly string[]).includes(id);
const isShield = (id: string) => (PLATFORM_SHIELD_IDS as readonly string[]).includes(id);
const isRadar = (id: string) => (PLATFORM_RADAR_IDS as readonly string[]).includes(id);
const isArmor = (id: string) => (PLATFORM_ARMOR_IDS as readonly string[]).includes(id);

/** Что из построенного на платформе реально участвует в бою. */
export function computePlatformDefense(input: PlatformDefenseInput): PlatformDefenseLoadout {
  const { tiles, tileJobs, tileDisabled, buildingsById, policy } = input;
  const out = emptyPlatformDefense(input.defenseLevel);

  for (const key in tiles) {
    const id = tiles[key];
    // Недостроенная и выключенная турель в бою не участвует: подсветка на сетке обещает
    // ровно это, и расхождение между картинкой и симуляцией дороже пары стволов.
    if (tileJobs?.[key]) continue;
    if (tileDisabled?.[key]) continue;

    if (isTurret(id)) {
      out.turretCount++;
      const dps = buildingsById.get(id)?.combat?.dps;
      if (dps) out.turretDps = out.turretDps.add(dps);
      continue;
    }

    if (isShield(id)) {
      out.shieldCount++;
      const shield = buildingsById.get(id)?.defense;
      if (shield?.shieldRegenPerSecond) {
        out.shieldRegenPerSecond = out.shieldRegenPerSecond.add(shield.shieldRegenPerSecond);
      }
      if (shield?.shieldMaxHp) out.shieldMaxHp = out.shieldMaxHp.add(shield.shieldMaxHp);
      continue;
    }

    if (isRadar(id)) {
      out.radarCount++;
      continue;
    }

    if (isArmor(id)) out.armorCount++;
  }

  const guided = Math.min(out.radarCount, PLATFORM_RADAR_MAX_STACK_PARAM.get());
  out.radarDpsMultiplier = 1 + PLATFORM_RADAR_DPS_BONUS_PARAM.get() * guided;
  if (out.radarDpsMultiplier !== 1) out.turretDps = out.turretDps.mul(out.radarDpsMultiplier);

  // Пластины складываются умножением: каждая гасит долю того, что прошло сквозь предыдущие.
  // Сложение долей дошло бы до 100 % на четвёртой пластине.
  out.damageTakenMultiplier = (1 - PLATFORM_ARMOR_PLATING_REDUCTION_PARAM.get()) ** out.armorCount;

  if (policy) {
    const firepower = policy.damage * policy.defense;
    if (firepower !== 1) out.turretDps = out.turretDps.mul(firepower);
    // Прочность ×2 — это вдвое меньше урона по щиту, броне и корпусу: запас платформы политика не
    // меняет, поэтому её отмена не срезает ни корпус, ни щит.
    if (policy.defense > 0) out.damageTakenMultiplier /= policy.defense;
  }

  return out;
}

export interface PlatformHull {
  shieldHp: Decimal;
  armor: Decimal;
  hp: Decimal;
}

/**
 * Урон по платформе: сначала щит, потом броня, потом корпус.
 *
 * Раньше тик держал долю брони константой 0.5, хотя в редакторе есть параметр `platform.armor_absorb`: правка
 * меняла оценку живучести на плашке, а сам бой шёл по-старому.
 *
 * `damageTakenMultiplier` — бронепластины (computePlatformDefense): режут урон ДО щита, как
 * корпус, который пробить труднее. Броня-запас (`armor`) — отдельная вещь: её дают улучшения
 * платформы, и она расходуется.
 */
export function applyPlatformDamage(
  hull: PlatformHull,
  rawDamage: Decimal,
  damageTakenMultiplier = 1,
): PlatformHull {
  let shieldHp = hull.shieldHp;
  let armor = hull.armor;
  let hp = hull.hp;

  let remaining = damageTakenMultiplier === 1 ? rawDamage : rawDamage.mul(damageTakenMultiplier);

  if (remaining.gt(0) && shieldHp.gt(0)) {
    if (remaining.gte(shieldHp)) {
      remaining = remaining.sub(shieldHp);
      shieldHp = ZERO;
    } else {
      shieldHp = shieldHp.sub(remaining);
      remaining = ZERO;
    }
  }

  // Броня принимает удар со скидкой: списывается `absorb` от урона, поэтому по корпусу она
  // «стоит» 1/absorb своих очков.
  if (remaining.gt(0) && armor.gt(0)) {
    const absorb = PLATFORM_ARMOR_ABSORB_PARAM.get();
    const armorLoss = remaining.mul(absorb);
    if (armorLoss.gte(armor)) {
      remaining = remaining.sub(armor.div(absorb));
      armor = ZERO;
    } else {
      armor = armor.sub(armorLoss);
      remaining = ZERO;
    }
  }

  if (remaining.gt(0)) hp = hp.sub(remaining).max(ZERO);

  return { shieldHp, armor, hp };
}

/**
 * Суммарный урон обороны платформы в секунду.
 *
 * ТУРЕЛИ ЖИВУТ НА ЭНЕРГИИ ПЛАТФОРМЫ, КОРАБЛИ — НЕТ. Расход турелей и щитов в энергобалансе
 * платформы уже учитывается (`computeEnergyBalance(waveActive)`), но до сих пор ни на что не
 * влиял: турель без единого ватта стреляла бы в полную силу. На базе правило ровно обратное —
 * «нет энергии, турели молчат», и расхождение между двумя сетками игроку объяснить нечем.
 * Приписанный флот от платформенной энергосети не зависит: у кораблей свои реакторы.
 */
export function platformDefenseDps(
  loadout: PlatformDefenseLoadout,
  energyEfficiency: number,
  shipDps: Decimal = ZERO,
): Decimal {
  const ratio = Number.isFinite(energyEfficiency) ? Math.max(0, Math.min(1, energyEfficiency)) : 0;
  return loadout.turretDps.mul(ratio).add(shipDps);
}

/** Насколько всё плохо у платформы прямо сейчас. */
export type PlatformThreatLevel =
  /** Корпус на нуле — платформа уничтожена. */
  | 'destroyed'
  /** Врагов нет. */
  | 'calm'
  /** Враги есть, а стрелять нечем: платформа умрёт наверняка. */
  | 'undefended'
  /** Оборона стреляет, но не успевает: платформа теряет корпус быстрее, чем чистит волну. */
  | 'losing'
  /** Оборона успевает добить волну раньше, чем платформа развалится. */
  | 'holding';

export interface PlatformThreatInput {
  hp: Decimal;
  maxHp: Decimal;
  armor: Decimal;
  shieldHp: Decimal;
  /** Враги у платформы: нужны только запас HP и урон. */
  enemies: readonly { hp: Decimal; dps?: Decimal }[];
  /** Суммарный DPS обороны: турели платформы + приписанные корабли. */
  defenseDps: Decimal;
  /** Бронепластины: какая доля урона врагов доходит до платформы. 1 — пластин нет. */
  damageTakenMultiplier?: number;
  /** Когда придёт следующая волна (timestamp). */
  nextWaveAt?: number;
  now: number;
}

export interface PlatformThreat {
  level: PlatformThreatLevel;
  underAttack: boolean;
  enemies: number;
  /** Урон врагов в секунду, дошедший до платформы (после бронепластин). */
  incomingDps: Decimal;
  defenseDps: Decimal;
  /** Сколько урона платформа выдержит: щит + броня×2 + корпус. */
  effectiveHp: Decimal;
  /** Корпус, 0..1. */
  hullRatio: number;
  /**
   * Секунд до разрушения при ТЕКУЩЕМ уроне; null — если урона нет.
   *
   * Оценка сознательно пессимистичная: враги, которых добивает оборона, перестают стрелять,
   * поэтому реально платформа проживёт дольше. Занижать срок безопаснее, чем завышать: игрок
   * должен успеть прислать флот, а не узнать, что «на самом деле было меньше».
   */
  secondsToDestruction: number | null;
  /** Секунд до зачистки волны обороной; null — если оборона не стреляет. */
  secondsToClear: number | null;
  /** Секунд до следующей волны; 0 — если волна уже идёт или срок неизвестен. */
  secondsToNextWave: number;
}

const toSeconds = (amount: Decimal, perSecond: Decimal): number | null => {
  if (perSecond.lte(0)) return null;
  const v = Number(amount.div(perSecond).toString());
  if (!Number.isFinite(v)) return null;
  return Math.max(0, v);
};

export function computePlatformThreat(input: PlatformThreatInput): PlatformThreat {
  const { hp, maxHp, armor, shieldHp, enemies, defenseDps, nextWaveAt, now } = input;
  const damageTaken = input.damageTakenMultiplier ?? 1;

  // Мёртвых врагов тик не считает ни в уроне, ни в целях — здесь то же самое.
  const alive = enemies.filter((e) => e.hp.gt(0));

  let incomingDps = ZERO;
  let enemyHp = ZERO;
  for (const e of alive) {
    incomingDps = incomingDps.add(e.dps ?? D(ENEMY_FALLBACK_DPS));
    enemyHp = enemyHp.add(e.hp);
  }
  if (damageTaken !== 1) incomingDps = incomingDps.mul(damageTaken);

  const effectiveHp = shieldHp
    .max(ZERO)
    .add(armor.max(ZERO).div(PLATFORM_ARMOR_ABSORB_PARAM.get()))
    .add(hp.max(ZERO));

  const secondsToDestruction = toSeconds(effectiveHp, incomingDps);
  const secondsToClear = toSeconds(enemyHp, defenseDps);

  const hullRatio = maxHp.gt(0)
    ? Math.max(0, Math.min(1, Number(hp.div(maxHp).toString()) || 0))
    : 0;

  const holds =
    secondsToClear !== null &&
    (secondsToDestruction === null || secondsToClear < secondsToDestruction);

  let level: PlatformThreatLevel;
  if (hp.lte(0)) level = 'destroyed';
  else if (alive.length === 0 || incomingDps.lte(0)) level = 'calm';
  else if (defenseDps.lte(0)) level = 'undefended';
  else if (holds) level = 'holding';
  else level = 'losing';

  return {
    level,
    underAttack: alive.length > 0 && hp.gt(0),
    enemies: alive.length,
    incomingDps,
    defenseDps,
    effectiveHp,
    hullRatio,
    secondsToDestruction,
    secondsToClear,
    secondsToNextWave:
      alive.length === 0 && nextWaveAt && nextWaveAt > now
        ? Math.ceil((nextWaveAt - now) / 1000)
        : 0,
  };
}
