import { describe, expect, it } from 'vitest';
import type { Achievement, AchievementCategory } from '../gameTypes';
import { achievementRows, activeByCategory, doneAchievements, nearestAchievements, shareOf } from './achievementList';

const make = (id: string, target?: number, extra: Partial<Achievement> = {}): Achievement => ({
  id,
  name: id,
  description: '',
  category: 'construction' as AchievementCategory,
  icon: '',
  requirement: { type: 'building_count', target },
  ...extra,
});

const progress: Record<string, number | null> = { far: 1, near: 9, zero: 0, over: 12, secret: 9, free: null, done: 3 };
const all = [
  make('far', 10),
  make('near', 10),
  make('zero', 10, { category: 'economy' }),
  make('over', 10),
  make('secret', 10, { hidden: true }),
  make('free', undefined, { category: 'economy' }),
  make('done', 5),
  make('fresh', 5, { hidden: true }),
];
const measured: string[] = [];
const rows = achievementRows(all, { done: 100, fresh: 200 }, (a) => {
  measured.push(a.id);
  return progress[a.id] ?? null;
});
const ids = (list: { achievement: Achievement }[]) => list.map((row) => row.achievement.id);

describe('список достижений', () => {
  it('ближе всего — начатые, по доле пути; взятые, скрытые и нетронутые не в счёт', () => {
    expect(ids(nearestAchievements(rows, 10))).toEqual(['over', 'near', 'far']);
    expect(ids(nearestAchievements(rows, 1))).toEqual(['over']);
  });

  it('держит второе условие — полной полосы нет и в «Ближе всего» не стоит', () => {
    const eco = [make('full', 50), make('part', 50), make('free', 50)];
    const [full, part, free] = achievementRows(eco, {}, (a) => (a.id === 'full' ? 53 : 45), (a) =>
      a.id === 'free' ? null : 'мусора 1.2K — нужно 0',
    );
    expect(full).toMatchObject({ progress: null, unmet: 'мусора 1.2K — нужно 0' });
    // И то, и другое не выполнено: видны оба.
    expect(part).toMatchObject({ progress: { current: 45, target: 50 }, unmet: 'мусора 1.2K — нужно 0' });
    expect(ids(nearestAchievements([full, part, free]))).toEqual(['free']);
  });

  it('больше ста процентов не бывает', () => {
    expect(shareOf(rows[3])).toBe(1);
    expect(shareOf(rows[1])).toBe(0.9);
    expect(shareOf(rows[5])).toBe(0);
  });

  it('у взятых, скрытых и без шкалы прогресс не меряется', () => {
    expect(measured).toEqual(['far', 'near', 'zero', 'over']);
  });

  it('полученные — свежие сверху, и скрытое среди них уже открыто', () => {
    expect(ids(doneAchievements(rows))).toEqual(['fresh', 'done']);
  });

  it('невзятые — по темам, ближайшие первыми; скрытые — числом', () => {
    const { groups, hidden } = activeByCategory(rows);
    expect(groups.map((g) => [g.category, ids(g.rows)])).toEqual([
      ['construction', ['over', 'near', 'far']],
      ['economy', ['zero', 'free']],
    ]);
    expect(hidden).toBe(1);
  });

  it('каждое достижение видно ровно в одном месте', () => {
    const { groups, hidden } = activeByCategory(rows);
    expect(groups.flatMap((g) => g.rows).length + hidden + doneAchievements(rows).length).toBe(all.length);
  });
});
