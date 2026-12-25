import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../../../core/constants/buildings';
import { resourceLabel } from '../../../core/i18n/label';
import { INITIAL_RESOURCES } from '../../../core/constants/initialState';
import type { ResourceType } from '../../../core/gameTypes';
import { HELP_ENTRIES } from './articles';
import { questionDraft, queryStems, searchHelp, stem, type CatalogItem } from './helpSearch';

const catalog: CatalogItem[] = [
  ...(Object.keys(INITIAL_RESOURCES) as ResourceType[]).map((id) => ({ kind: 'resources' as const, id, name: resourceLabel(id) })),
  ...BUILDINGS_WITH_PROXIMITY.map((b) => ({ kind: 'buildings' as const, id: b.id, name: b.name })),
];
const search = (query: string, prestige = 9) => searchHelp({ query, entries: HELP_ENTRIES, catalog, prestige });
const ids = (query: string, prestige = 9) => search(query, prestige).entries.map((e) => e.id);
const names = (query: string) => search(query).catalog.map((c) => c.name);

describe('поиск по справке', () => {
  // Эти запросы на прохождении отвечали «Ничего не нашлось» (bigplan 73).
  it.each([
    ['сменить пароль', 'account'],
    ['новая игра', 'saves'],
    ['почему стоит завод', 'production-chain'],
    ['верфь', 'fleet'],
    ['топливо платформы', 'platforms'],
    ['продать пластик', 'trader'],
    ['как отключить случайные события', 'events'],
    ['вернуться назад', 'saves'],
    ['как удалить здание', 'demolition'],
  ])('«%s» — первой статья %s', (query, id) => {
    expect(ids(query)[0]).toBe(id);
  });

  it('слово находит свои формы, «ё» равно «е»', () => {
    expect(stem('платформы')).toBe(stem('платформа'));
    expect(stem('игру')).toBe(stem('игры'));
    expect(ids('Звёздные карты')).toEqual(ids('звездные карты'));
    expect(ids('загрязнением')[0]).toBe('pollution');
  });

  it('служебные слова не сужают поиск, но одни они всё-таки ищутся', () => {
    expect(queryStems('где мне взять пластик')).toEqual(['пласт']);
    expect(queryStems('QP')).toEqual(['qp']);
    expect(ids('QP')).toContain('prestige');
    expect(queryStems('  ?! ')).toEqual([]);
  });

  it('ресурс или здание — первой строкой, и по вопросу целиком тоже', () => {
    expect(names('где продать пластик')[0]).toBe('Пластик');
    expect(search('сталь').catalog[0]).toMatchObject({ kind: 'resources', id: 'steel' });
    expect(names('турель')).toContain('Турель Mk.I');
  });

  it('общее слово в вопросе не вываливает весь каталог', () => {
    expect(names('почему стоит завод')).toEqual([]);
    expect(names('завод').length).toBeLessThanOrEqual(5);
  });

  it('короткое слово не цепляется за чужое длинное, но находит своё (bigplan 77)', () => {
    const names = (query: string) => search(query).catalog.map((c) => c.name);
    expect(names('расширить поле')).toEqual([]);
    expect(names('маленькое поле')).toEqual([]);
    expect(names('полупроводники')).toContain('Полупроводники');
    expect(names('щит').join()).toMatch(/щитов/i);
  });

  it('статья из будущей главы не в списке, но о ней сказано', () => {
    const early = search('топливо платформы', 2);
    expect(early.entries.map((e) => e.id)).not.toContain('platforms');
    expect(early.later?.id).toBe('platforms');
    expect(search('топливо платформы', 4).later).toBeNull();
    // Ответ есть уже сейчас — о будущем не напоминаем.
    expect(ids('кредиты', 0)).toContain('currencies');
    expect(search('кредиты', 0).later).toBeNull();
  });

  it('есть статья ровно об этом — где слова лишь мелькнули в тексте, не показываются', () => {
    expect(ids('сменить пароль')).toEqual(['account']);
    expect(ids('новая игра')).not.toContain('energy');
    // Ровно такой статьи нет — подойдёт и упоминание.
    expect(ids('округляется')).toContain('production-chain');
  });

  it('бессмыслица не находит ничего', () => {
    expect(search('ъъщщы')).toEqual({ catalog: [], entries: [], later: null });
  });
});

describe('вопрос из справки в черновик «Связи»', () => {
  it('начатое письмо не затирается, повтор не дописывается', () => {
    expect(questionDraft('', ' верфь ')).toBe('верфь');
    expect(questionDraft('Здравствуйте', 'верфь')).toBe('Здравствуйте\nверфь');
    expect(questionDraft('Здравствуйте\nверфь', 'верфь')).toBe('Здравствуйте\nверфь');
  });
});
