/**
 * ДОСТИЖЕНИЕ: ГДЕ ЕГО ДЕЛАЮТ И МОЖНО ЛИ УЖЕ (bigplan 77).
 *
 * «Первые Шаги Бесконечности» и «Первооткрыватель» стояли наравне со всеми, хотя откроются после вознесений, а «Политик»
 * — одно нажатие и 500 влияния — лежал свёрнутым в «Особых» с нулём: нетронутые в «Ближе всего» не попадают.
 */
import { ASCENSION_UNLOCKS } from '../constants/ascension';
import { isBlueprintOwned, type BlueprintEvidence } from '../constants/blueprints';
import { SECTION_LABEL } from '../constants/sectionLabels';
import type { Achievement, AscensionUnlocks, GameState } from '../gameTypes';
import { buildingLock } from './buildCatalog';
import { shareOf, type AchievementRow } from './achievementList';
import { targetSection, type GoalTarget } from './goalLinks';
import { canOpenSection, type SectionAccessState } from './sectionAccess';

const section = (id: 'inspector' | 'galaxies' | 'platforms' | 'combat' | 'fleet' | 'politics' | 'logistics' | 'power'): GoalTarget => ({ to: 'section', section: id });

/** Мерки, которые раздел называют сами. Чего здесь нет — вести некуда: случай, баланс, «любое здание». */
const BY_CHECK: Readonly<Record<string, GoalTarget>> = {
  max_building_level: section('inspector'),
  has_quantum_tech: { to: 'research', tab: 'tree' },
  platform_count: section('platforms'),
  platform_defense_streak: section('platforms'),
  defense_turret_count: { to: 'building', buildingId: 'turret_mk1' },
  boss_kills: section('combat'),
  contracts_completed: { to: 'market', tab: 'contracts' },
  policies_activated: section('politics'),
  unique_policies_activated: section('politics'),
  time_accelerator_used: section('politics'),
  successful_caravans: section('logistics'),
};

/** Что открывают вознесения: у этих достижений мерки нет, условие — своей функцией. */
const BY_UNLOCK: readonly { unlock: keyof AscensionUnlocks; ids: RegExp; target: GoalTarget }[] = [
  { unlock: 'infiniteResearch', ids: /^(first_repeatable|repeatable_|century_researcher|research_addict|infinite_mind)/, target: { to: 'research', tab: 'repeatable' } },
  { unlock: 'buildingEvolution', ids: /evolution/, target: { to: 'section', section: 'inspector' } },
  {
    unlock: 'proceduralGalaxies',
    ids: /^(first_procedural|galaxy_explorer|galaxy_master|black_hole_survivor|nebula_dancer|quasar_seeker|ancient_ruins|deep_space_veteran|infinity_explorer)$/,
    target: section('galaxies'),
  },
];

const byUnlock = ({ id, requirement }: Pick<Achievement, 'id' | 'requirement'>) =>
  requirement.type === 'custom' ? BY_UNLOCK.find(({ ids }) => ids.test(id)) : undefined;

export function achievementPlace(achievement: Pick<Achievement, 'id' | 'requirement'>): GoalTarget | null {
  const { type, specificBuilding, customCheck } = achievement.requirement;
  switch (type) {
    case 'building_count':
      return specificBuilding ? { to: 'building', buildingId: specificBuilding } : { to: 'catalog', category: 'all' };
    case 'technology_count':
      return { to: 'research', tab: 'tree' };
    case 'galaxy_count':
      return section('galaxies');
    case 'combat_wins':
      return section('combat');
    case 'ship_count':
      return section('fleet');
    case 'energy_production':
      return section('power');
    case 'special':
      return BY_CHECK[customCheck ?? ''] ?? null;
    default:
      return byUnlock(achievement)?.target ?? null;
  }
}

const ORDINAL = ['первого', 'второго', 'третьего'];

/** «откроется после первого вознесения»; null — можно хоть сейчас. */
export function achievementLock(
  achievement: Pick<Achievement, 'id' | 'requirement'>,
  state: SectionAccessState & Pick<GameState, 'ascension'>,
): string | null {
  const gate = byUnlock(achievement);
  if (gate && !state.ascension.unlocks[gate.unlock]) {
    const { count } = ASCENSION_UNLOCKS.find(({ id }) => id === gate.unlock)!;
    return `откроется после ${ORDINAL[count - 1] ?? `${count}-го`} вознесения`;
  }
  const place = achievementPlace(achievement);
  const needs = place && targetSection(place);
  return needs && !canOpenSection(state, needs) ? `откроется вместе с разделом «${SECTION_LABEL[needs]}»` : null;
}

/** За это сейчас не взяться: закрыто само или закрыто здание, которое нужно поставить. */
export function achievementBlocked(
  achievement: Pick<Achievement, 'id' | 'requirement'>,
  state: SectionAccessState & BlueprintEvidence & Pick<GameState, 'ascension' | 'research' | 'culture'>,
): boolean {
  if (achievementLock(achievement, state) !== null) return true;
  const place = achievementPlace(achievement);
  if (place?.to !== 'building') return false;
  return buildingLock(place.buildingId, state.research.technologies, state.culture.currentLevel, (bp) => isBlueprintOwned(bp, state)) !== null;
}

/** Мерка — единица, а путь до неё — полдерева технологий. */
const FAR_CHECKS: readonly string[] = ['has_quantum_tech', 'time_accelerator_used'];
/** Больше десяти штук — это уже недели, а не «сейчас». */
const QUICK_TARGET = 10;

/** «Можно начать сейчас»: ни разу не тронутые, небольшие и открытые. Короткие — первыми. */
export const readyToStart = (
  rows: readonly AchievementRow[],
  isBlocked: (achievement: Achievement) => boolean,
  limit = 3,
): AchievementRow[] =>
  rows
    .filter((row) => {
      const { achievement, progress, unlockedAt } = row;
      return (
        unlockedAt === null && !achievement.hidden && progress !== null && progress.target <= QUICK_TARGET &&
        shareOf(row) === 0 && !FAR_CHECKS.includes(achievement.requirement.customCheck ?? '') && achievementPlace(achievement) !== null && !isBlocked(achievement)
      );
    })
    .sort((a, b) => a.progress!.target - b.progress!.target)
    .slice(0, limit);
