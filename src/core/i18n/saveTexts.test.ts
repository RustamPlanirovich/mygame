import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  clockText, copyName, fileCopyName, gameTitle, newGameName, partyLine, saveFileName, tabCopyName, versionCopyName, versionNote, whenText,
  type PartySummary,
} from './saveTexts';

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
    expect(partyLine({ ...party, credits: '7.9' })).toBe('Глава 3 · 35 зданий · 7 ₡');
    expect(partyLine({ ...party, qp: 0 }, { money: false })).toBe('Глава 3 · 35 зданий');
  });

  it('у прежней версии — ещё QP и наигранное: по главе и зданиям соседние не различить (bigplan 77)', () => {
    expect(partyLine({ ...party, playedSeconds: 7500 }, { full: true })).toMatch(/^Глава 3 · 35 зданий · 96\.54K ₡ · 8 QP · наиграно 2/);
    expect(partyLine({ ...party, playedSeconds: 7500 })).not.toMatch(/QP|наиграно/);
    // Меньше минуты и «сервер не сказал» — молчим, а не «наиграно 0».
    expect(partyLine({ ...party, playedSeconds: 20 }, { full: true })).not.toContain('наиграно');
    expect(partyLine({ ...party, playedSeconds: null }, { full: true })).not.toContain('наиграно');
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
  expect(versionNote('prestige')).toBe('до престижа');
  expect(versionNote('other_tab')).toBe('запись другой вкладки');
  // Что открыли вместо этой партии, называет сервер; у старых записей имени нет.
  expect(versionNote('open', 'копии «До налёта»')).toBe('перед открытием копии «До налёта»');
  expect(versionNote('open', null)).toBe('перед открытием другой партии');
});

/** Все причины, которые умеет записать сервер, обязаны иметь слова: молчащая версия ничем не лучше прежней «takeover». */
it('у каждой необычной причины сервера есть слова (bigplan 77)', () => {
  const server = ['saves.js', 'save-history.js'].map((file) => readFileSync(new URL(`../../../server/${file}`, import.meta.url), 'utf8')).join('');
  for (const reason of ['open', 'other_tab', 'overwrite', 'prestige', 'ascension', 'sandbox', 'sandbox_exit', 'restart']) {
    expect(server, reason).toContain(`'${reason}'`);
    expect(versionNote(reason), reason).not.toBe('');
  }
});

it('имя копии называет главу и время', () => {
  const at = new Date(2026, 11, 24, 9, 5).getTime();
  expect(copyName(3, at)).toBe('Глава 3, 24.12 в 09:05');
  expect(tabCopyName(at)).toBe('С этой вкладки, 24.12 в 09:05');
  expect(fileCopyName(at)).toBe('Из файла, 24.12 в 09:05');
  expect(versionCopyName(new Date(at).toISOString())).toBe('Версия 24.12 в 09:05');
});

describe('имена, которые игра придумывает сама (bigplan 77)', () => {
  it('новая игра: номер свободен, даже если прежние переименовали или удалили', () => {
    expect(newGameName([])).toBe('Игра 1');
    expect(newGameName(['Главная'])).toBe('Игра 2');
    expect(newGameName(['Главная', 'Игра 3'])).toBe('Игра 4');
  });

  it('файл: игра, глава и время, без знаков, которых не принимает Windows', () => {
    const at = new Date(2026, 11, 25, 19, 22).getTime();
    expect(saveFileName('Главная', 5, at)).toBe('yggdrasil_Главная_глава-5_25.12.2026_19-22.json');
    expect(saveFileName('Карта: «A/B\\C»?', 1, at)).not.toMatch(/[:/\\?*"<>|«»]/);
  });
});
