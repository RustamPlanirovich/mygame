/** Что администратор читает о персонажах: кто на самом деле работает и чем кончится выключение. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CharacterGuild, CharactersResponse } from '../../utils/adminApi';
import { AdminCharacters } from './AdminCharacters';
import { characterState, enableLabel, guildLines, offWarning, removalWarning, silentSignalman, type Character } from './characterStatus';

const NOW = Date.UTC(2026, 11, 24, 12);
const HOUR = 3_600_000;

const signalman: Character = { id: 'signalman', name: 'Связист', enabled: false, about: '', trades: false, leads: false, station: null };
const trader: Character = { ...signalman, id: 'supplier', name: 'Снабженец', enabled: true, trades: true };
const guild: CharacterGuild = {
  id: 'g', name: 'Третья смена', tag: 'SM', level: 3, players: 5, active: 2, seats: 20, characters: 4, treasury: 45_000,
  next: { kind: 'research', price: 100_000 },
  boosts: [{ kind: 'production', strength: 4, endsAt: NOW + 5 * HOUR }, { kind: 'fee', strength: 0.5, endsAt: NOW - 1 }],
};
const foreman = (patch: Partial<CharacterGuild> | null = {}, enabled = true): Character => ({
  ...signalman, id: 'foreman', name: 'Старшая смены', enabled, leads: true,
  station: { credits: 0, stock: {}, orders: [], loans: [], traded: 0, guild: patch && { ...guild, ...patch } },
});
/** Разряды в числах разделены неразрывным пробелом. */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');
const lines = (character: Character) => plain(guildLines(character, NOW).join('\n'));

describe('состояние персонажа', () => {
  const works = (c: Character, hasKey: boolean | undefined = true, tradeDaily = 10_000) => characterState(c, { hasKey, tradeDaily });

  it('у каждого своё дело', () => {
    expect(works(foreman()).text).toBe('ведёт гильдию');
    expect(works(trader).text).toBe('торгует');
    expect(works({ ...signalman, enabled: true }).text).toBe('отвечает игрокам');
    expect(works(signalman)).toEqual({ text: 'выключен', works: false });
  });

  it('включённый, который ничего не делает, не выглядит работающим', () => {
    expect(works({ ...signalman, enabled: true }, false).works).toBe(false);
    expect(works(trader, true, 0).works).toBe(false);
    // Гильдии и торговле ключ не нужен; пока настройки едут, не пугаем и Связистом.
    expect([works(foreman(), false), works(trader, false), works({ ...signalman, enabled: true }, undefined)].every((s) => s.works)).toBe(true);
  });
});

describe('выключенный Связист', () => {
  it('напоминаем, только когда ключ есть, а Связист выключен', () => {
    expect(silentSignalman([trader, signalman], true)).toBe(signalman);
    expect(silentSignalman([trader, signalman], false)).toBeNull();
    expect(silentSignalman([trader, { ...signalman, enabled: true }], true)).toBeNull();
    // Удалён нарочно или список ещё не загрузился.
    expect(silentSignalman([{ ...trader, enabled: false }], true)).toBeNull();
    expect(silentSignalman(undefined, true)).toBeNull();
  });

  it('кнопка называет и переименованного', () => {
    expect(enableLabel('Связист')).toBe('Включить Связиста');
    expect(enableLabel('Архивариус')).toBe('Включить «Архивариус»');
  });
});

describe('гильдия Старшей смены', () => {
  it('состав, казна, цель и действующее усиление', () => {
    expect(lines(foreman()).split('\n')).toEqual([
      'Гильдия «Третья смена» [SM], уровень 3.',
      'Живых: 5 из 20 мест, недавно заходили: 2. Персонажей: 4, мест не занимают.',
      'Казна: 45 000 ₡. Копит на «Общий архив» за 100 000 ₡, не хватает 55 000 ₡.',
      'Действует «Общая смена»: +4% к выпуску зданий, ещё 5 ч.',
    ]);
  });

  it('денег хватает — говорит, чего ждёт', () => {
    const rich = { treasury: 100_000 };
    expect(lines(foreman({ ...rich, active: 0 }))).toContain('ждёт, когда зайдёт кто-то из живых');
    expect(lines(foreman(rich))).toContain('ждёт, когда кончится действующее');
    expect(lines(foreman({ ...rich, boosts: [] }))).toContain('включит на ближайшем шаге');
    expect(lines(foreman({ next: null }))).toContain('Усиления выключены');
  });

  it('выключенная ничего не копит, а без гильдии так и сказано', () => {
    expect(lines(foreman({}, false))).not.toContain('Копит');
    expect(lines(foreman(null))).toBe('Гильдии ещё нет: появится в ближайшие пять минут.');
    expect(lines({ ...foreman(null, false), station: null })).toBe('Гильдии ещё нет: появится, когда включите.');
  });

  it('о выключении предупреждаем, только если есть кого задеть', () => {
    expect(offWarning(foreman())).toMatch(/новых не примет, усиления не включит, взносы закроются/);
    expect(offWarning(foreman())).toMatch(/лучше удалить: гильдия перейдёт игрокам/);
    expect(offWarning(foreman({ players: 0 }))).not.toMatch(/удалить/);
    expect(offWarning(foreman(null))).toBeNull();
    expect(offWarning(trader)).toBeNull();
  });

  it('удаление: наследник — живой участник, а без живых гильдия закроется', () => {
    expect(removalWarning(foreman())).toMatch(/перейдёт самому активному живому участнику/);
    expect(removalWarning(foreman({ players: 0 }))).toMatch(/закроется вместе с казной/);
    expect(removalWarning(foreman(null))).not.toContain('гильди');
    expect(removalWarning(trader)).toMatch(/заявки снимутся/);
  });
});

describe('раздел персонажей', () => {
  const usage = { requests: 0, tokens: 0, answers: 0, handoffs: 0 };
  const render = (characters: Character[], hasKey = true) => {
    const data: CharactersResponse = {
      ok: true, characters, removed: [], tradeDaily: 10_000, usage: { today: usage, month: usage, dailyTokens: 900_000 }, answers: [],
    };
    return plain(renderToStaticMarkup(createElement(AdminCharacters, { data, onChange: () => {}, hasKey })));
  };

  it('предупреждение с кнопкой стоит раньше списка и исчезает после включения', () => {
    const off = render([signalman, foreman()]);
    expect(off.indexOf('Включить Связиста')).toBeGreaterThan(-1);
    expect(off.indexOf('Включить Связиста')).toBeLessThan(off.indexOf('Имя персонажа'));
    expect(off).toContain('На вопросы в «Связи» отвечаете вы.');
    expect(render([{ ...signalman, enabled: true }, foreman()])).not.toContain('Включить Связиста');
  });

  it('у Старшей смены — гильдия вместо склада и заявок, у выключенной — пауза', () => {
    const on = render([foreman()]);
    expect(on).toContain('ведёт гильдию');
    expect(on).toContain('Третья смена');
    expect(on).not.toContain('С игроками за сутки');
    expect(on).not.toContain('на паузе');
    expect(render([foreman({}, false)])).toContain('Гильдия на паузе');
  });

  it('Старшей смены ключ не нужен, Связисту — нужен', () => {
    const enableButton = (html: string) => /<button[^>]*>Включить<\/button>/.exec(html)![0];
    expect(enableButton(render([foreman({}, false)], false))).not.toContain('disabled');
    expect(enableButton(render([signalman], false))).toContain('disabled');
  });
});
