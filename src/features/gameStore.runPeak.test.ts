/**
 * Пик производства забега в сторе (Scens/19, этап 0.2).
 *
 * Сценарий, с которого всё началось: игрок ставит десять аварийных генераторов на стартовые
 * кредиты — и кнопка «Престиж» загорается на первой минуте. Здесь это воспроизводится на
 * настоящем сторе и обязано давать ноль; майнер на жиле, наоборот, — больше нуля.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { getBasePos } from '../core/systems/baseGrid';
import { deserializeGame, serializeGame } from './gameSave';
import { D } from '../core/math/format';
import { availableScenarioSteps } from '../core/constants/scenario';
import { CHAPTER_CLEAR_QP } from '../core/constants/prestige';

const FRAME = 0.1;
const S = () => useGameStore.getState();
const run = (sec: number) => {
  for (let i = 0; i < sec / FRAME; i++) {
    vi.advanceTimersByTime(FRAME * 1000);
    S().tick(FRAME);
  }
};
const key = (x: number, y: number) => `${x},${y}`;
const placed = () => Object.keys(S().grid.tiles).length;
const place = (id: string, x: number, y: number) => {
  const n = placed();
  S().selectBuild(null);
  S().selectBuild(id);
  S().placeSelectedBuildAt({ x, y });
  return placed() === n + 1;
};
// Клетка базы в `tiles` не значится, но постановка на неё молча отказывает — исключаем явно.
const isFree = (x: number, y: number) => {
  const g = S().grid;
  const b = getBasePos(g);
  return (
    x >= 0 && y >= 0 && x < g.width && y < g.height &&
    !(x === b.x && y === b.y) && !g.tiles[key(x, y)] && !g.deposits?.[key(x, y)]
  );
};

/** Ближайшая к центру жила руды и свободные клетки в двух шагах от неё (как в firstMinutes). */
function oreAndSpots() {
  const g = S().grid;
  const bx = g.width >> 1;
  const by = g.height >> 1;
  const ore = Object.entries(g.deposits ?? {})
    .filter(([, d]) => d === 'ore')
    .map(([k]) => k.split(',').map(Number))
    .sort((a, b) => Math.abs(a[0] - bx) + Math.abs(a[1] - by) - Math.abs(b[0] - bx) - Math.abs(b[1] - by))[0];
  const spots: [number, number][] = [];
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      if ((dx || dy) && Math.abs(dx) + Math.abs(dy) <= 2 && isFree(ore[0] + dx, ore[1] + dy)) spots.push([ore[0] + dx, ore[1] + dy]);
    }
  }
  return { ore, spots };
}

/** n свободных клеток, ближайших к центру поля. */
function freeSpots(n: number): [number, number][] {
  const g = S().grid;
  const cx = g.width >> 1;
  const cy = g.height >> 1;
  const out: [number, number][] = [];
  for (let r = 1; out.length < n && r < Math.max(g.width, g.height); r++) {
    for (let dx = -r; dx <= r && out.length < n; dx++) {
      for (let dy = -r; dy <= r && out.length < n; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (isFree(cx + dx, cy + dy)) out.push([cx + dx, cy + dy]);
      }
    }
  }
  return out;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-29T12:00:00Z'));
  S().resetGame();
});

describe('пик производства забега', () => {
  it('десять генераторов на кредиты — пик ноль и престиж ничего не даёт', { timeout: 30_000 }, () => {
    useGameStore.setState((s) => ({ currency: { ...s.currency, credits: D(5000) } }));
    for (const [x, y] of freeSpots(10)) expect(place('generator_mk1', x, y)).toBe(true);
    expect(placed()).toBeGreaterThanOrEqual(10);

    run(10);

    expect(S().prestige.runPeakValuePerSec.toNumber()).toBe(0);
    expect(S().calculatePrestigeGain()).toBe(0);
  });

  it('запитанный майнер на жиле поднимает пик, и пик не падает, когда майнер выключили', { timeout: 30_000 }, () => {
    const { ore, spots } = oreAndSpots();
    expect(place('generator_mk1', spots[0][0], spots[0][1])).toBe(true);
    expect(place('generator_mk1', spots[1][0], spots[1][1])).toBe(true);
    // Майнер стоит 100 ⚡ при стартовых 50 — два генератора накапливают их за минуту.
    run(60);
    expect(place('miner_mk1', ore[0], ore[1])).toBe(true);

    // Постановка — это стройка (~30 с); пик растёт, только когда майнер реально заработал.
    run(60);
    const peak = S().prestige.runPeakValuePerSec.toNumber();
    expect(peak).toBeGreaterThan(0);

    S().setBuildingsDisabled([{ x: ore[0], y: ore[1] }], true);
    run(10);
    expect(S().prestige.runPeakValuePerSec.toNumber()).toBe(peak);
  });

  it('пик даёт QP по корню и обнуляется престижем', () => {
    useGameStore.setState((s) => ({
      prestige: { ...s.prestige, runPeakValuePerSec: D(14) },
      // Ворота главы (Scens/19, этап 0.3): шаги первой главы пройдены — престиж доступен, плюс
      // награда за главу. Только первой: после сброса ворота второй держат QP на нуле.
      scenario: { ...s.scenario, completedIds: availableScenarioSteps(0).map((step) => step.id) },
    }));
    expect(S().calculatePrestigeGain()).toBe(3 + CHAPTER_CLEAR_QP);

    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(1);
    expect(S().prestige.runPeakValuePerSec.toNumber()).toBe(0);
    expect(S().calculatePrestigeGain()).toBe(0);
  });

  it('пик переживает сохранение, а старый сейв без поля читается нулём', () => {
    useGameStore.setState((s) => ({ prestige: { ...s.prestige, runPeakValuePerSec: D(14) } }));
    const restored = deserializeGame(JSON.parse(JSON.stringify(serializeGame(S()))));
    expect(restored.prestige?.runPeakValuePerSec.toNumber()).toBe(14);

    const legacy = deserializeGame({ prestige: { prestigeCount: 2 } });
    expect(legacy.prestige?.prestigeCount).toBe(2);
    expect(legacy.prestige?.runPeakValuePerSec.toNumber()).toBe(0);
  });
});
