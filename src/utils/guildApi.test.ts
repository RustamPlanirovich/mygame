/** Кто что может в гильдии и какими словами отвечает отказ (аудит 12.2026, п. 53). */
import { describe, expect, it } from 'vitest';
import { guildErrorText, guildRoom, memberActions } from './guildApi';

const allowed = (...args: Parameters<typeof memberActions>) =>
  Object.entries(memberActions(...args)).filter(([, can]) => can).map(([name]) => name);

describe('memberActions', () => {
  it('лидер: рядового повышает, офицеру передаёт гильдию или понижает, исключает обоих', () => {
    expect(allowed('leader', 'member', false)).toEqual(['promote', 'kick']);
    expect(allowed('leader', 'officer', false)).toEqual(['transfer', 'demote', 'kick']);
  });

  it('офицер управляет только рядовыми', () => {
    expect(allowed('officer', 'member', false)).toEqual(['promote', 'kick']);
    expect(allowed('officer', 'officer', false)).toEqual([]);
  });

  it('рядовой, сам себя и лидера — ничего', () => {
    expect(allowed('member', 'member', false)).toEqual([]);
    expect(allowed('leader', 'officer', true)).toEqual([]);
    expect(allowed('officer', 'leader', false)).toEqual([]);
    expect(allowed(undefined, 'member', false)).toEqual([]);
  });
});

it('guildRoom: «заполнена» — ровно тогда, когда откажет сервер', () => {
  expect(guildRoom({ memberCount: 12, maxMembers: 14 })).toEqual({ text: '12 из 14', full: false });
  expect(guildRoom({ memberCount: 14, maxMembers: 14 }).full).toBe(true);
});

describe('guildErrorText', () => {
  it('гильдия на паузе — без причины и без кода', () => {
    expect(guildErrorText({ error: 'GUILD_PAUSED' }, 403)).toBe('Гильдия сейчас не принимает новых участников и взносы.');
  });

  it('код превращает в фразу, незнакомый — в текст сервера', () => {
    expect(guildErrorText({ error: 'GUILD_FULL' }, 400)).toBe('В гильдии нет свободных мест.');
    expect(guildErrorText({ error: 'НОВЫЙ_КОД', message: 'Пояснение.' }, 400)).toBe('Пояснение.');
    expect(guildErrorText(null, 429)).toContain('Слишком много запросов');
    expect(guildErrorText({ error: 'INTERNAL' }, 500)).not.toContain('INTERNAL');
  });
});
