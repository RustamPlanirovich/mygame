/**
 * ЧЕМ ПОДНЯТЬ КУЛЬТУРУ И СЧАСТЬЕ (bigplan 73).
 *
 * Раздел показывал числа — уровень, проценты, шесть факторов — и ни одного ответа «что делать»: какое здание
 * поставить, знал только каталог, а что даст следующий уровень — только справка. Здесь — ответы на оба вопроса
 * и слова к каждому фактору: «Экология −8» без причины читалось как поломка.
 */
import type Decimal from 'break_eternity.js';
import type { Building, GameState } from '../gameTypes';
import type { CultureBuilding, CultureBuildingType, HappinessFactor } from '../gameTypes.culture';
import { CULTURE_BUILDINGS } from '../constants/cultureBuildings';
import { getCultureLevelByNumber, getNextCultureLevel } from '../constants/cultureLevels';
import { isBuildingDisableable } from '../constants/buildingCategories';
import { wholeNumber } from '../i18n/rewardLabel';
import { formatNumber } from '../math/format';
import { BASE_HAPPINESS, MAX_HAPPINESS, MIN_HAPPINESS, POOR_BELOW, cleanEnergyLimits, prosperityLimits, workModeLimits } from '../../utils/happinessCalculator';
import { buildingGateOf, isBuildingOpen, type BuildingAccessState } from './buildingAccess';
import { cultureBuildingsUnlockedBetween } from './cultureLevelSignal';
import type { GoalTarget } from './goalLinks';
import { canOpenSection, type SectionAccessState } from './sectionAccess';

export interface NextLevel {
  level: number;
  /** На сколько прибавится счастья к тому, что даёт нынешний уровень. */
  happiness: number;
  /** Названия зданий, которые он откроет. */
  opens: string[];
  /** Сколько культуры для него нужно всего. */
  required: Decimal;
  /** Через сколько секунд при нынешнем приходе; `null` — культура не растёт. */
  seconds: number | null;
}

/** Что даст следующий уровень и когда он будет; `null` — последний уже есть. */
export function nextCultureLevel(culture: Decimal, currentLevel: number, perSecond: Decimal): NextLevel | null {
  const next = getNextCultureLevel(currentLevel);
  if (!next) return null;
  const left = next.requiredCulture.sub(culture);
  return {
    level: next.level,
    happiness: next.happinessBonus - getCultureLevelByNumber(currentLevel).happinessBonus,
    // Из замков самих зданий, а не из списков уровня: эти списки расходятся (cultureLevelSignal.ts).
    opens: cultureBuildingsUnlockedBetween(currentLevel, next.level).map((id) => CULTURE_BUILDINGS[id as CultureBuildingType].name),
    required: next.requiredCulture,
    seconds: left.lte(0) ? 0 : perSecond.gt(0) ? left.div(perSecond).toNumber() : null,
  };
}

/** Больше этого культурные здания счастья не дают (calculateCultureBuildingsFactor). */
export const CULTURE_BUILDINGS_HAPPINESS_CAP = 50;

export interface CultureStep {
  buildingId: string;
  name: string;
  /** Ради чего ставить: это число показать первым. */
  gives: 'culture' | 'happiness';
  culturePerSecond: Decimal;
  happiness: number;
  /** Сколько уже стоит. */
  count: number;
}

/**
 * Два ответа: здание с лучшей культурой и здание с лучшим счастьем — из тех, что игрок может поставить. Парк и
 * библиотека технологий не ждут, поэтому в открытом разделе ответ есть всегда.
 */
export function cultureSteps(state: BuildingAccessState & Pick<GameState, 'buildings'>): CultureStep[] {
  const gate = buildingGateOf(state);
  const catalog = state.buildings.flatMap((building): { building: Building; culture: CultureBuilding }[] => {
    const culture = CULTURE_BUILDINGS[building.id as CultureBuildingType];
    return culture ? [{ building, culture }] : [];
  });
  type Entry = (typeof catalog)[number];
  const step = ({ building, culture }: Entry, gives: CultureStep['gives']): CultureStep => ({
    buildingId: building.id,
    name: building.name,
    gives,
    culturePerSecond: culture.culturePerSecond,
    happiness: culture.happinessBonus,
    count: building.count,
  });
  // При равной отдаче — то, что дешевле.
  const best = (entries: Entry[], value: (c: CultureBuilding) => number): Entry | undefined =>
    [...entries].sort(
      (a, b) => value(b.culture) - value(a.culture) || a.culture.creditCost.cmp(b.culture.creditCost),
    )[0];

  const open = catalog.filter(({ building }) => isBuildingOpen(building, gate));
  const forCulture = best(open.filter(({ culture }) => culture.culturePerSecond.gt(0)), (c) => c.culturePerSecond.toNumber());
  const standing = catalog.reduce((sum, { building, culture }) => sum + culture.happinessBonus * building.count, 0);
  const forHappiness =
    standing >= CULTURE_BUILDINGS_HAPPINESS_CAP
      ? undefined
      : best(
          open.filter((entry) => entry !== forCulture && entry.culture.happinessBonus > 0),
          (c) => c.happinessBonus,
        );
  return [
    ...(forCulture ? [step(forCulture, 'culture')] : []),
    ...(forHappiness ? [step(forHappiness, 'happiness')] : []),
  ];
}

export interface HappinessReason {
  id: string;
  name: string;
  value: number;
  /** Почему и до каких пор. */
  why: string;
  /** Где с этим разбираться. */
  target?: GoalTarget;
}

/** Выработка базы: сколько всего, ⚡/с, и какая доля от солнца. */
export interface SunPower {
  output: number;
  share: number;
}

/**
 * Сколько ⚡/с добавить панелями, чтобы доля перевалила за `from` (bigplan 77): прибавка растит и солнце, и всю
 * выработку. `null` — порог 100 %: панелями рядом с генератором его не достать.
 */
export function sunMissing({ output, share }: SunPower, from: number): number | null {
  if (from >= 1) return null;
  return Math.max(0, (output * (from - share)) / (1 - from));
}

const sunText = (sun: SunPower | undefined, { from, bonus }: { from: number; bonus: number }): string => {
  const missing = sun && sunMissing(sun, from);
  return missing && missing > 0
    ? `ещё +${formatNumber(Math.max(0.1, Math.ceil(missing * 10) / 10))} ⚡/с от панелей — и будет +${bonus}`
    : `больше ${Math.round(from * 100)} % — +${bonus}`;
};

/** Слова к фактору счастья: счёт ведёт happinessCalculator, пороги в пояснениях — оттуда же. */
export function happinessReason(factor: HappinessFactor, sun?: SunPower): HappinessReason {
  const base = { id: factor.id, name: factor.source, value: factor.value };
  switch (factor.id) {
    case 'culture_buildings':
      return { ...base, why: `все вместе дают не больше +${CULTURE_BUILDINGS_HAPPINESS_CAP}` };
    case 'culture_level':
      return { ...base, why: 'растёт с каждым уровнем' };
    case 'ecology':
      return {
        ...base,
        why: 'мусор на базе: перерабатывайте его или стройте парки',
        target: { to: 'ecology' },
      };
    case 'clean_energy': {
      const { some, most } = cleanEnergyLimits();
      const more = factor.value < most.bonus && most.from > some.from ? `; ${sunText(sun, most)}` : '';
      return { ...base, why: `${factor.description}${more}`, target: { to: 'section', section: 'power' } };
    }
    case 'work_overclock':
      return {
        ...base,
        why: `${factor.description}${allTail(factor.value, workModeLimits().overclock)}`,
        target: { to: 'buildings', filter: 'overclock' },
      };
    case 'work_economy':
      return {
        ...base,
        why: `${factor.description}${allTail(factor.value, workModeLimits().economy)}`,
        target: { to: 'buildings', filter: 'economy' },
      };
    case 'economy_poor':
      return { ...base, why: `на руках меньше ${wholeNumber(POOR_BELOW)} ₡, а база ничего не выпускает` };
    case 'economy_stable': {
      const { stable, rich, richBonus } = prosperityLimits();
      const more = richBonus > factor.value && rich > stable ? `; от ${wholeNumber(rich)} ₡ — +${richBonus}` : '';
      return { ...base, why: `база работает, и на счету больше ${wholeNumber(stable)} ₡${more}` };
    }
    case 'economy_prosperity':
      return { ...base, why: `база работает, и на счету больше ${wholeNumber(prosperityLimits().rich)} ₡` };
    case 'economy_debt':
      return { ...base, why: 'кредиты ушли в минус' };
    case 'warfare':
      return {
        ...base,
        name: factor.value <= -30 ? 'База повреждена' : 'Бой у базы',
        why: factor.value <= -30 ? 'до конца волны; корпус ниже 90 %' : 'до конца волны',
        target: { to: 'section', section: 'combat' },
      };
    default:
      return { ...base, why: factor.description };
  }
}

/** «; если все — −20» — пока не все: у ста процентов этот хвост повторял число рядом. */
const allTail = (value: number, limit: number): string =>
  Math.abs(value) < limit ? `; если все — ${value < 0 ? '−' : '+'}${limit}` : '';

export interface HappinessChance {
  id: 'clean_energy' | 'economy' | 'work_economy';
  name: string;
  /** Как сейчас и сколько даст. */
  text: string;
  target?: GoalTarget;
}

/**
 * Что ещё подняло бы счастье, но пока молчит (bigplan 77): строка появлялась, только когда причина уже работала, и о
 * панелях, запасе и «Экономии» знала одна справка. То, что действует, рассказывает `happinessReason`.
 */
export function happinessChances(
  state: BuildingAccessState & SectionAccessState & Pick<GameState, 'buildings' | 'grid' | 'currency'>,
  factors: readonly HappinessFactor[],
  sun: SunPower,
): HappinessChance[] {
  const has = (...ids: string[]) => factors.some((factor) => ids.includes(factor.id));
  const chances: HappinessChance[] = [];

  const { some, most } = cleanEnergyLimits();
  const step = some.bonus > 0 ? some : most;
  if (!has('clean_energy') && step.bonus > 0) {
    const panel = state.buildings.find((b) => b.id === SOLAR_PANEL);
    const open = panel && isBuildingOpen(panel, buildingGateOf(state));
    chances.push({
      id: 'clean_energy',
      name: 'Чистая энергия',
      text: `сейчас ${Math.floor(sun.share * 100 + 1e-9)} % от солнца; ${sunText(sun, step)}`,
      target: open ? { to: 'building', buildingId: SOLAR_PANEL } : { to: 'section', section: 'power' },
    });
  }

  const { stable, rich, stableBonus, richBonus } = prosperityLimits();
  const [from, bonus] = stableBonus > 0 ? [stable, stableBonus] : [rich, richBonus];
  if (!has('economy_stable', 'economy_prosperity') && bonus > 0) {
    const credits = state.currency.credits;
    chances.push({
      id: 'economy',
      name: 'Достаток',
      text: credits.gte(from)
        ? `кредитов хватает, но база ничего не выпускает; заработает — +${bonus}`
        : `на счету ${formatNumber(credits.max(0))} ₡, от ${wholeNumber(from)} ₡ при работающей базе — +${bonus}`,
      target: canOpenSection(state, 'market') ? { to: 'market', tab: 'spot' } : undefined,
    });
  }

  const { economy } = workModeLimits();
  const switchable = Object.values(state.grid.tiles).find(isBuildingDisableable);
  if (!has('work_economy') && economy > 0 && switchable) {
    chances.push({
      id: 'work_economy',
      name: 'Экономия',
      text: `режим в «Настройках» здания; если в нём все шахты и заводы — +${economy}`,
      target: { to: 'placed', buildingId: switchable },
    });
  }
  return chances;
}

const SOLAR_PANEL = 'solar_panel_mk1';

/** К чему счастье идёт: само оно меняется медленно, по очку за десять секунд. */
export const happinessTarget = (factors: readonly HappinessFactor[]): number =>
  Math.max(MIN_HAPPINESS, Math.min(MAX_HAPPINESS, factors.reduce((sum, factor) => sum + factor.value, BASE_HAPPINESS)));
