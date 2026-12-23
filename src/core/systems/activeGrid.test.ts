/** Активная сетка и очистка клетки (аудит 12.2026, п. 49 и 67). */
import { describe, expect, it } from 'vitest';
import type { GameState, GridState } from '../gameTypes';
import { activeGridOf, clearTiles, patchActiveGrid } from './activeGrid';

const grid = (patch: Partial<GridState> = {}): GridState => ({
  width: 10,
  height: 10,
  selected: null,
  tiles: {},
  buffers: { base: { ore: '5' } },
  lastDtSeconds: 0,
  selectedBuildId: null,
  ...patch,
});

const state = (activePlatformId?: string) =>
  ({
    grid: grid({ tiles: { '1,1': 'база' } }),
    galaxies: {
      activePlatformId,
      platforms: [
        { id: 'p1', grid: grid({ tiles: { '1,1': 'первая' } }) },
        { id: 'p2', grid: grid({ tiles: { '1,1': 'вторая' } }) },
      ],
    },
  }) as unknown as Pick<GameState, 'grid' | 'galaxies'>;

describe('activeGridOf', () => {
  it('без платформы — база, с платформой — именно она', () => {
    expect(activeGridOf(state())).toMatchObject({ kind: 'base', platformIndex: -1 });
    expect(activeGridOf(state('p2')).grid.tiles['1,1']).toBe('вторая');
  });

  it('ссылка на исчезнувшую платформу читается как база', () => {
    expect(activeGridOf(state('удалена')).grid.tiles['1,1']).toBe('база');
  });
});

describe('patchActiveGrid', () => {
  it('правка платформы не трогает базу и соседнюю платформу', () => {
    const s = state('p2');
    const out = patchActiveGrid(s, activeGridOf(s), { tiles: {} });
    expect(out.grid).toBeUndefined();
    expect(out.galaxies!.platforms[1].grid.tiles).toEqual({});
    expect(out.galaxies!.platforms[0]).toBe(s.galaxies.platforms[0]);
  });

  it('оплата с базы пишется в базу, даже когда правится платформа', () => {
    const s = state('p1');
    const out = patchActiveGrid(s, activeGridOf(s), { tiles: {} }, { base: { ore: '1' } });
    expect(out.grid!.buffers.base).toEqual({ ore: '1' });
    expect(out.grid!.tiles).toBe(s.grid.tiles);
    expect(out.galaxies!.platforms[0].grid.buffers.base).toEqual({ ore: '5' });
  });
});

describe('clearTiles', () => {
  it('забывает всё о здании, но оставляет жилу и её остаток', () => {
    const g = grid({
      tiles: { '1,1': 'a', '2,2': 'b' },
      tileLevels: { '1,1': 4, '2,2': 2 },
      tileDisabled: { '1,1': true },
      tileSettings: { '1,1': {}, '2,2': {} } as unknown as GridState['tileSettings'],
      marketPolicy: { '1,1': { ore: { import: true } } } as GridState['marketPolicy'],
      deposits: { '1,1': 'ore' },
    });
    const patch = clearTiles(g, ['1,1']);
    expect(patch).toEqual({
      tiles: { '2,2': 'b' },
      tileLevels: { '2,2': 2 },
      tileDisabled: {},
      tileSettings: { '2,2': {} },
      marketPolicy: {},
    });
  });

  it('карты без этой клетки остаются прежними ссылками', () => {
    expect(clearTiles(grid({ tiles: { '1,1': 'a' }, tileDisabled: { '3,3': true } }), ['1,1'])).toEqual({ tiles: {} });
  });
});
