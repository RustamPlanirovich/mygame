/**
 * Названо место в статье — оно нажимается, и только если там есть на что нажать (bigplan 77).
 *
 * Ссылка держится на совпадении имени: переименовали раздел — она молча превратилась бы в простой текст. Поэтому здесь и
 * «эти имена обязаны вести», и «это — просто слово», и «в закрытую главу не ведём».
 */
import { describe, expect, it } from 'vitest';
import type { GameState } from '../../../core/gameTypes';
import { CHAPTERS } from '../../../core/constants/chapters';
import { useGameStore } from '../../../features/gameStore';
import { HELP_ARTICLES, HELP_ENTRIES } from './articles';
import { canFollow, linkOf, splitNames } from './helpLinks';
import { SECTION_ARTICLE_IDS, sectionArticle } from './sectionArticles';

const gameAt = (prestige: number): GameState => {
  const state = useGameStore.getState();
  return { ...state, prestige: { ...state.prestige, prestigeCount: prestige } };
};
const targetOf = (name: string, before?: string) => linkOf(name, before)?.target ?? null;

/** Все имена статьи, как их видит рисовальщик: переносы строк внутри абзаца — это пробелы. */
const namesIn = (body: string) => {
  let before = '';
  return splitNames(body.replace(/\s+/g, ' ')).flatMap((part) => {
    const at = before;
    before = part.text;
    return part.name ? [{ name: part.name, before: at }] : [];
  });
};

describe('имя в статье → место', () => {
  it.each([
    ['Исследования', { to: 'section', section: 'research' }],
    ['Настройках', { to: 'section', section: 'settings' }],
    ['Склад', { to: 'warehouse' }],
    ['Сохранения', { to: 'window', window: 'saves' }],
    ['Настройки → Звук', { to: 'settings', tab: 'audio' }],
    ['Рынок → Контракты', { to: 'market', tab: 'contracts' }],
    ['Ядро ИКАРа → Оборона', { to: 'icarus', tab: 'defense' }],
    ['Аварийный Генератор', { to: 'building', buildingId: 'generator_mk1' }],
    // Ступень в статье не пишут, и ведёт имя к первой.
    ['Авто-Майнер', { to: 'building', buildingId: 'miner_mk1' }],
    ['Базовая переработка', { to: 'technology', technologyId: 'basic_processing' }],
    ['Эгида: Саморемонт', { to: 'icarus', tab: 'defense' }],
    ['Квантовая Память', { to: 'prestige', tab: 'upgrades' }],
  ])('«%s»', (name, target) => {
    expect(targetOf(name)).toEqual(target);
  });

  it('после слова «статья» ведёт в статью, а не в раздел с тем же именем', () => {
    expect(targetOf('Престиж')).toEqual({ to: 'section', section: 'prestige' });
    expect(targetOf('Престиж', 'Подробно — в статье ')).toEqual({ to: 'help', article: 'prestige' });
  });

  it('кнопка, цитата и имя, которое есть в двух местах, — просто слова', () => {
    for (const name of ['Поставить', 'мало руды — выключить', 'Оборона', 'Производство']) expect(linkOf(name), name).toBeNull();
  });

  it('статья, на которую ссылаются, существует', () => {
    for (const article of HELP_ARTICLES) {
      for (const { name, before } of namesIn(article.body)) {
        if (/стать(?:е|я|ю|ях|и|ей)\s*$/i.test(before)) expect(linkOf(name, before), `${article.id}: «${name}»`).not.toBeNull();
      }
    }
  });

  it('дорога «Раздел → Вкладка» ведёт куда-нибудь: иначе вкладки с таким именем нет', () => {
    for (const article of HELP_ARTICLES) {
      for (const { name } of namesIn(article.body)) {
        if (name.includes(' → ')) expect(linkOf(name), `${article.id}: «${name}»`).not.toBeNull();
      }
    }
  });
});

describe('закрытое не нажимается', () => {
  const open = (name: string, prestige: number, before?: string) => canFollow(linkOf(name, before)!, gameAt(prestige), prestige);

  it('раздел, здание, технология и статья ждут своей главы', () => {
    expect(open('Караваны', 1)).toBe(false);
    expect(open('Караваны', 4)).toBe(true);
    expect(open('Библиотека', 1)).toBe(false);
    expect(open('Библиотека', 2)).toBe(true);
    expect(open('Квантовые технологии', 0)).toBe(false);
    expect(open('Космический флот', 2, 'в статье ')).toBe(false);
    expect(open('Космический флот', 5, 'в статье ')).toBe(true);
  });

  it('здание платформы в каталоге базы не ищут', () => {
    expect(open('Защитная Турель v1', 6)).toBe(false);
  });
});

describe('«?» у раздела', () => {
  const tabs = { marketTab: 'spot', prestigeTab: 'prestige', researchTab: 'tree', icarusTab: 'automation', megaTab: 'build', analyticsTab: 'production' } as const;

  it('каждая названная статья существует', () => {
    const known = new Set(HELP_ENTRIES.map((e) => e.id));
    for (const id of SECTION_ARTICLE_IDS) expect(known.has(id), id).toBe(true);
  });

  it('статья открыта не позже раздела: иначе «?» вёл бы в закрытое', () => {
    for (const chapter of CHAPTERS) {
      for (const section of chapter.sections) {
        const id = sectionArticle(section, tabs);
        const entry = HELP_ENTRIES.find((e) => e.id === id);
        expect(entry, section).toBeDefined();
        expect(entry!.prestigeRequired ?? 0, section).toBeLessThanOrEqual(chapter.prestigeRequired);
      }
    }
  });

  it('у раздела с вкладками — статья открытой вкладки', () => {
    expect(sectionArticle('market', { ...tabs, marketTab: 'contracts' })).toBe('contracts');
    expect(sectionArticle('demons', { ...tabs, icarusTab: 'defense' })).toBe('aegis');
    expect(sectionArticle('menu', tabs)).toBeNull();
  });
});
