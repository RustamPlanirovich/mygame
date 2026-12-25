/** Уведомления с сервера в партии (bigplan 77): повтор не двоится, пачка называется одной строкой, чужая ссылка не нажимается. */
import { describe, expect, it } from 'vitest';
import type { Notification } from '../core/gameTypes';
import { NOTICE_LIMIT } from '../core/systems/noticeLog';
import type { PlayerNoticePayload } from '../utils/serverStream';
import { mergeNotices } from './playerNotices';

const NOW = 1_800_000_000_000;
const incoming = (id: number, over: Partial<PlayerNoticePayload> = {}): PlayerNoticePayload => ({
  id: String(id), tone: 'success', title: `Продано ${id}`, message: 'Руда', createdAt: NOW - 1_000_000 + id, ...over,
});
const old = (id: string, timestamp: number): Notification => ({ id, type: 'info', title: id, message: '', timestamp, read: true });

describe('уведомления с сервера', () => {
  it('одно показывается само: время — сейчас', () => {
    const [first, ...rest] = mergeNotices([old('a', NOW - 5)], [incoming(7)], NOW)!;
    expect(first).toMatchObject({ id: 'srv_7', title: 'Продано 7', timestamp: NOW });
    expect(rest).toHaveLength(1);
  });

  it('пачка: сверху одна строка со ссылкой в журнал, остальные — своим временем и по порядку', () => {
    const list = mergeNotices([old('a', NOW - 500)], [incoming(1), incoming(2), incoming(3)], NOW)!;
    expect(list[0]).toMatchObject({ timestamp: NOW, link: { to: 'journal', tab: 'messages' } });
    expect(list[0].title).toContain('3');
    expect(list.filter((n) => n.timestamp === NOW)).toHaveLength(1);
    expect(list.map((n) => n.id).slice(1)).toEqual(['a', 'srv_3', 'srv_2', 'srv_1']);
  });

  it('биржа шлёт товар и числа знаками подстановки, а ссылка доводит до вкладки внутри «Игроков» (bigplan 77)', () => {
    const [notice] = mergeNotices([], [incoming(5, {
      message: 'Продажа «{steel}»: {100} за {980} ₡.', link: { to: 'market', tab: 'global', players: 'vault', good: 'steel' } as never,
    })], NOW)!;
    expect(notice.message).toBe('Продажа «Сталь»: 100 за 980 ₡.');
    expect(notice.link).toEqual({ to: 'market', tab: 'global', players: 'vault', good: 'steel' });
  });

  it('пришедшее второй раз не двоится', () => {
    const once = mergeNotices([], [incoming(1)], NOW)!;
    expect(mergeNotices(once, [incoming(1)], NOW + 10)).toBeNull();
    expect(mergeNotices(once, [incoming(1), incoming(2)], NOW + 10)).toHaveLength(2);
  });

  it('список не растёт без предела, а незнакомая ссылка отбрасывается вместе с нажатием, не с текстом', () => {
    const many = Array.from({ length: NOTICE_LIMIT }, (_, i) => old(`o${i}`, NOW - i - 1));
    const list = mergeNotices(many, [incoming(9, { link: { to: 'moon' } as never })], NOW)!;
    expect(list).toHaveLength(NOTICE_LIMIT);
    expect(list[0]).toMatchObject({ id: 'srv_9' });
    expect(list[0].link).toBeUndefined();
  });
});
