/** «Имя в игре» (bigplan 73): каким имя может быть, что считается тем же именем и что даётся до выбора. */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { ROSTER } from './characters/roster.js';
import { setServerTuning } from './game-params.js';
import {
  defaultName, describeOwnName, nameKey, nameProblem, NAME_MAX_LENGTH, normalizeGameName, renameInReply, resemblesStation, withFreeName,
} from './player-names.js';

const problem = (raw) => nameProblem(normalizeGameName(raw));

describe('каким имя может быть', () => {
  it('обычные имена проходят, лишние пробелы убираются', () => {
    for (const name of ['Ваня', 'Ruslan', 'Северный Ветер', 'Anna-Maria', 'Пилот 7', 'Әсел', 'Їжак', 'Модерн', 'Системник', 'Бадминтонист', 'Мария']) {
      expect(problem(name), name).toBeNull();
    }
    expect(normalizeGameName('  Северный   Ветер ')).toBe('Северный Ветер');
    // Полуширинные буквы выглядят почти как обычные — приводим к ним, а не отказываем.
    expect(normalizeGameName('Ｉｖａｎ')).toBe('Ivan');
  });

  it('почту именем не поставить — и сказано почему', () => {
    expect(problem('ivan.petrov@mail.ru')).toBe('NAME_IS_EMAIL');
  });

  it('длина, знаки, хотя бы две буквы', () => {
    expect(problem('')).toBe('NAME_REQUIRED');
    expect(problem(undefined)).toBe('NAME_REQUIRED');
    expect(problem('Ян')).toBe('NAME_TOO_SHORT');
    expect(problem('я'.repeat(NAME_MAX_LENGTH))).toBeNull();
    expect(problem('я'.repeat(NAME_MAX_LENGTH + 1))).toBe('NAME_TOO_LONG');
    // Точка, подчёркивание, эмодзи, перевод строки внутри, невидимый пробел нулевой ширины и смена направления письма.
    for (const name of ['ivan.petrov', 'ivan_p', 'Ваня🚀', '<b>Ваня</b>', 'Ва\u200bня', 'Ва\u202eня', 'Ваɴя']) {
      expect(problem(name), name).toBe('NAME_BAD_CHARS');
    }
    for (const name of ['79001234567', '123-456', 'a-123']) expect(problem(name), name).toBe('NAME_NO_LETTERS');
  });

  it('за персонал и за сервер себя не выдать — в том числе чужими буквами', () => {
    for (const name of ['Администратор', 'Админ Вася', 'СуперАдмин', 'Aдмин', 'Admin', 'аdmin 2', 'А д м и н', 'Модератор', 'M0дерат0р',
      'Разработчик', 'Техподдержка', 'Support', 'Система', 'ИКАР', 'Игрок', 'Игра']) {
      expect(problem(name), name).toBe('NAME_RESERVED');
    }
  });

  it('«Игрок-4821» раздаёт только сервер', () => {
    for (const name of ['Игрок-4821', 'игрок 12345', 'Игpок-4821', 'Игрок4821']) expect(problem(name), name).toBe('NAME_RESERVED');
    for (const name of ['Игроман', 'Игрок Вася']) expect(problem(name), name).toBeNull();
  });
});

describe('похожие имена', () => {
  it('регистр, пробелы, дефисы и буквы-двойники имени не меняют', () => {
    const same = ['Сокол', 'сокол', 'COKOЛ', 'Со-кол', 'С0кол', 'Cокол'];
    expect(new Set(same.map(nameKey)).size).toBe(1);
    expect(nameKey('Семён')).toBe(nameKey('Семен'));
    expect(nameKey('Сокол 2')).not.toBe(nameKey('Сокол'));
    expect(nameKey('Сокол')).not.toBe(nameKey('Соколик'));
  });

  it('под станцию не подделаться, а соседние слова — можно', () => {
    const stations = Object.values(ROSTER).map((c) => c.name);
    for (const name of ['Литейщик', 'литeйщик', 'Литейщик-2', 'Литейщик Вася', 'Старшая', 'Старшая смены', 'Cвязист', 'Ростовщик 1']) {
      expect(resemblesStation(name, stations), name).toBe(true);
    }
    for (const name of ['Литейка', 'Старшина', 'Связной', 'Ростов']) expect(resemblesStation(name, stations), name).toBe(false);
    // Администратор назвал персонажа коротко — «Мария» от этого не под запретом.
    expect(resemblesStation('Мария', ['Ия'])).toBe(false);
    expect(resemblesStation('Ия', ['Ия'])).toBe(true);
  });
});

describe('имя до выбора', () => {
  it('«Игрок-» и число; повторов нет, короткие кончились — числа длиннее', () => {
    for (let i = 0; i < 200; i += 1) expect(defaultName()).toMatch(/^Игрок-[1-9]\d{3}$/);
    expect(defaultName(8)).toMatch(/^Игрок-\d{5}$/);
    expect(defaultName(1000)).toMatch(/^Игрок-\d{9}$/);
    // Ключи разных чисел различны: иначе два «Игрока» мешали бы друг другу.
    const names = Array.from({ length: 9000 }, (_, i) => `Игрок-${1000 + i}`);
    expect(new Set(names.map(nameKey)).size).toBe(names.length);
  });

  const taken = Object.assign(new Error('занято'), { code: '23505', constraint: 'idx_users_game_name_key' });

  it('занятое число пробуется заново, занятое своё имя — отказ, чужая ошибка — наружу', async () => {
    let tries = 0;
    expect(await withFreeName(null, async (name) => {
      tries += 1;
      if (tries < 4) throw taken;
      return name;
    })).toMatch(/^Игрок-/);
    expect(tries).toBe(4);
    expect(await withFreeName('Ваня', async () => { throw taken; })).toBeNull();
    const email = Object.assign(new Error('почта занята'), { code: '23505', constraint: 'users_email_key' });
    await expect(withFreeName(null, async () => { throw email; })).rejects.toBe(email);
  });
});

describe('что игрок знает о своём имени', () => {
  const DAY = 86_400_000;
  const row = (patch) => ({ game_name: 'Игрок-4821', game_name_set_at: null, game_name_offer: true, ...patch });
  afterEach(() => setServerTuning(null));

  it('не выбирал — предложить; выбрал или отказался — нет', () => {
    expect(describeOwnName(row())).toMatchObject({ name: 'Игрок-4821', chosen: false, offer: true, nextChangeAt: null });
    expect(describeOwnName(row({ game_name_offer: false }))).toMatchObject({ chosen: false, offer: false, nextChangeAt: null });
    expect(describeOwnName(row({ game_name_set_at: new Date(0) }))).toMatchObject({ chosen: true, offer: false });
  });

  it('пауза между сменами — из редактора, 0 её выключает', () => {
    const now = 100 * DAY;
    const mine = row({ game_name_set_at: new Date(now - DAY) });
    expect(describeOwnName(mine, now).nextChangeAt).toBe(now + 6 * DAY);
    expect(describeOwnName(mine, now + 7 * DAY).nextChangeAt).toBeNull();
    setServerTuning({ 'player.rename_days': 0 });
    expect(describeOwnName(mine, now)).toMatchObject({ nextChangeAt: null, renameDays: 0 });
  });
});

describe('старые реплики персонажей', () => {
  it('начало почты заменяется там, где стояло имя, — и больше нигде', () => {
    expect(renameInReply('ivan.petrov, беру сталь по 12 ₡.', 'ivan.petrov', 'Игрок-4821')).toBe('Игрок-4821, беру сталь по 12 ₡.');
    const welcome = 'Приняла в смену: ann, bob и 500. Следующее усиление будет и вашим.';
    expect(renameInReply(renameInReply(welcome, 'ann', 'Игрок-1111'), '500', 'Игрок-2222'))
      .toBe('Приняла в смену: Игрок-1111, bob и Игрок-2222. Следующее усиление будет и вашим.');
    // Почта из одних цифр не должна портить числа, а точка в адресе — не «любой знак».
    expect(renameInReply('Беру 500 руды по 2 ₡.', '500', 'Игрок-2222')).toBe('Беру 500 руды по 2 ₡.');
    expect(renameInReply('ivanXpetrov, привет', 'ivan.petrov', 'Игрок-4821')).toBe('ivanXpetrov, привет');
  });
});

describe('почта в коде сервера', () => {
  /*
   * Имя из почты стояло в дюжине запросов, и каждая новая страница с игроками копировала соседнюю. Файл, которому почта
   * понадобилась впервые, должен попасть сюда осознанно: показывать её можно только хозяину и персоналу. Что её на
   * деле нет ни в ответах, ни в событиях, проверяет player-names-integration.test.js.
   */
  const ALLOWED = [
    'account-security.js', 'admin.js', 'auth-policy.js', 'characters/index.js', 'contact.js', 'db.js', 'index.js', 'mailer.js',
    'player-names.js', 'tile-visuals.js', 'trading-guild/index.js',
  ];

  it('встречается только там, где без неё нельзя', () => {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const code = (file) => readFileSync(path.join(dir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)(\/\/|--).*$/gm, '');
    const found = readdirSync(dir, { recursive: true }).map((file) => file.split(path.sep).join('/'))
      .filter((file) => file.endsWith('.js') && !file.endsWith('.test.js') && /email/i.test(code(file)));
    expect(found.sort()).toEqual(ALLOWED);
  });
});
