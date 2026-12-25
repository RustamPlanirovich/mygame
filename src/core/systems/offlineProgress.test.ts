/**
 * Отсутствие: сколько времени зачли, когда об этом рассказать и что случилось само (bigplan 77).
 *
 * Сколько база сделала — в awayRun.test.ts (отрезки) и features/gameStore.away.test.ts (настоящая база): прежние
 * проверки «ставка × время × 75 %» описывали ровно то, из-за чего завод без сырья работал всю ночь.
 */

import { describe, expect, it } from 'vitest';
import { AWAY_NOW as NOW, emptyBaseAway } from './offlineProgress.fixture';
import { OFFLINE_MAX_SECONDS, computeOfflineMining, isWorthTelling } from './offlineProgress';
import { INITIAL_RETENTION } from '../constants/initialState';
import type { AwayState } from './offlineProgress';

const HOUR = 3600;
const reportOf = (...args: Parameters<typeof emptyBaseAway>) => computeOfflineMining(emptyBaseAway(...args))!.report;

describe('сколько времени зачли', () => {
  it('всё, но не больше потолка', () => {
    expect(reportOf(HOUR)).toMatchObject({ elapsedSeconds: HOUR, creditedSeconds: HOUR });
    expect(reportOf(30 * 24 * HOUR)).toMatchObject({ elapsedSeconds: 30 * 24 * HOUR, creditedSeconds: OFFLINE_MAX_SECONDS });
  });

  it('времени не прошло или оно испорчено — считать нечего', () => {
    for (const seconds of [0, -HOUR, Number.NaN, Infinity]) expect(computeOfflineMining(emptyBaseAway(seconds))).toBeNull();
  });
});

describe('когда показывать окно', () => {
  it('после десяти минут — всегда, даже если добавить нечего', () => {
    expect(isWorthTelling(reportOf(600))).toBe(true);
    expect(isWorthTelling(reportOf(599))).toBe(false);
  });

  it('от минуты до десяти — если есть что показать, короче минуты — никогда', () => {
    const gains = [{ resource: 'ore' as const, amount: emptyBaseAway(1).before.resources.ore.max, capped: false }];
    expect(isWorthTelling({ ...reportOf(120), gains })).toBe(true);
    expect(isWorthTelling({ ...reportOf(30), gains })).toBe(false);
  });
});

describe('что случилось само', () => {
  it('просроченные контракты: только принятые и только истёкшие за это время', () => {
    const contract = (acceptedAt: number, expiresAt: number) => ({ acceptedAt, expiresAt });
    const contracts = [
      contract(NOW - 5 * HOUR * 1000, NOW - 1000),
      contract(NOW - 5 * HOUR * 1000, NOW + 1000),
      contract(NOW - 5 * HOUR * 1000, NOW - 4 * HOUR * 1000),
      contract(0, NOW - 1000),
    ];
    expect(reportOf(HOUR, { market: { contracts } as unknown as AwayState['market'] }).contractsLost).toBe(1);
  });

  it('экспедиция вернулась', () => {
    const expedition = { active: true, kind: 'recon', endsAt: NOW - 1000, reward: null, lastReport: null } as AwayState['expedition'];
    expect(reportOf(HOUR, { expedition }).expeditionDone).toBe(true);
    expect(reportOf(HOUR, { expedition: { ...expedition, endsAt: NOW + 1000 } }).expeditionDone).toBe(false);
  });

  it('серия наград: прервалась, если не заходить больше двух суток, и не переводом часов', () => {
    const login = (hoursAgo: number, streak: number) => {
      const lastSeenAt = NOW - hoursAgo * HOUR * 1000;
      const lastLoginDate = new Date(lastSeenAt).toISOString().slice(0, 10);
      return { retention: { ...INITIAL_RETENTION, dailyLogin: { ...INITIAL_RETENTION.dailyLogin, currentStreak: streak, lastLoginDate, lastSeenAt } } };
    };
    expect(reportOf(49 * HOUR, login(49, 4)).streakLost).toBe(4);
    expect(reportOf(47 * HOUR, login(47, 4)).streakLost).toBe(0);
    // Серия из одного дня — ещё не серия.
    expect(reportOf(49 * HOUR, login(49, 1)).streakLost).toBe(0);
    const moved = { ...emptyBaseAway(49 * HOUR, login(49, 4)), calendarNow: NOW - 48 * HOUR * 1000 };
    expect(computeOfflineMining(moved)!.report.streakLost).toBe(0);
  });
});
