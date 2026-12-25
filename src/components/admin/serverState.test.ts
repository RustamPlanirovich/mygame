import { describe, expect, it } from 'vitest';
import { backupState } from './serverState';

const now = new Date(2026, 11, 25, 12, 0).getTime();
const mark = (hoursAgo: number) => ({ at: new Date(now - hoursAgo * 3_600_000).toISOString(), bytes: 5 * 1024 * 1024, copies: 3 });

describe('копия базы', () => {
  it('ночная — в порядке', () => {
    expect(backupState(mark(8), now)).toEqual({ text: 'сегодня, 04:00', stale: false, hint: 'хранится копий: 3, 5.0 МБ' });
  });
  it('пропущенная ночь — уже тревога, но не раньше', () => {
    expect(backupState(mark(30), now).stale).toBe(false);
    expect(backupState(mark(37), now).stale).toBe(true);
  });
  it('нет отметки — не «всё хорошо»', () => {
    expect(backupState(null, now)).toMatchObject({ text: 'неизвестно', stale: true });
  });
});
