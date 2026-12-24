/**
 * «Скачок энергии» и накопитель (bigplan 71): игрок читал «получено 439 энергии» и тут же
 * «пропало 436» — событие приходило к полному накопителю и не давало ничего.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameState } from '../gameTypes';
import { INITIAL_RESOURCES } from '../constants/initialState';
import { D } from '../math/format';
import { applyEventEffects, generateRandomEvent } from './randomEventEffects';

/** Состояние, которого хватает генератору событий: склад, платформы и открытые технологии. */
const base = (energy: number, cap: number): GameState => ({
  resources: { ...INITIAL_RESOURCES, energy: { ...INITIAL_RESOURCES.energy, amount: D(energy), max: D(cap) } },
  grid: { buffers: { base: { energy: String(energy) } } },
  currency: { credits: D(0), researchPoints: D(0), influence: D(0) },
  galaxies: { platforms: [] },
  research: { technologies: {} },
  prestige: { prestigeCount: 0, blueprints: {} },
  signalInterception: { activeBoosts: [] },
}) as unknown as GameState;

/** Повторяемая случайность: перебираем все виды событий, а не ждём удачи. */
const seeded = () => {
  let x = 1;
  vi.spyOn(Math, 'random').mockImplementation(() => {
    x = (x * 16807) % 2147483647;
    return x / 2147483647;
  });
};
const surges = (state: GameState) => {
  seeded();
  return Array.from({ length: 500 }, () => generateRandomEvent(state)).filter((e) => e?.type === 'power_surge');
};
afterEach(() => vi.restoreAllMocks());

describe('«Скачок энергии»', () => {
  it('не приходит, когда накопитель полон или места почти нет', () => {
    expect(surges(base(850, 850))).toEqual([]);
    expect(surges(base(847, 850))).toEqual([]);
  });

  it('приходит, когда место есть, обещает не больше него и ничего не теряет', () => {
    const state = base(550, 850);
    const events = surges(state);
    expect(events.length).toBeGreaterThan(0);
    for (const event of events) {
      expect(event!.effects!.resourceGain!.energy!.toNumber()).toBeLessThanOrEqual(300);
      expect(applyEventEffects(state, event!).note).toBe('');
    }
  });
});

describe('текст события (bigplan 73)', () => {
  it('большие числа — с разрядами, без заготовок и английских id', () => {
    seeded();
    const rich = base(5e5, 1e6);
    for (const id of ['ore', 'carbon', 'steel', 'copper'] as const) {
      rich.resources[id] = { ...INITIAL_RESOURCES[id], amount: D(3e5), max: D(1e6) };
      rich.grid.buffers.base[id] = '300000';
    }
    const texts = Array.from({ length: 500 }, () => generateRandomEvent(rich)?.description ?? '');
    expect(texts.some((t) => /Потеряно \d{1,3}\s\d{3} энергии/.test(t))).toBe(true);
    expect(texts.filter((t) => /\d{5,}|[{}]|[a-z]_[a-z]|undefined|NaN/.test(t))).toEqual([]);
  });
});
