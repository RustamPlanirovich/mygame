/**
 * Первые минуты новичка на настоящем сторе (Scens/18, §§1, 4).
 *
 * Не «условие возвращает true», а сценарий: игрок делает ровно то, что говорит цепочка
 * целей, и не должен оказаться в тупике. Тест на энергию красный на коде до правки
 * (генератор стоил 5 ⚡, буфер при дефиците не растёт) — проверено выключением.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { getBasePos } from '../core/systems/baseGrid';

// Шаг 0,1 с вместо 0,05: 210 игровых секунд за ~2 000 тиков, иначе тест не укладывается в лимит
// времени, когда набор идёт параллельно. На выводы шаг не влияет: энергия считается по dt.
const FRAME = 0.1;
const S = () => useGameStore.getState();
const run = (sec: number) => {
  for (let i = 0; i < sec / FRAME; i++) {
    vi.advanceTimersByTime(FRAME * 1000);
    S().tick(FRAME);
  }
};
const placed = () => Object.keys(S().grid.tiles).length;
const key = (x: number, y: number) => `${x},${y}`;
const place = (id: string, x: number, y: number) => {
  const n = placed();
  S().selectBuild(null);
  S().selectBuild(id);
  S().placeSelectedBuildAt({ x, y });
  return placed() === n + 1;
};

/** Ближайшая к центру жила руды и свободные клетки в двух шагах от неё. */
function oreAndSpots() {
  const g = S().grid;
  const bx = g.width >> 1;
  const by = g.height >> 1;
  const ore = Object.entries(g.deposits ?? {})
    .filter(([, d]) => d === 'ore')
    .map(([k]) => k.split(',').map(Number))
    .sort((a, b) => Math.abs(a[0] - bx) + Math.abs(a[1] - by) - Math.abs(b[0] - bx) - Math.abs(b[1] - by))[0];
  // Клетка базы в `tiles` не значится, но постановка на неё молча отказывает: жила у центра
  // иногда давала spots[0] = база, и тест падал в зависимости от раскладки (Scens/19, этап 2.2).
  const b = getBasePos(g);
  const free = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < g.width && y < g.height && !(x === b.x && y === b.y) &&
    !S().grid.tiles[key(x, y)] && !S().grid.deposits?.[key(x, y)];
  const spots: [number, number][] = [];
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      if ((dx || dy) && Math.abs(dx) + Math.abs(dy) <= 2 && free(ore[0] + dx, ore[1] + dy)) spots.push([ore[0] + dx, ore[1] + dy]);
    }
  }
  return { ore, spots };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-27T12:00:00Z'));
  S().resetGame();
});

describe('энергия первых минут', () => {
  it('после генератора и майнера по цепочке второй генератор ставится, и буфер снова растёт', { timeout: 30_000 }, () => {
    const { ore, spots } = oreAndSpots();
    expect(place('generator_mk1', spots[0][0], spots[0][1])).toBe(true);
    run(60);
    expect(place('miner_mk1', ore[0], ore[1])).toBe(true);
    run(90);
    // Дефицит: 1 ⚡/с против 1,8 — накопитель на нуле. Тупик был бы здесь.
    expect(S().resources.energy.amount.toNumber()).toBeLessThan(1);
    expect(place('generator_mk1', spots[1][0], spots[1][1])).toBe(true);
    run(60);
    expect(S().resources.energy.amount.toNumber()).toBeGreaterThan(0);
  });
});

describe('первая волна забега', () => {
  it('без обороны волны нет ни через минуту, ни через три', { timeout: 30_000 }, () => {
    const { spots } = oreAndSpots();
    place('generator_mk1', spots[0][0], spots[0][1]);
    run(180);
    expect(S().combat.enemies.length).toBe(0);
    expect(S().combat.waveEndsAt).toBe(0);
  });

  it('стоит турель — волна приходит через обычный интервал, а не через десять минут', { timeout: 30_000 }, () => {
    const { spots } = oreAndSpots();
    // Турель кладём напрямую: проверяем расписание волн, а не экономику стали.
    useGameStore.setState((s) => ({ grid: { ...s.grid, tiles: { ...s.grid.tiles, [key(spots[0][0], spots[0][1])]: 'turret_mk1' } } }));
    run(1);
    const now = Date.now();
    expect(S().combat.nextWaveAt - now).toBeLessThanOrEqual(120_000);
    // Отсчёт прыгнул с десяти минут на две — об этом сказано, и один раз (bigplan 73).
    const told = () => S().galaxies.notifications.filter((n) => n.title === 'Турель готова');
    expect(told().map((n) => n.message)[0]).toContain('Учебная волна через 2 минуты, врагов в 4 раза меньше');
    run(135);
    expect(S().combat.waveEndsAt).toBeGreaterThan(0);
    expect(told()).toHaveLength(1);
  });
});
