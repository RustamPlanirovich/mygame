/**
 * Культурные здания ставятся и работают (Scens/17, §3.9).
 *
 * До правки каталог культуры жил отдельно от каталога сетки, а поставить здание можно только из
 * второго. Ни одно культурное здание нельзя было поставить, тик культуры всегда давал ноль, и
 * третья глава («Не только завод», шаг «культура ур. 2») не проходилась. Здесь — сценарий на
 * настоящем сторе: здание есть в каталоге, ставится со своей главы и уровня культуры, не ставится
 * раньше, и после постройки культура действительно копится.
 */

import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest';
import { useGameStore } from './gameStore';
import { D } from '../core/math/format';
import {
  CULTURE_BUILDINGS,
  countCultureBuildings,
  cultureResearchPerSecond,
} from '../core/constants/cultureBuildings';
import type { ResourceType } from '../core/gameTypes';

const S = () => useGameStore.getState();
const FREE_TILE = { x: 0, y: 0 };
const key = `${FREE_TILE.x},${FREE_TILE.y}`;

/** Половина вместимости склада и много кредитов — как в тесте очереди стройки. */
function fundBase() {
  useGameStore.setState((s) => {
    const buffers = { ...s.grid.buffers, base: { ...(s.grid.buffers.base ?? {}) } };
    const resources = { ...s.resources };
    for (const res of Object.keys(resources) as ResourceType[]) {
      const half = resources[res].max.div(2);
      buffers.base[res] = half.toString();
      resources[res] = { ...resources[res], amount: half };
    }
    return {
      grid: { ...s.grid, buffers },
      resources,
      currency: { ...s.currency, credits: D('1000000000') },
    };
  });
}

const atChapter = (prestigeCount: number) =>
  useGameStore.setState((s) => ({ prestige: { ...s.prestige, prestigeCount } }));

const place = (id: string) => {
  S().selectBuild(null);
  S().selectBuild(id);
  S().placeSelectedBuildAt(FREE_TILE);
  return S().grid.tiles[key] === id;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-27T12:00:00Z'));
  S().resetGame();
  fundBase();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('культурные здания в каталоге сетки', () => {
  it('каждое культурное здание есть в общем каталоге', () => {
    const ids = new Set(S().buildings.map((b) => b.id));
    for (const id of Object.keys(CULTURE_BUILDINGS)) expect(ids.has(id)).toBe(true);
  });

  it('в первой главе библиотеку поставить нельзя — культуры ещё нет', () => {
    atChapter(0);
    expect(place('library_mk1')).toBe(false);
  });

  it('в третьей главе библиотека ставится, а здание старшего уровня культуры — нет', () => {
    atChapter(2);
    const needsLevel = Object.values(CULTURE_BUILDINGS).find((b) => (b.requiredCultureLevel ?? 1) > 1)!;
    expect(place(needsLevel.id)).toBe(false);
    expect(place('library_mk1')).toBe(true);
  });

  it('после постройки культура копится', () => {
    atChapter(2);
    expect(place('library_mk1')).toBe(true);
    expect(S().culture.culture.toNumber()).toBe(0);

    // Стройка, затем несколько прогонов фазы культуры (она идёт раз в 2 секунды).
    for (let i = 0; i < 600; i++) {
      vi.advanceTimersByTime(100);
      S().tick(0.1);
    }

    expect(S().grid.tileJobs?.[key]).toBeUndefined();
    expect(S().culture.culture.toNumber()).toBeGreaterThan(0);
  });

  it('библиотека даёт очки исследований — её «наука» больше не копится отдельно (bigplan 52)', () => {
    const ticks = (n: number) => {
      for (let i = 0; i < n; i++) {
        vi.advanceTimersByTime(100);
        S().tick(0.1);
      }
    };
    /*
     * Медиана прироста очков за тик ПОСЛЕ постройки, с библиотекой и без. Итог «с нуля»
     * сравнивать нельзя: сценарий выдаёт за цели разовые награды очками, и в разных прогонах
     * они приходят в разное время — тест зеленел на сломанном переводе науки. Медиана видит
     * постоянную ставку и не видит разовых выплат.
     */
    const steadyGainPerTick = (withLibrary: boolean) => {
      S().resetGame();
      fundBase();
      atChapter(2);
      if (withLibrary) expect(place('library_mk1')).toBe(true);
      ticks(600);
      expect(S().grid.tileJobs?.[key]).toBeUndefined();
      const deltas: number[] = [];
      for (let i = 0; i < 200; i++) {
        const before = S().currency.researchPoints.toNumber();
        ticks(1);
        deltas.push(S().currency.researchPoints.toNumber() - before);
      }
      deltas.sort((a, b) => a - b);
      return deltas[deltas.length >> 1];
    };

    const control = steadyGainPerTick(false);
    const gained = steadyGainPerTick(true);
    const rate = cultureResearchPerSecond(
      countCultureBuildings(S().buildings),
      S().culture.happiness.productivityMultiplier,
    ).toNumber();

    expect(rate).toBeGreaterThan(0);
    // Знак точности меньше: без энергосети библиотека теряет по мере роста доли платы (п. 55),
    // за эти секунды — 0,2 %.
    expect(gained - control).toBeCloseTo(rate * 0.1 * S().energyEfficiency, 3);
    expect('science' in S().culture).toBe(false);
  });
});

