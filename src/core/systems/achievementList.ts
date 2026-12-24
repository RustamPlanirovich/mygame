/**
 * ЧТО ПОКАЗАТЬ В «ДОСТИЖЕНИЯХ» (bigplan 73).
 *
 * Шестьдесят семь одинаковых карточек занимали одиннадцать экранов, и взятые стояли вперемешку с далёкими: до какого
 * осталось чуть-чуть, находили перебором. Сверху — три ближайших, дальше — невзятые по темам, взятые — отдельно.
 */
import type { Achievement, AchievementCategory } from '../gameTypes';

export type AchievementView = 'active' | 'done' | 'all';

export interface AchievementRow {
  achievement: Achievement;
  /** null — шкалы у достижения нет: выполняется разом. */
  progress: { current: number; target: number } | null;
  /** Когда получено; null — ещё нет. */
  unlockedAt: number | null;
}

/** Доля пути, 0…1. Условие выполнено, а награды ещё нет (мешает второе условие) — всё равно не больше единицы. */
export const shareOf = ({ progress }: Pick<AchievementRow, 'progress'>): number =>
  progress ? Math.min(1, Math.max(0, progress.current / progress.target)) : 0;

export function achievementRows(
  all: readonly Achievement[],
  unlocked: Readonly<Record<string, number>>,
  measure: (achievement: Achievement) => number | null,
): AchievementRow[] {
  return all.map((achievement) => {
    const unlockedAt = unlocked[achievement.id] ?? null;
    const target = achievement.requirement.target ?? 0;
    // У взятых и скрытых не меряем: районы «Перфекциониста» считать дорого, а прогресс скрытого — подсказка.
    const current = unlockedAt !== null || achievement.hidden || target <= 0 ? null : measure(achievement);
    return { achievement, unlockedAt, progress: current === null ? null : { current, target } };
  });
}

/** «Ближе всего»: начатые, по доле пути. Нетронутых здесь нет — «0 из 50» ничему не ближе. */
export function nearestAchievements(rows: readonly AchievementRow[], limit = 3): AchievementRow[] {
  return rows
    // У полученных прогресса нет вовсе (achievementRows), отдельно их не отсеиваем.
    .filter((row) => shareOf(row) > 0)
    .sort((a, b) => shareOf(b) - shareOf(a))
    .slice(0, limit);
}

/** Полученные — свежие сверху. */
export const doneAchievements = (rows: readonly AchievementRow[]): AchievementRow[] =>
  rows.filter((row) => row.unlockedAt !== null).sort((a, b) => b.unlockedAt! - a.unlockedAt!);

/** Невзятые по темам, внутри — ближайшие первыми. Скрытые — только числом. */
export function activeByCategory(rows: readonly AchievementRow[]): {
  groups: { category: AchievementCategory; rows: AchievementRow[] }[];
  hidden: number;
} {
  const groups = new Map<AchievementCategory, AchievementRow[]>();
  let hidden = 0;
  for (const row of rows) {
    if (row.unlockedAt !== null) continue;
    if (row.achievement.hidden) {
      hidden++;
      continue;
    }
    groups.set(row.achievement.category, [...(groups.get(row.achievement.category) ?? []), row]);
  }
  return {
    groups: [...groups].map(([category, list]) => ({ category, rows: list.sort((a, b) => shareOf(b) - shareOf(a)) })),
    hidden,
  };
}
