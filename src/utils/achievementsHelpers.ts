import type { Achievement, GameState } from '../core/gameTypes';
import { ACHIEVEMENTS, getAchievementById } from '../core/constants/achievements';
import { DISABLEABLE_BUILDINGS } from '../core/constants/buildingCategories';
import { formatNumber } from '../core/math/format';
import { detectDistricts, isDistrictMaxed } from '../core/math/districts';
import { BASE_TURRET_ID } from '../core/systems/baseDefenseStatus';
import { PLATFORM_TURRET_IDS } from '../core/systems/platformDefense';
import { getBuildingsWithCoordinates } from './proximityHelpers';

/**
 * Измеритель достижений: сколько игрок сделал на самом деле (аудит 12.2026, п. 195).
 *
 * Один на выдачу и на полосу прогресса. Раньше панель считала сама — по длине КАТАЛОГА зданий:
 * при двенадцати постройках «Мегаполис» показывал «125/100, 100 %», а награды не было, потому что
 * выдача честно обходила клетки. Пока формул две, они расходятся молча.
 *
 * Клетки считаются один раз за измеритель: панель спрашивает все достижения на каждой
 * перерисовке. `null` — шкалы у достижения нет ('custom' несёт готовый предикат).
 */
export function createAchievementMeter(state: GameState): (achievement: Achievement) => number | null {
  /*
   * `state.buildings` — каталог магазина (больше сотни определений, всегда целиком), а не постройки.
   * Построенное живёт в grid.tiles (клетка → id), его же обходит тик.
   */
  const placedByType: Record<string, number> = {};
  let placedTotal = 0;
  for (const buildingId of Object.values(state.grid.tiles)) {
    if (!buildingId) continue;
    placedByType[buildingId] = (placedByType[buildingId] ?? 0) + 1;
    placedTotal++;
  }
  const countPlaced = (fits: (buildingId: string) => boolean): number =>
    Object.entries(placedByType).reduce((sum, [id, count]) => (fits(id) ? sum + count : sum), 0);

  return (achievement) => {
    const { type, specificBuilding, specificResource, customCheck } = achievement.requirement;
    switch (type) {
      case 'building_count':
        return specificBuilding ? placedByType[specificBuilding] ?? 0 : placedTotal;

      case 'resource_amount':
        // Произведённое за всё время, а не запас: «Произведите» — не «накопите» (аудит 12.2026, п. 167).
        return specificResource ? state.stats.lifetimeResourcesProduced[specificResource]?.toNumber() ?? 0 : 0;

      case 'technology_count':
        return Object.values(state.research.technologies).filter(Boolean).length;

      case 'galaxy_count':
        return state.galaxies.unlockedGalaxies.length;

      case 'ship_count':
        return state.fleet.ships.length;

      case 'energy_production':
        return state.energyProduction.toNumber();

      case 'credits_earned':
        return state.currency.credits.toNumber();

      case 'synergy_buildings': {
        /*
         * Синергия у здания уже посчитана: proximityMultiplier > 1 означает, что соседи дают ему
         * бонус (см. core/math/proximity.ts). Считаем размещённые клетки, у определения которых
         * есть положительный множитель: в каталоге у здания он один общий, и по нему нельзя
         * понять, сколько таких зданий стоит.
         */
        const synergyIds = new Set(
          state.buildings.filter((b) => (b.proximityMultiplier ?? 1) > 1).map((b) => b.id),
        );
        return countPlaced((id) => synergyIds.has(id));
      }

      case 'zero_waste':
        /*
         * DISABLEABLE_BUILDINGS — ровно набор добывающих и производственных зданий (энергетика,
         * склады, оборона и лаборатории туда не входят). Здесь был захардкоженный список из семи
         * id, которых в каталоге нет. Второе условие, «без отходов», — в unmetCondition.
         */
        return countPlaced((id) => DISABLEABLE_BUILDINGS.has(id));

      case 'combat_wins':
        // Настоящий счётчик убитых врагов из тика, а не размер флота, как было когда-то.
        return state.stats.enemiesKilled;

      case 'special':
        return measureSpecial(state, customCheck || '', countPlaced);

      case 'custom':
        return null;
    }
  };
}

/**
 * Второе условие достижения, если оно не выполнено, — словами; null — выполнено или его нет.
 *
 * «Эколог» показывал полную полосу «53 / 50» и стоял в «Ближе всего» первым, а не выдавался: полоса знала только про
 * здания, про мусор — одна выдача (bigplan 73). Условий теперь тоже одно место на показ и на выдачу.
 */
export function unmetCondition(state: GameState, { requirement }: Achievement): string | null {
  if (requirement.type === 'zero_waste') {
    const { wasteAmount } = state.pollution;
    return wasteAmount.eq(0) ? null : `мусора ${formatNumber(wasteAmount)} — нужно 0`;
  }
  if (requirement.customCheck === 'perfect_districts') {
    const rest = baseDistricts(state).filter((district) => !isDistrictMaxed(district)).length;
    return rest === 0 ? null : `районов без наибольшего бонуса: ${rest} — нужно 0`;
  }
  return null;
}

/**
 * Проверяет все достижения и разблокирует те, что соответствуют условиям
 * Вызывается из игрового цикла
 */
export function checkAchievements(state: GameState): void {
  const { achievements } = state;
  const measure = createAchievementMeter(state);

  // Собираем всё выполненное за проход и выдаём одним вызовом — см. комментарий ниже.
  const unlockedNow: string[] = [];

  // Check each achievement
  ACHIEVEMENTS.forEach(achievement => {
    // Skip if already unlocked
    if (achievements.unlocked[achievement.id]) {
      return;
    }

    const { type, check } = achievement.requirement;
    // `target` is optional on the type because `custom` requirements carry their own predicate;
    // every other branch compares against a number, so default it rather than compare to
    // undefined (which is always false and would silently disable the achievement).
    const target = achievement.requirement.target ?? 0;
    let isUnlocked = false;

    switch (type) {
      case 'zero_waste':
        isUnlocked = (measure(achievement) ?? 0) >= target && unmetCondition(state, achievement) === null;
        break;

      case 'custom':
        /*
         * The 21 achievements that declare an inline predicate. Previously this case did not
         * exist and the switch had no default, so isUnlocked stayed false forever.
         *
         * The predicates read optional slices (state.repeatableResearch, state.artifacts, ...)
         * and are authored data, so a throw here must not take down the whole tick — the
         * achievement check runs inside the game loop.
         */
        if (typeof check === 'function') {
          try {
            isUnlocked = check(state) === true;
          } catch (e) {
            console.warn(`[achievements] predicate for "${achievement.id}" threw:`, e);
            isUnlocked = false;
          }
        }
        break;

      default:
        // Новый тип условия без ветки в измерителе не скомпилируется: createAchievementMeter
        // обязан вернуть число на каждый — именно так 'custom' когда-то молча выпал из выдачи.
        isUnlocked = (measure(achievement) ?? -1) >= target;
        break;
    }

    if (isUnlocked) {
      unlockedNow.push(achievement.id);
    }
  });

  /*
   * Один вызов вместо одного на достижение (bigplan.md, пункт 27).
   *
   * Раньше здесь был `state.unlockAchievement(id)` внутри forEach: каждое достижение —
   * отдельный set() стора, а `state` при этом устаревший снимок, полученный до первого set.
   * При одновременной выдаче нескольких достижений (например, после долгого оффлайна)
   * каждое следующее считало от старого состояния и перетирало предыдущие начисления.
   */
  if (unlockedNow.length > 0) {
    state.unlockAchievements(unlockedNow);
  }
}

const PLATFORM_TURRETS: ReadonlySet<string> = new Set(PLATFORM_TURRET_IDS);

/** Измеримая часть условий вида `special`: сколько сделано. */
function measureSpecial(
  state: GameState,
  customCheck: string,
  countPlaced: (fits: (buildingId: string) => boolean) => number,
): number {
  const { galaxies, politics, grid, stats } = state;
  const technologies = state.research.technologies;

  switch (customCheck) {
    case 'max_building_level':
      // Наивысший уровень любого здания; ноль — уровней ещё нет ни у кого.
      return Math.max(0, ...Object.values(grid.tileLevels || {}));

    case 'platform_count':
      return galaxies.platforms.length;

    case 'boss_kills':
      // Считается в тике при смерти врага с isBoss на платформе (см. gameStore).
      return stats.bossKills;

    case 'defense_turret_count':
      /*
       * Турели базы — `turret_mk1`, турели платформ — свои, и ставить их на базу нельзя
       * (defensePlacement.ts). Здесь искали платформенные на базе: счёт всегда был нулём
       * (аудит 12.2026, п. 74).
       */
      return (
        countPlaced((id) => id === BASE_TURRET_ID) +
        state.galaxies.platforms.reduce(
          (sum, p) => sum + Object.values(p.grid?.tiles ?? {}).filter((id) => PLATFORM_TURRETS.has(id)).length,
          0,
        )
      );

    case 'platform_defense_streak':
      // Атака отбита, когда пал её последний враг, а платформа цела; потеря платформы
      // обнуляет серию (см. бой платформ в gameStore).
      return stats.platformDefenseStreak;

    case 'contracts_completed':
      // Тот же счётчик, что у условий концовок: инкрементируется при сдаче контракта.
      return stats.contractsCompleted;

    case 'policies_activated':
      return politics.activePolicies.length;

    case 'unique_policies_activated':
      /*
       * Не activePolicies.length: одновременно активных не больше politics.maxActivePolicies, а
       * «Правитель» просит 10 разных политик за всё время.
       */
      return stats.uniquePoliciesActivated.length;

    case 'has_quantum_tech':
      // В дереве нет ни 'quantum_technologies', ни 'quantum_computing' (последнее — id политики,
      // а не технологии). Настоящие квантовые узлы — quantum_tech и quantum_teleport.
      return technologies['quantum_tech'] || technologies['quantum_teleport'] ? 1 : 0;

    case 'rare_event_reward':
      // Редкость определяется весом события (isRareEvent), награда — наличием
      // положительного эффекта. Считает countEvent в шаге игры.
      return stats.rareEventRewards;

    case 'survived_chain_reaction':
      return stats.chainReactionsSurvived;

    case 'time_accelerator_used':
      return politics.activePolicies.includes('time_accelerator') ? 1 : 0;

    case 'perfect_districts':
      return perfectDistrictTypes(state);

    case 'successful_caravans':
      // Считается в тике при доставке каравана (status -> 'delivered').
      return stats.caravansDelivered;

    default:
      return 0;
  }
}

const baseDistricts = (state: GameState) =>
  detectDistricts(getBuildingsWithCoordinates(state.buildings, state.grid.tiles));

/**
 * Сколько разных типов районов доведено до потолка — при условии, что до него доведены ВСЕ
 * районы базы; иначе ноль (аудит 12.2026, п. 140).
 *
 * Описание «Перфекциониста» всегда говорило «во всех районах», а проверка довольствовалась одним:
 * двенадцать бесплатных генераторов рядом давали на пятой минуте 10 000 🔬 — половину первых двух
 * эр. Типы считаются отдельно, чтобы то же самое не сделали двенадцать генераторов в двух кучках.
 */
function perfectDistrictTypes(state: GameState): number {
  const districts = baseDistricts(state);
  if (!districts.every(isDistrictMaxed)) return 0;
  return new Set(districts.map((d) => d.type)).size;
}

/**
 * Get recently unlocked achievements (last 10 seconds)
 */
export function getRecentAchievements(state: GameState): Array<{ id: string; name: string; icon: string }> {
  const now = Date.now();
  const recentWindow = 10000; // 10 seconds

  return state.achievements.recentlyUnlocked
    .filter(item => now - item.unlockedAt < recentWindow)
    .map(item => {
      const achievement = getAchievementById(item.achievementId);
      return {
        id: item.achievementId,
        name: achievement?.name || 'Unknown',
        icon: achievement?.icon || '🏆',
      };
    });
}

/**
 * Clear old recently unlocked achievements (older than 1 minute)
 */
export function cleanupRecentAchievements(state: GameState): void {
  const now = Date.now();
  const cutoff = now - 60000; // 1 minute

  const filtered = state.achievements.recentlyUnlocked.filter(
    item => item.unlockedAt > cutoff
  );

  if (filtered.length !== state.achievements.recentlyUnlocked.length) {
    // Update state without triggering full re-render
    state.achievements.recentlyUnlocked = filtered;
  }
}
