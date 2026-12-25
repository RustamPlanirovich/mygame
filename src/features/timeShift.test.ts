/**
 * Сроки базы двигаются все вместе (bigplan 77). Лежит рядом со стором: берёт партию, где заполнено каждое поле.
 */
import { describe, expect, it } from 'vitest';
import { futureShiftMs, shiftTimers } from '../core/systems/timeShift';
import { fullGameState } from './saveRoundtrip.fixture';

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;

/** Всё, что похоже на миг: число в пределах нескольких лет от «сейчас». */
function momentsOf(value: unknown, path = '', found = new Map<string, number>()): Map<string, number> {
  if (typeof value === 'number') {
    if (Math.abs(value - NOW) < 3 * 365 * 24 * HOUR) found.set(path, value);
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) momentsOf(item, path ? `${path}.${key}` : key, found);
  }
  return found;
}

/**
 * История: когда это было. Новый миг в партии обязан попасть либо сюда, либо в shiftTimers — иначе после перевода
 * часов он останется в будущем.
 */
const HISTORY = [
  /^lastTick$/,
  // Начало сеанса двигает freezeTimers: насовсем, а не вместе со сроками.
  /^(retention\.)?stats\.currentSessionStart$/,
  // Заход в игру записан по часам сервера (trustedNow): перевод часов компьютера его не касается.
  /^retention\.dailyLogin\.lastSeenAt$/,
  /^politics\.lastActivated\./,
  /^galaxies\.(notifications|lostPlatforms|platforms\.\d+\.(createdAt|builtAt))/,
  /^randomEvents\.(eventHistory\.|activeEvents\.\d+\.timestamp$)/,
  /^repeatableResearch\.history\./,
  // Настроение считается заново каждый шаг.
  /^culture\.happiness\./,
  /^icarus\.log\./,
  /^maps\./,
  /^achievements\./,
  /^megastructures\.built\./,
  /^endgame\./,
  /^prestige\./,
  /^ascension\./,
  /^artifacts\./,
];

describe('сдвиг сроков', () => {
  const full = fullGameState(NOW);

  it('каждый срок сдвинут ровно на столько, сколько просили; история стоит', () => {
    const before = momentsOf(full);
    const after = momentsOf({ ...full, ...shiftTimers(full, HOUR) });
    expect(before.size).toBeGreaterThan(20);
    const forgotten: string[] = [];
    for (const [path, at] of before) {
      const history = HISTORY.some((rule) => rule.test(path));
      if (after.get(path) !== (history ? at : at + HOUR)) forgotten.push(path);
    }
    expect(forgotten).toEqual([]);
  });

  it('туда и обратно — та же партия', () => {
    const there = { ...full, ...shiftTimers(full, HOUR) };
    expect({ ...there, ...shiftTimers(there, -HOUR) }).toEqual(full);
  });

  it('не назначенный срок остаётся нулём', () => {
    const idle = { ...full, expedition: { ...full.expedition, endsAt: 0 } };
    expect(shiftTimers(idle, HOUR).expedition.endsAt).toBe(0);
  });

  it('сейв из будущего возвращается на место, обычное расхождение часов не трогаем', () => {
    expect(futureShiftMs(NOW + 4 * HOUR, NOW)).toBe(-4 * HOUR);
    expect(futureShiftMs(NOW + 30_000, NOW)).toBe(0);
    expect(futureShiftMs(NOW - HOUR, NOW)).toBe(0);
  });
});
