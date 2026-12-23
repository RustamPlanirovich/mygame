/**
 * Поручения для панели (аудит 12.2026, п. 141).
 *
 * Панель показывала только невыполненные, а «Забрать» рисовала только у выполненных: у новичка
 * значок в меню писал «5», а кнопок не было ни одной — 17 800 ₡ и 1 130 🔬 не получал никто.
 * Второго места, где награду забирают, в игре нет, поэтому проверяется именно состав списков.
 */
import { describe, expect, it } from 'vitest';
import { STARTER_QUESTS, splitQuests } from './quests';

const withDone = (...ids: string[]) =>
  STARTER_QUESTS.map((q) => (ids.includes(q.id) ? { ...q, isCompleted: true } : q));

describe('списки поручений', () => {
  it('выполненное попадает в «Готово» — и только туда', () => {
    const { ready, inProgress } = splitQuests(withDone('quest_first_generator', 'quest_ten_buildings'), 0);
    expect(ready.map((q) => q.id)).toEqual(['quest_first_generator', 'quest_ten_buildings']);
    expect(inProgress.some((q) => q.isCompleted)).toBe(false);
  });

  it('ни одно поручение не теряется: каждое видно в одном из списков, кроме будущих глав', () => {
    const quests = withDone('quest_first_tech');
    const { ready, inProgress } = splitQuests(quests, 99);
    expect(ready.length + inProgress.length).toBe(quests.length);
  });

  it('поручение будущей главы скрыто, пока не выполнено, а его награда — нет', () => {
    expect(splitQuests(STARTER_QUESTS, 0).inProgress.some((q) => q.id === 'quest_first_ship')).toBe(false);
    expect(splitQuests(withDone('quest_first_ship'), 0).ready.map((q) => q.id)).toEqual(['quest_first_ship']);
  });

  it('список «Готово» совпадает со значком в меню: isCompleted и isActive', () => {
    const quests = withDone('quest_first_generator').map((q) =>
      q.id === 'quest_first_generator' ? { ...q, isActive: false } : q,
    );
    expect(splitQuests(quests, 0).ready).toEqual([]);
  });
});
