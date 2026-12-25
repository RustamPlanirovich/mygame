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
import { wholeNumber } from '../i18n/rewardLabel';
import { BASE_HAPPINESS, MAX_HAPPINESS, MIN_HAPPINESS, POOR_BELOW, cleanEnergyLimits, prosperityLimits, workModeLimits } from '../../utils/happinessCalculator';
import { buildingGateOf, isBuildingOpen, type BuildingAccessState } from './buildingAccess';
import { cultureBuildingsUnlockedBetween } from './cultureLevelSignal';
import type { GoalTarget } from './goalLinks';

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

/** Слова к фактору счастья: счёт ведёт happinessCalculator, пороги в пояснениях — оттуда же. */
export function happinessReason(factor: HappinessFactor): HappinessReason {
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
      const more = factor.value < most.bonus && most.from > some.from ? `; больше ${Math.round(most.from * 100)} % — +${most.bonus}` : '';
      return { ...base, why: `${factor.description}${more}`, target: { to: 'section', section: 'power' } };
    }
    case 'work_overclock':
      return { ...base, why: `${factor.description}; если все — −${workModeLimits().overclock}`, target: { to: 'buildings', filter: 'overclock' } };
    case 'work_economy':
      return { ...base, why: `${factor.description}; если все — +${workModeLimits().economy}`, target: { to: 'buildings', filter: 'economy' } };
    case 'economy_poor':
      return { ...base, why: `на руках меньше ${wholeNumber(POOR_BELOW)} ₡, а база ничего не выпускает` };
    case 'economy_stable':
      return { ...base, why: `база работает, и на счету больше ${wholeNumber(prosperityLimits().stable)} ₡` };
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

/** К чему счастье идёт: само оно меняется медленно, по очку за десять секунд. */
export const happinessTarget = (factors: readonly HappinessFactor[]): number =>
  Math.max(MIN_HAPPINESS, Math.min(MAX_HAPPINESS, factors.reduce((sum, factor) => sum + factor.value, BASE_HAPPINESS)));
