/**
 * «Скачок энергии» и накопитель (bigplan 71): игрок читал «получено 439 энергии» и тут же
 * «пропало 436» — событие приходило к полному накопителю и не давало ничего.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameState } from '../gameTypes';
import { INITIAL_RESOURCES } from '../constants/initialState';
import { EVENT_CONFIGS } from '../constants/randomEvents';
import { D } from '../math/format';
import { applyEventEffects, eventText, generateRandomEvent } from './randomEventEffects';

/** Состояние, которого хватает генератору событий: склад, платформы и открытые технологии. */
const base = (energy: number, cap: number): GameState => ({
  resources: { ...INITIAL_RESOURCES, energy: { ...INITIAL_RESOURCES.energy, amount: D(energy), max: D(cap) } },
  grid: { buffers: { base: { energy: String(energy) } } },
  currency: { credits: D(0), researchPoints: D(0), influence: D(0) },
  galaxies: { platforms: [] },
  research: { technologies: {} },
  prestige: { prestigeCount: 0, blueprints: {} },
  signalInterception: { activeBoosts: [] },
  randomEvents: { eventHistory: [] },
}) as unknown as GameState;

/** Повторяемая случайность: перебираем все виды событий, а не ждём удачи. */
const seeded = () => {
  let x = 1;
  vi.spyOn(Math, 'random').mockImplementation(() => {
    x = (x * 16807) % 2147483647;
    return x / 2147483647;
  });
};
describe('«не чаще, чем раз в» (bigplan 77)', () => {
  it('событие, бывшее недавно, не выпадает, пока не выйдет его срок', () => {
    const type = 'power_surge';
    const { minInterval } = EVENT_CONFIGS[type];
    expect(minInterval).toBeGreaterThan(0);
    const after = (ago: number) => surges({ ...base(100, 850), randomEvents: { eventHistory: [{ type, title: '', timestamp: Date.now() - ago }] } } as unknown as GameState);
    expect(after(minInterval - 10_000)).toEqual([]);
    expect(after(minInterval + 10_000).length).toBeGreaterThan(0);
  });
});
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

/** Все события этого вида за пятьсот попыток. */
const eventsOf = (type: string, state: GameState) => {
  seeded();
  return Array.from({ length: 500 }, () => generateRandomEvent(state)!).filter((e) => e?.type === type);
};

describe('что дало событие (bigplan 74)', () => {
  it('аномалия говорит, чем кончилась, — во всех четырёх исходах', () => {
    const state = base(500, 1000);
    for (const id of ['ore', 'copper', 'steel'] as const) state.resources[id] = { ...INITIAL_RESOURCES[id], amount: D(300), max: D(1000) };
    Object.assign(state.grid.buffers.base, { ore: '300', copper: '300', steel: '300' });
    const texts = new Set(eventsOf('cosmic_anomaly', state).map((e) => eventText(e, applyEventEffects(state, e).note)));
    expect([...texts].sort()).toEqual([
      'Обнаружена пространственная аномалия! Получено 200 очков исследований.',
      'Обнаружена пространственная аномалия! Получено: 100 руды, 80 меди, 60 стали.',
      'Обнаружена пространственная аномалия! Потеряно: 50 руды, 40 меди.',
      'Обнаружена пространственная аномалия! Производство базы ×1.5 на 1м 00с.',
    ].sort());
  });

  it('отняло столько, сколько написано: больше, чем было, потерять нельзя', () => {
    const poor = base(20, 1000);
    poor.resources.ore = { ...INITIAL_RESOURCES.ore, amount: D(12), max: D(1000) };
    Object.assign(poor.grid.buffers.base, { ore: '12' });
    expect(new Set(eventsOf('power_outage', poor).map((e) => e.description))).toEqual(new Set(['Перегрузка энергосети! Потеряно 20 энергии.']));
    const losses = eventsOf('cosmic_anomaly', poor).filter((e) => e.effects?.resourceLoss);
    expect(new Set(losses.map((e) => e.description))).toEqual(new Set(['Обнаружена пространственная аномалия! Потеряно: 12 руды.']));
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
