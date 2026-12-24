import { describe, expect, it } from 'vitest';
import { clockText, copyName, gameTitle, partyLine, versionNote, whenText, type PartySummary } from './saveTexts';

const party: PartySummary = { chapter: 3, buildings: 35, credits: '96543.21', qp: 8, sandbox: false };

describe('партия одной строкой', () => {
  it('копия — с кредитами, игра — с QP', () => {
    expect(partyLine(party)).toBe('Глава 3 · 35 зданий · 96.54K ₡');
    expect(partyLine(party, { money: false })).toBe('Глава 3 · 35 зданий · 8 QP');
  });

  it('чего в сейве нет, о том молчит', () => {
    expect(partyLine(undefined)).toBe('');
    expect(partyLine({ chapter: null, buildings: null, credits: null, qp: null, sandbox: false })).toBe('');
    expect(partyLine({ ...party, chapter: null, credits: null })).toBe('35 зданий');
    expect(partyLine({ ...party, credits: '512.4' })).toBe('Глава 3 · 35 зданий · 512 ₡');
    expect(partyLine({ ...party, qp: 0 }, { money: false })).toBe('Глава 3 · 35 зданий');
  });

  it('песочница называется песочницей, а не главой', () => {
    expect(partyLine({ ...party, sandbox: true, buildings: 1 })).toBe('Песочница · 1 здание · 96.54K ₡');
  });
});

describe('когда записано', () => {
  const now = new Date(2026, 11, 24, 22, 30).getTime();
  const at = (...args: [number, number, number, number, number]) => new Date(...args).getTime();

  it('сегодня и вчера — словом', () => {
    expect(whenText(at(2026, 11, 24, 0, 5), now)).toBe('сегодня, 00:05');
    expect(whenText(at(2026, 11, 23, 23, 55), now)).toBe('вчера, 23:55');
  });

  it('раньше — датой, год только чужой', () => {
    expect(whenText(at(2026, 11, 22, 18, 30), now)).toBe('22.12, 18:30');
    expect(whenText(at(2025, 11, 24, 18, 30), now)).toBe('24.12.2025, 18:30');
  });

  it('в журнале сегодняшнее — одним временем, вчерашнее — с днём', () => {
    expect(clockText(at(2026, 11, 24, 21, 51), now)).toBe('21:51');
    expect(clockText(at(2026, 11, 23, 21, 51), now)).toBe('вчера, 21:51');
  });

  it('негодная дата — пустая строка, а не «Invalid Date»', () => {
    expect(whenText(null, now)).toBe('');
    expect(whenText('вчера', now)).toBe('');
  });
});

it('имя игры дня — с русской датой, остальные — как назвал игрок', () => {
  expect(gameTitle('Карта дня 2026-12-24')).toBe('Карта дня 24.12.2026');
  expect(gameTitle('Вторая партия')).toBe('Вторая партия');
});

it('причина версии названа, только когда она необычная', () => {
  expect(versionNote('autosave')).toBe('');
  expect(versionNote('takeover')).toBe('до перехода в другую партию');
});

it('имя копии называет главу и время', () => {
  expect(copyName(3, new Date(2026, 11, 24, 9, 5).getTime())).toBe('Глава 3, 24.12 в 09:05');
});
