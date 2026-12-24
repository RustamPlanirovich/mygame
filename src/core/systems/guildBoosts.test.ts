/** Усиления гильдии: сроки, сила, часы игрока (docs/GUILD_TREASURY_PLAN.md). */
import { describe, expect, it } from 'vitest';
import type { GuildBoostsDTO } from '../gameTypes.market';
import {
  averageGuildMultiplier, guildBoostsForMe, guildBoostStrength, guildMultiplier, nextGuildBoostChange, readSavedGuildBoosts,
} from './guildBoosts';

const HOUR = 3_600_000;
const boost = (from: number, until: number, strength = 10, kind: 'production' | 'research' | 'fee' = 'production') => ({ kind, strength, from, until });

describe('сроки', () => {
  const list = [boost(HOUR, 2 * HOUR), boost(2 * HOUR, 3 * HOUR, 4)];

  it('действует с начала и до конца, следующее подхватывает ровно на стыке', () => {
    expect([0, HOUR, 2 * HOUR - 1, 2 * HOUR, 3 * HOUR].map((t) => guildMultiplier(list, 'production', t))).toEqual([1, 1.1, 1.1, 1.04, 1]);
    expect(guildMultiplier(list, 'research', HOUR)).toBe(1);
  });

  it('одинаковые не складываются — берётся сильнейшее', () => {
    expect(guildBoostStrength([boost(0, 9, 6), boost(0, 9, 10), boost(0, 9, 2)], 'production', 5)).toBe(10);
  });

  it('ближайшая смена — начало или конец, прошедшие не в счёт', () => {
    expect([0, HOUR, 2.5 * HOUR, 3 * HOUR].map((t) => nextGuildBoostChange(list, t))).toEqual([HOUR, 2 * HOUR, 3 * HOUR, null]);
  });
});

describe('среднее за отсутствие', () => {
  it('усиление кончилось посреди отрезка — остаток без него', () => {
    expect(averageGuildMultiplier([boost(-HOUR, HOUR)], 'production', 0, 4 * HOUR)).toBeCloseTo((1.1 + 3) / 4, 12);
  });
  it('два подряд, пауза и чужой вид', () => {
    const list = [boost(-HOUR, HOUR), boost(2 * HOUR, 3 * HOUR, 20), boost(0, 9 * HOUR, 50, 'research')];
    expect(averageGuildMultiplier(list, 'production', 0, 4 * HOUR)).toBeCloseTo((1.1 + 1 + 1.2 + 1) / 4, 12);
  });
  it('без усилений и на пустом отрезке', () => {
    expect(averageGuildMultiplier([], 'production', 0, HOUR)).toBe(1);
    expect(averageGuildMultiplier([boost(0, HOUR)], 'production', 5, 5)).toBe(1.1);
  });
});

describe('ответ сервера', () => {
  const dto = (patch: Partial<GuildBoostsDTO['active'][number]> = {}): GuildBoostsDTO => ({
    serverNow: 1000 * HOUR, slots: 1, activeMembers: 1, hours: 24, maxHours: 72, offers: [], log: [],
    active: [{ kind: 'production', strength: 4, startsAt: 999 * HOUR, endsAt: 1001 * HOUR, forMe: true, ...patch }],
  });

  it('сроки переводятся в часы игрока, даже если они врут на полдня', () => {
    const receivedAt = 1012 * HOUR;
    expect(guildBoostsForMe(dto(), receivedAt)).toEqual([boost(1011 * HOUR, 1013 * HOUR, 4)]);
  });
  it('купленное до вступления и незнакомый вид не действуют', () => {
    expect(guildBoostsForMe(dto({ forMe: false }), 0)).toEqual([]);
    expect(guildBoostsForMe(dto({ kind: 'constructor' as 'fee' }), 0)).toEqual([]);
    expect(guildBoostsForMe(null, 0)).toEqual([]);
  });
});

it('из сейва берутся только целые записи', () => {
  const good = boost(0, HOUR);
  const bad = [null, 5, {}, { ...good, strength: 1e9 }, { ...good, strength: '10' }, { ...good, until: 0 }, { ...good, from: null }, { ...good, kind: 'toString' }];
  expect(readSavedGuildBoosts([...bad, good])).toEqual([good]);
  expect(readSavedGuildBoosts(undefined)).toEqual([]);
  expect(readSavedGuildBoosts('[]')).toEqual([]);
});
