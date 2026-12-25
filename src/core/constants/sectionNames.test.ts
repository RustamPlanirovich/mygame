/**
 * Справка, цели и реплики зовут разделы по имени, а имена поменялись (bigplan 73): «Логистика»
 * стала «Караванами», «Награды» — «Ежедневными», «События» и «Архив» — «Журналом». Тексты об этом не узнают сами, и
 * игрок искал бы в меню раздел, которого там нет.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HELP_ARTICLES } from '../../components/game/help/articles';
import { MENU_FOOTER, MENU_GROUPS, menuItemLabel } from './menu';
import { SCENARIO } from './scenario';
import { SECTION_LABEL } from './sectionLabels';

/** Не разделы меню, а части экрана, которые текст называет разделом. */
const PARTS = new Set(['Оборона']);
// «Склад» — пункт меню без своего номера раздела: игрок ищет его там же, где остальные.
const known = new Set<string>([
  ...Object.values(SECTION_LABEL),
  ...[...MENU_GROUPS.flatMap((g) => g.items), ...MENU_FOOTER].map(menuItemLabel),
]);

/** «Раздел „Бой“», «в разделе …», «панель …», «Панели „Галактики“ и „Платформы“». */
const NAMED = /(?:[Рр]аздел(?:е|а|ы|ом)?|[Пп]анел(?:ь|и|ью)) «([^»]+)»(?: и «([^»]+)»)?/g;
const unknownIn = (text: string): string[] =>
  [...text.matchAll(NAMED)].flatMap((m) => [m[1], m[2]]).filter((name): name is string => !!name && !known.has(name) && !PARTS.has(name));

describe('названия разделов в текстах', () => {
  it.each(HELP_ARTICLES.map((a) => [a.id, a.body] as const))('справка: %s', (_id, body) => {
    expect(unknownIn(body)).toEqual([]);
  });

  it('цели сценария', () => {
    expect(SCENARIO.flatMap((step) => unknownIn(`${step.why} ${step.where ?? ''}`))).toEqual([]);
  });

  it.each(['src/core/icarus/lines.ts', 'server/characters/roster.js', 'server/characters/guild.js', 'server/characters/index.js'])(
    'реплики: %s',
    (file) => {
      expect(unknownIn(readFileSync(file, 'utf8'))).toEqual([]);
    },
  );

  it('старое имя раздела ловится, часть экрана — нет', () => {
    expect(unknownIn('Раздел «Логистика». Панели «Бой» и «Награды».')).toEqual(['Логистика', 'Награды']);
    expect(unknownIn('Раздел «Оборона» в строительстве')).toEqual([]);
  });
});
