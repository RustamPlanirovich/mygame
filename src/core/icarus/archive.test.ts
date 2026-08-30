/**
 * Фрагменты архива (Scens/15, §2).
 *
 * Смысл тестов: фрагмент выдаётся один раз, приходит только по своей вехе и никогда не
 * ломает игровой цикл — это необязательный текст, и падать из-за него нельзя.
 */
import { describe, it, expect } from 'vitest';
import type { GameState } from '../gameTypes';
import { ARCHIVE_FRAGMENTS, archiveFragment, newArchiveFragments } from './archive';

function stateWith(overrides: Record<string, unknown> = {}): GameState {
  const base = {
    grid: { tiles: {} },
    research: { technologies: {}, levels: {} },
    prestige: { prestigeCount: 0 },
    megastructures: { built: {} },
    artifacts: { discovered: [] },
    ascension: { ascensionCount: 0 },
  };
  return { ...base, ...overrides } as unknown as GameState;
}

describe('выдача фрагментов', () => {
  it('на пустом старте не восстановлено ничего', () => {
    expect(newArchiveFragments(stateWith(), [])).toEqual([]);
  });

  it('первый фрагмент приходит за размер базы', () => {
    const tiles = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`t${i}`, 'x']));
    const fragments = newArchiveFragments(stateWith({ grid: { tiles } }), []);
    expect(fragments.map((f) => f.id)).toContain('archive_manifest');
  });

  it('уже восстановленный фрагмент второй раз не выдаётся', () => {
    const tiles = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`t${i}`, 'x']));
    const state = stateWith({ grid: { tiles } });
    const first = newArchiveFragments(state, []);
    const again = newArchiveFragments(state, first.map((f) => f.id));
    expect(again.map((f) => f.id)).not.toContain('archive_manifest');
  });

  it('поздние фрагменты не приходят раньше своей вехи', () => {
    const early = newArchiveFragments(stateWith({ prestige: { prestigeCount: 0 } }), []);
    expect(early.map((f) => f.id)).not.toContain('archive_yggdrasil');

    const later = newArchiveFragments(stateWith({ prestige: { prestigeCount: 1 } }), []);
    expect(later.map((f) => f.id)).toContain('archive_yggdrasil');
  });

  it('сломанное условие не роняет цикл, а просто не срабатывает', () => {
    // У состояния нет ни одной ожидаемой секции: обращения внутри условий бросят.
    expect(() => newArchiveFragments({} as GameState, [])).not.toThrow();
  });
});

describe('данные фрагментов', () => {
  it('id уникальны — иначе журнал покажет дубликаты', () => {
    const ids = ARCHIVE_FRAGMENTS.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('у каждого фрагмента есть заголовок и текст', () => {
    for (const fragment of ARCHIVE_FRAGMENTS) {
      expect(fragment.title.trim().length).toBeGreaterThan(0);
      expect(fragment.text.trim().length).toBeGreaterThan(0);
    }
  });

  it('поиск по id находит объявленное и не находит выдуманное', () => {
    expect(archiveFragment(ARCHIVE_FRAGMENTS[0].id)?.id).toBe(ARCHIVE_FRAGMENTS[0].id);
    expect(archiveFragment('archive_nonexistent')).toBeUndefined();
  });
});
