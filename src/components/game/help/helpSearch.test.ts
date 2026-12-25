import { describe, expect, it } from 'vitest';
import type { GameState } from '../../../core/gameTypes';
import { openPlaces } from '../../../core/constants/places';
import { useGameStore } from '../../../features/gameStore';
import { HELP_ENTRIES } from './articles';
import { catalogRows } from './catalogItems';
import { questionDraft, searchHelp, stem } from './helpSearch';

/** Партия в главе `prestige + 1`: по ней решается, какие места и статьи уже есть. */
const gameAt = (prestige: number): GameState => {
  const state = useGameStore.getState();
  return { ...state, prestige: { ...state.prestige, prestigeCount: prestige } };
};
const search = (query: string, prestige = 6) => {
  const state = gameAt(prestige);
  return searchHelp({
    query,
    entries: HELP_ENTRIES,
    catalog: catalogRows(state.buildings, prestige),
    places: openPlaces(state, prestige),
    prestige,
  });
};
const ids = (query: string, prestige?: number) => search(query, prestige).entries.map((e) => e.id);
const places = (query: string, prestige?: number) => search(query, prestige).places.map((p) => p.id);
const names = (query: string, prestige?: number) => search(query, prestige).catalog.map((c) => c.name);

/**
 * Вопросы словами игрока: первой обязана стоять статья об этом (bigplan 77). До этого верно
 * отвечали 16 из 38, а 13 заканчивались пустотой или чужой статьёй. Глава — третья: раздел «Политика» ещё закрыт.
 */
const QUESTIONS: [string, article: string | null, place?: string, item?: string][] = [
  ['рябит и мигает', 'settings', 'motion'],
  ['убрать здание из руки', 'buildings'],
  ['почему не копится железо', 'storage', 'warehouse', 'Руда'],
  ['железо', 'deposits', 'more-ore', 'Руда'],
  ['как заработать', 'currencies', 'trade'],
  ['куда делась энергия', 'energy', 'section-power', 'Энергия'],
  ['не хватает энергии', 'energy', 'section-power'],
  ['в минусе энергия', 'energy', 'section-power'],
  ['как продать', 'market', 'trade'],
  ['что такое QP', 'glossary', 'qp-upgrades'],
  ['как получить QP', 'prestige'],
  ['что такое ОИ', 'glossary'],
  ['AP', 'glossary', 'ascension'],
  ['зачем нужно влияние', 'currencies'],
  ['склад полный что делать', 'storage', 'warehouse'],
  ['где взять пластик', 'trader', undefined, 'Пластик'],
  ['как открыть рынок', 'market', 'section-market'],
  ['нападают глитчи', 'combat-waves', 'section-combat'],
  ['здание не работает', 'production-chain', 'stuck'],
  ['как снести здание', 'demolition', 'demolish'],
  ['мусор', 'pollution', 'ecology', 'Мусор'],
  ['отходы', 'pollution', 'ecology', 'Мусор'],
  ['что дает престиж', 'prestige', 'section-prestige'],
  ['прэстиж', 'prestige', 'section-prestige'],
  ['экспидиция', 'expedition', 'section-expedition'],
  ['достаток', 'glossary', 'section-culture'],
  ['угроза', 'glossary', 'section-combat'],
  ['жила кончилась', 'deposits', 'more-ore'],
  ['котировка', 'glossary', 'trade'],
  ['как увеличить поле', 'core-upgrades', 'expand-field'],
  ['как вырасти счастье', 'culture', 'section-culture'],
  ['забыл пароль', 'account', 'password'],
  ['что делать дальше', 'quickstart', 'goal-card'],
  ['как построить завод', 'buildings', 'more-factories'],
  ['сколько стоит улучшение', 'buildings', 'upgrade'],
  ['как сохранить игру', 'saves', 'save-file'],
  ['как поменять имя', 'account', 'name'],
  ['гильдия', 'guild', 'section-guild'],
  ['акции', 'finance', 'invest'],
  ['зачем культура', 'culture', 'section-culture'],
  ['здание вне сети', 'energy'],
  ['горячие клавиши', 'interface', 'hotkeys'],
  ['чертежи', 'prestige', 'blueprints'],
  ['карта дня', 'daily-map', 'section-daily'],
  // Спрашивали позже, слова статей под эти вопросы не подбирали.
  ['турели не стреляют', 'combat-defense', 'more-defense'],
  ['как отключить завод', 'modes', 'modes'],
  ['что делает геолог', 'deposits', 'demon-geologist'],
  ['сколько длится волна', 'combat-waves', 'section-combat'],
  ['почему упала добыча', 'production-chain', 'more-ore'],
  ['не могу войти', 'account'],
  ['как поставить турель', 'combat-defense', 'more-defense', 'Турель Mk.I'],
  ['что будет если базу разрушат', 'combat-defense', 'repair'],
  ['как поменять режим', 'modes', 'modes'],
  ['сколько хранится энергии', 'energy'],
  ['можно ли играть офлайн', 'offline', 'demon-night_shift'],
  ['как получить влияние', 'contracts', 'contracts'],
  ['сломалась игра', 'contact', 'section-contact'],
  ['поддержка', 'contact', 'section-contact'],
  ['ежедневный бонус', 'rewards', 'section-rewards'],
  ['взять кредит', 'finance', 'bank-loan'],
  ['новая игра', 'saves', 'save-new'],
  ['откатить назад', 'saves', 'save-back'],
  ['сколько стоит здание', 'buildings', 'upgrade'],
  ['соседство', 'placement'],
  ['как улучшать здания', 'buildings', 'upgrade'],
];

describe('поиск по справке и местам игры', () => {
  it.each(QUESTIONS)('«%s» — статья %s, место %s', (query, article, place, item) => {
    const found = search(query, 2);
    expect(found.entries[0]?.id).toBe(article);
    if (place) expect(found.places[0]?.id).toBe(place);
    if (item) expect(found.catalog[0]?.name).toBe(item);
  });

  it('слово находит свои формы, «ё» равно «е»', () => {
    expect(stem('платформы')).toBe(stem('платформа'));
    expect(stem('сломалась')).toBe(stem('сломалось'));
    expect(ids('Звёздные карты')).toEqual(ids('звездные карты'));
    expect(ids('загрязнением')[0]).toBe('pollution');
    // «Улучшить» — глагол, а место подписано существительным.
    expect(places('как улучшить')[0]).toBe('upgrade');
  });

  it('«сколько стоит» — о цене, «почему стоит» — о простое', () => {
    expect(ids('сколько стоит завод')[0]).toBe('buildings');
    expect(ids('почему стоит завод')[0]).toBe('production-chain');
  });

  it('служебные слова не мешают, но из одних служебных поиск не пуст', () => {
    expect(search('где мне взять сталь').catalog[0]).toMatchObject({ kind: 'resources', id: 'steel' });
    expect(ids('что делать дальше').length).toBeGreaterThan(0);
    expect(search('  ?! ')).toEqual({ places: [], catalog: [], entries: [], later: null });
  });

  it('незнакомое слово не прячет того, что нашлось по остальным', () => {
    expect(ids('блин опять кончилась энергия')).toContain('energy');
  });

  it('общее слово в вопросе не вываливает весь каталог', () => {
    expect(names('почему стоит завод')).toEqual([]);
    expect(names('завод').length).toBeLessThanOrEqual(5);
  });

  it('короткое слово не цепляется за чужое длинное, но находит своё', () => {
    expect(names('расширить поле')).toEqual([]);
    expect(names('маленькое поле')).toEqual([]);
    expect(names('полупроводники')).toContain('Полупроводники');
    expect(names('щит').join()).toMatch(/щитов/i);
  });

  it('место, статья и здание из будущей главы не предлагаются, но о статье сказано', () => {
    const early = search('топливо платформы', 2);
    expect(early.entries.map((e) => e.id)).not.toContain('platforms');
    expect(early.places.map((p) => p.id)).not.toContain('section-platforms');
    expect(early.later?.id).toBe('platforms');
    expect(places('топливо платформы', 4)).toContain('section-platforms');
    expect(search('топливо платформы', 4).later).toBeNull();
    expect(search('как перейти на другую планету', 2).later?.id).toBe('maps');
    expect(places('как перейти на другую планету', 4)).toEqual(['planet']);
    expect(names('дредноут верфь платформа', 0)).toEqual([]);
    // Ответ есть уже сейчас — о будущем не напоминаем.
    expect(ids('кредиты', 0)).toContain('currencies');
    expect(search('кредиты', 0).later).toBeNull();
  });

  it('есть статья ровно об этом — где слова лишь мелькнули в тексте, не показываются', () => {
    expect(ids('сменить пароль')).toEqual(['account']);
    expect(ids('новая игра')).not.toContain('energy');
    // Ровно такой статьи нет — подойдёт и упоминание.
    expect(ids('по Гринвичу')).toContain('rewards');
  });

  it('бессмыслица не находит ничего', () => {
    expect(search('ъъщщы')).toEqual({ places: [], catalog: [], entries: [], later: null });
  });
});

describe('вопрос из справки в черновик «Связи»', () => {
  it('начатое письмо не затирается, повтор не дописывается', () => {
    expect(questionDraft('', ' верфь ')).toBe('верфь');
    expect(questionDraft('Здравствуйте', 'верфь')).toBe('Здравствуйте\nверфь');
    expect(questionDraft('Здравствуйте\nверфь', 'верфь')).toBe('Здравствуйте\nверфь');
  });
});
