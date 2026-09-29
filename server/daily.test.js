/**
 * Карта дня (Scens/19, этап 7): день один на всех (UTC), seed детерминирован и не нулевой,
 * счёт проверяется по форме, «вчера» считается через границу месяца.
 */
import { describe, expect, it } from 'vitest';
import { DAILY_SCORE_CAP, dailyDay, dailySeed, previousDay, sanitizeScore } from './daily.js';

describe('карта дня', () => {
  it('день — по UTC, а не по локальному времени', () => {
    expect(dailyDay(Date.UTC(2026, 8, 30, 23, 59))).toBe('2026-09-30');
    expect(dailyDay(Date.UTC(2026, 9, 1, 0, 0))).toBe('2026-10-01');
  });

  it('seed один и тот же для одного дня, разный для соседних, всегда ≥ 1', () => {
    expect(dailySeed('2026-09-30')).toBe(dailySeed('2026-09-30'));
    expect(dailySeed('2026-09-30')).not.toBe(dailySeed('2026-10-01'));
    for (const d of ['2026-01-01', '2026-09-30', '2030-12-31']) expect(dailySeed(d)).toBeGreaterThanOrEqual(1);
  });

  it('вчера — через границу месяца и года', () => {
    expect(previousDay('2026-10-01')).toBe('2026-09-30');
    expect(previousDay('2027-01-01')).toBe('2026-12-31');
  });

  it('счёт: число в [0, потолок] с двумя знаками, мусор — null', () => {
    expect(sanitizeScore(13.579)).toBe(13.58);
    expect(sanitizeScore('42')).toBe(42);
    expect(sanitizeScore(-1)).toBeNull();
    expect(sanitizeScore('нет')).toBeNull();
    expect(sanitizeScore(Infinity)).toBeNull();
    expect(sanitizeScore(1e12)).toBe(DAILY_SCORE_CAP);
  });
});
