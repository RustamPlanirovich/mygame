import { describe, expect, it } from 'vitest';
import type { Notification } from '../gameTypes';
import { D } from '../math/format';
import { EVENT_CONFIGS } from '../constants/randomEvents';
import {
  NOTICE_LIMIT,
  foldNotices,
  keepNotices,
  markRead,
  missedCount,
  noticeMatches,
  noticePlace,
  noticesOfPastRun,
  olderEvents,
  waveNotice,
  withAwayNotice,
} from './noticeLog';

const NOW = 1_800_000_000_000;
const MIN = 60_000;
const n = (id: string, minutesAgo: number, over: Partial<Notification> = {}): Notification => ({
  id, type: 'info', title: id, message: '', timestamp: NOW - minutesAgo * MIN, read: false, ...over,
});

describe('сколько помнить', () => {
  it('сотня волн не вытесняет выработанную жилу', () => {
    const waves = Array.from({ length: NOTICE_LIMIT }, (_, i) => n(`w${i}`, i * 2, { title: 'Волна отбита' }));
    const kept = keepNotices([...waves, n('Месторождение выработано', 400)]);
    expect(kept).toHaveLength(NOTICE_LIMIT);
    expect(kept.at(-1)!.title).toBe('Месторождение выработано');
    // Свежие волны на месте, ушла самая старая.
    expect(kept[0].id).toBe('w0');
    expect(kept.some((x) => x.id === `w${NOTICE_LIMIT - 1}`)).toBe(false);
  });

  it('разные сообщения уходят с конца, предел держится', () => {
    const kept = keepNotices(Array.from({ length: NOTICE_LIMIT + 20 }, (_, i) => n(`x${i}`, i)));
    expect(kept).toHaveLength(NOTICE_LIMIT);
    expect(kept.at(-1)!.id).toBe(`x${NOTICE_LIMIT - 1}`);
  });

  it('приписанное в конец встаёт по времени и не обрезается первым', () => {
    const old = Array.from({ length: NOTICE_LIMIT }, (_, i) => n(`x${i}`, i + 1));
    expect(keepNotices([...old, n('стройка началась', 0)])[0].id).toBe('стройка началась');
  });

  it('новый забег: запись остаётся, ссылка на клетку прежней базы — нет', () => {
    const [vein, trade] = noticesOfPastRun([
      n('vein', 1, { tile: '1,2', link: { to: 'tile', key: '1,2' } }),
      n('trade', 2, { link: { to: 'market', tab: 'global' } }),
    ]);
    expect(vein).toMatchObject({ id: 'vein' });
    expect(vein.tile ?? vein.link).toBeUndefined();
    expect(trade.link).toEqual({ to: 'market', tab: 'global' });
  });
});

describe('что игрок ещё не видел', () => {
  it('прочитанное и рядовое не считаются', () => {
    const list = [n('a', 1), n('b', 2, { read: true }), n('c', 3, { routine: true })];
    expect(missedCount(list)).toBe(1);
    const read = markRead(list, new Set(['a']));
    expect(missedCount(read)).toBe(0);
    expect(read[2].read).toBe(false);
    // Нечего менять — та же ссылка: на список подписан экран.
    expect(markRead(read, new Set(['a']))).toBe(read);
    expect(markRead(read, null).every((x) => x.read)).toBe(true);
  });
});

describe('как разложить', () => {
  it('фильтр: тревоги, случайные события, игроки', () => {
    const attack = n('a', 1, { type: 'attack' });
    const event = n('e', 1, { title: EVENT_CONFIGS.meteor_shower.title });
    const deal = n('srv_7', 1);
    const by = (filter: Parameters<typeof noticeMatches>[1]) => [attack, event, deal].filter((x) => noticeMatches(x, filter)).map((x) => x.id);
    expect(by('all')).toHaveLength(3);
    expect(by('alarm')).toEqual(['a']);
    expect(by('event')).toEqual(['e']);
    expect(by('players')).toEqual(['srv_7']);
  });

  it('постройки и волны вперемешку складываются, разные сделки — нет', () => {
    const built = (id: string, ago: number) => n(id, ago, { title: 'Здание построено', message: id, routine: true });
    const rows = foldNotices([
      built('1', 1), n('Волна', 2, { routine: true }), built('2', 3), n('Волна', 4, { routine: true }), built('3', 5),
      n('s1', 6, { title: 'Продано', message: 'Руда' }), n('s2', 7, { title: 'Продано', message: 'Лёд' }),
    ]);
    expect(rows.map(({ head, rest }) => [head.title, rest.length + 1])).toEqual([
      ['Здание построено', 3], ['Волна', 2], ['Продано', 1], ['Продано', 1],
    ]);
  });

  it('вчерашнее с сегодняшним не складывается', () => {
    const rows = foldNotices([n('a', 1, { title: 'Волна', routine: true }), n('b', 600, { title: 'Волна', routine: true })]);
    expect(rows).toHaveLength(2);
  });

  it('старая история событий остаётся, а свежая не двоится', () => {
    const history = [
      { type: 'meteor_shower' as const, timestamp: NOW - 5 * MIN, title: 'новое' },
      { type: 'meteor_shower' as const, timestamp: NOW - 90 * MIN, title: 'старое', details: 'руда' },
    ];
    expect(olderEvents([n('a', 1), n('b', 60)], history)).toMatchObject([{ title: 'старое', message: 'руда', read: true }]);
    expect(olderEvents([], history)).toHaveLength(2);
  });
});

describe('куда ведёт и чем кончилось', () => {
  it('точное место важнее клетки, клетка — раздела', () => {
    const link = { to: 'market', tab: 'spot' } as const;
    expect(noticePlace({ link, tile: '1,1', section: 'combat' })).toBe(link);
    expect(noticePlace({ tile: '1,1', section: 'combat' })).toEqual({ to: 'tile', key: '1,1' });
    expect(noticePlace({ section: 'combat' })).toEqual({ to: 'section', section: 'combat' });
    expect(noticePlace({})).toBeNull();
  });

  it('волна: исход — в заголовке, потери и угроза — в тексте, плашкой не показываем', () => {
    const wave = (lostShare: number, threatAfter = 5) =>
      waveNotice({ power: 2, lostShare, threatBefore: 4, threatAfter, credits: D(1234) });
    expect(wave(0)).toMatchObject({ title: 'Волна отбита без потерь', type: 'info', read: true, routine: true });
    expect(wave(0).message).toMatch(/\+1\s234 ₡ · угроза 4 → 5$/);
    expect(wave(0.4, 4).title).toBe('Волна отбита');
    expect(wave(0.4, 4).message).toMatch(/корпус потерял 40\s?%/);
    expect(wave(0.4, 4).message).not.toContain('угроза');
    expect(wave(1, 3)).toMatchObject({ title: 'Волна разбила корпус', type: 'warning' });
  });
});

/** Плашку показывают у записей свежее этого (FRESH_MS в components/game/Toasts.tsx). */
const TOAST_MS = 10_000;
const quietNote = (id: string, timestamp: number): Notification => ({ id, type: 'success', title: id, message: '', timestamp, read: false });
const TALE = { title: 'Вас не было 8 ч', message: 'Стоит сейчас: сталь' };

describe('рассказ об отлучке в журнале (bigplan 77)', () => {
  const old = quietNote('старое', NOW - 9_000_000);
  const during = [quietNote('улучшение 1', NOW), quietNote('улучшение 2', NOW - 5)];
  const log = withAwayNotice([...during, old], [old], TALE, NOW);

  it('лежит первым, теми же словами, и сам плашкой не всплывает', () => {
    expect(log[0]).toMatchObject({ ...TALE, read: true });
    expect(NOW - log[0].timestamp).toBeGreaterThan(TOAST_MS);
  });

  it('законченное без игрока — без плашек, а прежние записи не тронуты', () => {
    for (const n of log.slice(1, 3)) expect(NOW - n.timestamp).toBeGreaterThan(TOAST_MS);
    expect(log[3]).toBe(old);
    expect(log).toHaveLength(4);
  });

  it('журнал не растёт сверх предела', () => {
    const full = Array.from({ length: NOTICE_LIMIT }, (_, i) => quietNote(`n${i}`, i));
    expect(withAwayNotice(full, full, TALE, NOW)).toHaveLength(NOTICE_LIMIT);
  });
});
