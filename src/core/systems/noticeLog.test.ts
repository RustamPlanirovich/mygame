import { describe, expect, it } from 'vitest';
import type { Notification } from '../gameTypes';
import { NOTICE_LIMIT, withAwayNotice } from './noticeLog';

const NOW = 10_000_000;
const note = (id: string, timestamp: number): Notification => ({ id, type: 'success', title: id, message: '', timestamp, read: false });
/** Плашку показывают у записей свежее этого (components/game/Toasts.tsx). */
const TOAST_MS = 30_000;
const TALE = { title: 'Вас не было 8 ч', message: 'Стоит сейчас: сталь' };

describe('рассказ об отлучке в журнале (bigplan 77)', () => {
  const old = note('старое', NOW - 9_000_000);
  const during = [note('улучшение 1', NOW), note('улучшение 2', NOW - 5)];
  const log = withAwayNotice([...during, old], [old], TALE, NOW);

  it('лежит первым, теми же словами, и сам плашкой не всплывает', () => {
    expect(log[0]).toMatchObject({ ...TALE, read: false });
    expect(NOW - log[0].timestamp).toBeGreaterThan(TOAST_MS);
  });

  it('законченное без игрока — без плашек, а прежние записи не тронуты', () => {
    for (const n of log.slice(1, 3)) expect(NOW - n.timestamp).toBeGreaterThan(TOAST_MS);
    expect(log[3]).toBe(old);
    expect(log).toHaveLength(4);
  });

  it('журнал не растёт сверх предела', () => {
    const full = Array.from({ length: NOTICE_LIMIT }, (_, i) => note(`n${i}`, i));
    expect(withAwayNotice(full, full, TALE, NOW)).toHaveLength(NOTICE_LIMIT);
  });
});
