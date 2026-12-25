/**
 * Вкладки «Рынка» сменили имена (bigplan 77): «Спот», «Отложенные» и «Адресные» не говорили, что внутри. Тексты заданий,
 * справки, реплик и советов об этом не узнают сами — а игрок ищет вкладку, которой нет.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MARKET_TAB_LABEL } from './sectionLabels';

const OLD = /«(Спот|Отложенн|Адресн)[а-яё]*»|вкладк[а-яё]+ «(?:Рынок: )?спот»/i;
/** Комментарии истории имеют право помнить прежние имена. */
const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');

const files = ['src', 'server'].flatMap((dir) =>
  (readdirSync(dir, { recursive: true }) as string[])
    .filter((f) => /\.(tsx?|js)$/.test(f) && !/\.test\./.test(f))
    .map((f) => path.join(dir, f)),
);

describe('имена вкладок «Рынка» в текстах', () => {
  it('прежних имён не осталось ни в одном тексте', () => {
    expect(files.length).toBeGreaterThan(400);
    expect(files.filter((f) => OLD.test(withoutComments(readFileSync(f, 'utf8'))))).toEqual([]);
  });

  it('сторож видит прежнее имя и не спотыкается о новое', () => {
    expect(OLD.test('«Рынок» → «Спот»')).toBe(true);
    expect(OLD.test('на «Споте»')).toBe(true);
    expect(OLD.test('«Адресные»')).toBe(true);
    for (const label of Object.values(MARKET_TAB_LABEL)) expect(OLD.test(`«${label}»`)).toBe(false);
  });
});
