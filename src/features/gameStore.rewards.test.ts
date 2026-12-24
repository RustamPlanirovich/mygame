/**
 * Награды на настоящем сторе (аудит 12.2026, пп. 46, 48, 138): ежедневная, контейнер, сигнал и
 * поручение кладут на склад сколько поместится, остаток отдают кредитами, и сообщение называет
 * фактическое; новый день и контейнеры наступают при открытой вкладке.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { D } from '../core/math/format';
import type { ActiveSignal } from '../core/gameTypes';
import { useGameStore } from './gameStore';
import { getSignalRewardDescription } from '../utils/signalHelpers';

const S = () => useGameStore.getState();
const inBuffer = (r: 'ore' | 'ice' | 'carbon' | 'dark_matter') => D(S().grid.buffers.base?.[r] ?? '0').toNumber();
const HOUR = 3600_000;

function withOre(amount: number) {
  useGameStore.setState((s) => ({
    grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, ore: String(amount) } } },
  }));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2026, 11, 1, 12));
  S().resetGame();
  // Сброс игры награды не трогает (это счёт входов, а не прогресс) — день и запас задаём сами.
  useGameStore.setState((s) => ({
    retention: {
      ...s.retention,
      dailyLogin: { ...s.retention.dailyLogin, rewards: [], lastLoginDate: '', currentDay: 1, currentStreak: 0 },
      timeBasedRewards: { ...s.retention.timeBasedRewards, containers: [], lastCollectionTime: Date.now() },
    },
  }));
  S().checkAndUpdateDailyLogin();
  useGameStore.setState((s) => ({ galaxies: { ...s.galaxies, notifications: [] } }));
});
afterEach(() => vi.useRealTimers());

describe('награда при полном складе', () => {
  it('ежедневная: руда ложится до потолка, остаток — кредитами, в сообщении фактическое', () => {
    useGameStore.setState((s) => ({
      retention: { ...s.retention, dailyLogin: { ...s.retention.dailyLogin, currentDay: 6 } },
    }));
    const cap = S().resources.ore.max.toNumber();
    withOre(cap - 100);
    const credits = S().currency.credits;

    S().claimDailyReward(6);

    expect(inBuffer('ore')).toBe(cap);
    // 75 000 награды + остаток руды, льда и углерода по половине базовой цены.
    const iceCap = S().resources.ice.max.toNumber();
    const carbonCap = S().resources.carbon.max.toNumber();
    const swap = (10000 - 100) * 2 * 0.5 + Math.floor((5000 - iceCap) * 3 * 0.5) + (3000 - carbonCap) * 4 * 0.5;
    expect(S().currency.credits.sub(credits).toNumber()).toBe(75000 + swap);
    const note = S().galaxies.notifications[0].message;
    expect(note).toContain('Руда 100');
    expect(note).toContain('не поместилось');
  });

  it('контейнер и сигнал не переполняют буфер', () => {
    const cap = S().resources.ore.max.toNumber();
    withOre(cap);
    vi.advanceTimersByTime(4 * HOUR);
    S().refreshRetention();
    const box = S().retention.timeBasedRewards.containers[0];
    let credits = S().currency.credits;
    S().collectTimeBasedReward(box.id);
    expect(inBuffer('ore')).toBe(cap);
    expect(S().currency.credits.sub(credits).gt(box.rewards.credits!)).toBe(true);

    const signal: ActiveSignal = {
      id: 'sig', type: 'lucky_find', position: { x: 0.5, y: 0.5 }, spawnedAt: Date.now(),
      expiresAt: Date.now() + 15000, duration: 15000, claimed: false,
      reward: { type: 'resources', resources: { ore: D(500) }, credits: D(10) },
    };
    useGameStore.setState((s) => ({ signalInterception: { ...s.signalInterception, activeSignal: signal } }));
    credits = S().currency.credits;
    S().claimSignal('sig');
    expect(inBuffer('ore')).toBe(cap);
    expect(S().currency.credits.sub(credits).toNumber()).toBe(10 + 500);
    expect(S().galaxies.notifications[0].message).toContain('500 ₡');
  });
});

describe('«Тайник» и энергия (bigplan 71)', () => {
  /** Пришёл сигнал «Тайник с ресурсами»: пять минут нынешней выработки. */
  const cacheAt = (energyHeld: number, ore: number) => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    useGameStore.setState((s) => ({
      resources: {
        ...Object.fromEntries(Object.entries(s.resources).map(([id, r]) => [id, { ...r, production: D(0) }])) as typeof s.resources,
        ore: { ...s.resources.ore, production: D(ore) },
        energy: { ...s.resources.energy, production: D(110), max: D(850) },
      },
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: String(energyHeld) } } },
      signalInterception: { ...s.signalInterception, signalsEnabled: true, activeSignal: null, nextSignalAt: 0 },
    }));
    S().spawnNewSignal();
    vi.restoreAllMocks();
    return S().signalInterception;
  };

  it('обещает энергии не больше, чем примет накопитель', () => {
    const { activeSignal } = cacheAt(600, 2);
    expect(activeSignal?.type).toBe('resource_cache');
    expect(activeSignal?.reward.resources?.energy?.toNumber()).toBe(250);
    expect(activeSignal?.reward.resources?.ore?.toNumber()).toBe(600);
  });

  it('при полном накопителе об энергии молчит, остальное отдаёт', () => {
    expect(Object.keys(cacheAt(850, 2).activeSignal?.reward.resources ?? {})).toEqual(['ore']);
  });

  it('пустой «Тайник» не приходит: следующий сигнал — в свой срок', () => {
    const { activeSignal, nextSignalAt } = cacheAt(850, 0);
    expect(activeSignal).toBeNull();
    expect(nextSignalAt).toBeGreaterThan(Date.now());
  });
});

describe('«Золотая комета» по главам (bigplan 72)', () => {
  /** Комета пришла и поймана. Возвращает обещанное на плашке, пришедшее на счёт и сообщение. */
  const comet = () => {
    // Меньше шанса кометы — выпадает она; место на карте от того же числа.
    vi.spyOn(Math, 'random').mockReturnValue(0.01);
    useGameStore.setState((s) => ({
      signalInterception: { ...s.signalInterception, signalsEnabled: true, activeSignal: null, nextSignalAt: 0 },
    }));
    S().spawnNewSignal();
    vi.restoreAllMocks();
    const { id, type, reward } = S().signalInterception.activeSignal!;
    expect(type).toBe('golden_comet');
    const label = getSignalRewardDescription(reward);
    const { credits, researchPoints } = S().currency;
    const dark = inBuffer('dark_matter');
    S().claimSignal(id);
    return {
      label,
      credits: S().currency.credits.sub(credits).toNumber(),
      research: S().currency.researchPoints.sub(researchPoints).toNumber(),
      dark: inBuffer('dark_matter') - dark,
      message: S().galaxies.notifications[0].message,
    };
  };
  const chapter = (prestigeCount: number, ascensionCount = 0) => {
    S().resetGame();
    useGameStore.setState((s) => ({
      prestige: { ...s.prestige, prestigeCount },
      ascension: { ...s.ascension, ascensionCount },
      resources: Object.fromEntries(Object.entries(s.resources).map(([id, r]) => [id, { ...r, production: D(0), max: D(1e6) }])) as typeof s.resources,
    }));
  };

  it('на плашке ровно то, что придёт на счёт', () => {
    chapter(0);
    expect(comet()).toMatchObject({ label: '2.04K ₡, 2 очка исследований', credits: 2_040, research: 2, dark: 0 });
    chapter(6);
    const last = comet();
    expect(last).toMatchObject({ label: '100.00K ₡, 100 очков исследований, 10 тёмной материи', credits: 100_000, research: 100, dark: 10 });
    expect(last.message).toContain('100.00K ₡');
  });

  it('после вознесения глава — по престижам круга, дальше седьмой не растёт', () => {
    chapter(0, 1);
    expect(comet().credits).toBe(2_040);
    chapter(15);
    expect(comet().credits).toBe(100_000);
  });

  it('в «Карте дня» кредиты кометы — из первой главы, кем бы ни был игрок', () => {
    chapter(12);
    S().startDailyRun('2026-12-24', 42);
    expect(comet().credits).toBe(2_040);
  });
});

describe('открытая вкладка (аудит 12.2026, п. 48)', () => {
  it('новый день и контейнеры наступают сами, а сессия не начинается заново', () => {
    S().claimDailyReward(1);
    const { sessionsCount, currentSessionStart } = S().retention.stats;

    vi.advanceTimersByTime(24 * HOUR);
    S().refreshRetention();

    expect(S().retention.dailyLogin.currentDay).toBe(2);
    expect(S().retention.dailyLogin.currentStreak).toBe(2);
    expect(S().retention.timeBasedRewards.containers).toHaveLength(2);
    expect(S().retention.stats).toMatchObject({ sessionsCount, currentSessionStart });
  });

  it('пока ничего не наступило, состояние не меняется вовсе', () => {
    const before = S().retention;
    vi.advanceTimersByTime(HOUR);
    S().refreshRetention();
    expect(S().retention).toBe(before);
  });
});
