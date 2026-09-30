/**
 * Карта дня в сторе (Scens/19, этап 7): один seed — одна раскладка у всех, забег помечен и
 * переживает сохранение, обычная партия карты дня не имеет.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { deserializeGame, serializeGame } from './gameSave';

const S = () => useGameStore.getState();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-30T12:00:00Z'));
  S().resetGame();
});

describe('карта дня', () => {
  it('одинаковый seed даёт одинаковые жилы, разный — разные', () => {
    S().startDailyRun('2026-09-30', 123456);
    const a = { ...S().grid.deposits };
    expect(Object.keys(a).length).toBeGreaterThan(0);

    S().startDailyRun('2026-09-30', 123456);
    expect(S().grid.deposits).toEqual(a);

    S().startDailyRun('2026-10-01', 654321);
    expect(S().grid.deposits).not.toEqual(a);
  });

  it('забег помечен днём и стартом, поле пустое, счёт не отправлен', () => {
    S().startDailyRun('2026-09-30', 42);
    const s = S();
    expect(s.daily).toEqual({ day: '2026-09-30', seed: 42, startedAt: Date.now(), submittedScore: null });
    expect(Object.keys(s.grid.tiles)).toHaveLength(0);
    expect(s.maps.currentMapId).toBe('map_crash_site');
  });

  it('отметка об отправке ставится один раз и переживает сохранение; обычная партия — без карты дня', () => {
    S().startDailyRun('2026-09-30', 42);
    S().markDailySubmitted(17.5);
    S().markDailySubmitted(99);
    expect(S().daily.submittedScore).toBe(17.5);

    const restored = deserializeGame(JSON.parse(JSON.stringify(serializeGame(S()))));
    expect(restored.daily).toEqual({ day: '2026-09-30', seed: 42, startedAt: Date.now(), submittedScore: 17.5 });

    S().resetGame();
    expect(S().daily.day).toBeNull();
    expect(deserializeGame({ prestige: { prestigeCount: 1 } }).daily?.day).toBeNull();
  });

  it('новая попытка в том же слоте: счёт снова не отправлен, поле чистое, раскладка та же', () => {
    S().startDailyRun('2026-09-30', 42);
    const deposits = { ...S().grid.deposits };
    S().markDailySubmitted(12);
    useGameStore.setState((s) => ({ grid: { ...s.grid, tiles: { ...s.grid.tiles, '1,1': 'generator_mk1' } } }));

    S().startDailyRun('2026-09-30', 42);
    expect(S().daily.submittedScore).toBeNull();
    expect(Object.keys(S().grid.tiles)).toHaveLength(0);
    expect(S().grid.deposits).toEqual(deposits);
  });
});
