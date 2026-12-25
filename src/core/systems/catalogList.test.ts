/** Раскладка каталога (bigplan 77): что доступно — первым, чего не поставить — под своим заголовком. */
import { describe, expect, it } from 'vitest';
import type { Building } from '../gameTypes';
import { TECHNOLOGIES } from '../constants/technologies';
import { D } from '../math/format';
import { browseSections, catalogTab, isFieldQuery, searchSections, type CatalogItem, type CatalogSection } from './catalogList';

const b = (id: string, patch: Partial<Building> = {}): Building =>
  ({ id, name: id, description: '', baseCost: {}, costFactor: 1, production: {}, count: 0, ...patch }) as Building;
const item = (building: Building, over: Partial<CatalogItem> = {}): CatalogItem => ({ building, lock: null, place: 'ok', affordable: true, ...over });
const tech = (left: number) => ({ kind: 'technology' as const, technology: Object.values(TECHNOLOGIES)[0], left });
const ids = (sections: CatalogSection[]) => sections.map((s) => `${s.id}: ${s.buildings.map((x) => x.id).join(',')}`);

describe('каталог без запроса', () => {
  const small = b('Малый склад');
  const huge = b('Огромный склад');
  const well = b('Скважина');
  const far = b('Антиматерия');
  const near = b('Панель');
  const items = [
    item(far, { lock: tech(5000) }),
    item(huge, { affordable: false }),
    item(small),
    item(near, { lock: tech(100) }),
    item(well, { place: 'nowhere' }),
  ];

  it('хватает — выше, без жилы и закрытые — ниже, ближайшая технология первой', () => {
    expect(ids(browseSections(items, { affordableFirst: true }))).toEqual([
      'open: Малый склад,Огромный склад',
      'nowhere: Скважина',
      'later: Панель,Антиматерия',
    ]);
  });

  it('порядок, выбранный игроком, «хватает» не перебивает', () => {
    expect(ids(browseSections(items, { affordableFirst: false }))[0]).toBe('open: Огромный склад,Малый склад');
  });

  it('на выбранной клетке первым её добытчик, хоть и дорогой; чужое — под заголовком', () => {
    const miner = b('Майнер');
    const onVein = [item(small, { place: 'elsewhere' }), item(miner, { affordable: false }), item(huge)];
    const sections = browseSections(onVein, { pinned: [miner], affordableFirst: true });
    expect(ids(sections)).toEqual(['open: Майнер,Огромный склад', 'elsewhere: Малый склад']);
    expect(sections[1].title).toBe('На эту клетку не поставить');
  });
});

describe('каталог по запросу', () => {
  const smelter = b('Плавильня', { production: { steel: D(1) }, consumption: { ore: D(1) } });
  const locked = b('Мартен', { production: { steel: D(4) } });
  const plant = b('Завод', { production: { plastic: D(1) }, consumption: { steel: D(1) } });
  const tower = b('Турель', { baseCost: { steel: D(10) } });
  const recycler = b('Переработчик', { production: { ore: D(2), steel: D(1) } });
  const items = [item(tower), item(plant), item(locked, { lock: tech(10) }), item(recycler, { affordable: false }), item(smelter), item(b('Парк'))];

  it('назвали ресурс: сначала те, кто его делает, — дорогие и закрытые следом', () => {
    const sections = searchSections(items, 'Сталь');
    expect(ids(sections)).toEqual(['makes: Плавильня,Переработчик,Мартен', 'takes: Завод', 'costs: Турель']);
    expect(sections[0].title).toBe('Делают «Сталь»');
  });

  it('назвали здание — обычный список', () => {
    expect(ids(searchSections(items, 'парк'))).toEqual(['open: Парк']);
    expect(searchSections(items, 'абракадабра')).toEqual([]);
  });

  it('«поле» и «расширить» ищут не здание, а «полезное» и «размер склада» — здание', () => {
    expect(['поле', 'Расширить поле', 'сектор', 'размер поля'].map(isFieldQuery)).toEqual([true, true, true, true]);
    expect(['полезное', 'склад', 'размер склада', 'полупроводники'].map(isFieldQuery)).toEqual([false, false, false, false]);
  });
});

describe('какая вкладка горит', () => {
  const tabs = [{ id: 'all' }, { id: 'mining' }, { id: 'energy' }] as const;
  it('поиск — по всему каталогу, ссылка важнее вкладки, пропавшая вкладка — «Все»', () => {
    const tab = (over: Partial<Parameters<typeof catalogTab>[0]>) =>
      catalogTab({ searching: false, linked: undefined, wanted: 'energy', tabs, ...over });
    expect(tab({})).toBe('energy');
    expect(tab({ linked: 'mining' })).toBe('mining');
    expect(tab({ searching: true, linked: 'mining' })).toBe('all');
    expect(tab({ wanted: 'defense' as never })).toBe('all');
  });
});
