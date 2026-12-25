/** Дорога назад по разделам: что запоминается, что нет и как названа (bigplan 77). */
import { describe, expect, it } from 'vitest';
import { TRAIL_DEPTH, backLabel, trailAfterLink, trailAfterTile, type PanelPlace, type PanelTabs } from './panelTrail';

const tabs: PanelTabs = {
  helpView: null,
  settingsTab: 'gameplay',
  marketTab: 'spot', prestigeTab: null, researchTab: 'tree', megaTab: 'build', journalTab: null, financeTab: 'savings',
  investTab: 'funds', loansTab: 'bank', guildTab: 'mine', fleetTab: null, icarusTab: 'automation', analyticsTab: 'production',
  catalogCategory: null, catalogBuilding: null,
};
const at = (section: PanelPlace['section'], patch: Partial<PanelPlace> = {}): PanelPlace => ({
  section, tabs, tile: null, platformId: null, scroll: 0, ...patch,
});
const sections = (trail: readonly PanelPlace[]) => trail.map((place) => place.section);

describe('переход по ссылке', () => {
  it('из раздела в раздел — прежний запомнен', () => {
    expect(sections(trailAfterLink([at('combat')], at('fleet'), { section: 'research' }))).toEqual(['combat', 'fleet']);
  });

  it('из закрытой панели и из меню дорога пуста, открытое меню её стирает', () => {
    expect(trailAfterLink([], null, { section: 'market' })).toEqual([]);
    expect(trailAfterLink([], at('menu'), { section: 'market' })).toEqual([]);
    expect(trailAfterLink([at('fleet')], at('research'), { section: 'menu' })).toEqual([]);
  });

  it('другая вкладка того же раздела — переход, та же самая — нет', () => {
    const contracts = at('market', { tabs: { ...tabs, marketTab: 'contracts' } });
    expect(trailAfterLink([], contracts, { section: 'market', tabs: { marketTab: 'spot' } })).toEqual([contracts]);
    expect(trailAfterLink([], contracts, { section: 'market', tabs: { marketTab: 'contracts' } })).toEqual([]);
    expect(trailAfterLink([], contracts, { section: 'market' })).toEqual([]);
  });

  it('помнит не больше пяти мест — забывает дальние', () => {
    let trail: readonly PanelPlace[] = [];
    for (let i = 0; i < TRAIL_DEPTH + 2; i += 1) {
      trail = trailAfterLink(trail, at(i % 2 ? 'fleet' : 'combat', { scroll: i }), { section: 'research' });
    }
    expect(trail.map((place) => place.scroll)).toEqual([2, 3, 4, 5, 6]);
  });
});

describe('нажатие на клетку', () => {
  const card = at('inspector', { tile: { x: 1, y: 2 } });

  it('с карточки на карточку дорога не растёт', () => {
    expect(sections(trailAfterTile([at('fleet')], card, 'inspector'))).toEqual(['fleet']);
    expect(trailAfterTile([], at('build'), 'inspector')).toEqual([]);
  });

  it('из списка зданий и из чужого раздела — есть куда вернуться', () => {
    expect(sections(trailAfterTile([at('combat')], at('inspector'), 'inspector'))).toEqual(['combat', 'inspector']);
    expect(sections(trailAfterTile([], at('fleet'), 'build'))).toEqual(['fleet']);
  });

  it('при закрытой панели и из меню — нет', () => {
    expect(trailAfterTile([], null, 'inspector')).toEqual([]);
    expect(trailAfterTile([], at('menu'), 'inspector')).toEqual([]);
  });
});

describe('подпись у «‹»', () => {
  const here = (section: PanelPlace['section'], tile: PanelPlace['tile'] = null) => ({ section, tile });

  it('пустая дорога: меню, а с карточки здания — список', () => {
    expect(backLabel(null, here('fleet'), null)).toBe('Меню');
    expect(backLabel(null, here('inspector'), null)).toBe('Меню');
    expect(backLabel(null, here('inspector', { x: 1, y: 1 }), null)).toBe('Здания');
    // Каталог для выбранной пустой клетки — не карточка.
    expect(backLabel(null, here('build', { x: 1, y: 1 }), null)).toBe('Меню');
  });

  it('раздел — своим именем, здание — своим, вкладка рынка — когда раздел тот же', () => {
    expect(backLabel(at('fleet'), here('research'), null)).toBe('Флот');
    expect(backLabel(at('inspector', { tile: { x: 1, y: 1 } }), here('build'), 'Плавильня Стали')).toBe('Плавильня Стали');
    expect(backLabel(at('inspector', { tile: { x: 1, y: 1 } }), here('build'), null)).toBe('Здания');
    const market = (marketTab: PanelTabs['marketTab']) => at('market', { tabs: { ...tabs, marketTab } });
    expect(backLabel(market('trading'), here('market'), null)).toBe('По своей цене');
    expect(backLabel(market('trading'), here('research'), null)).toBe('Рынок');
    expect(backLabel(market('contracts'), here('build'), null)).toBe('Контракты');
  });

  it('вкладка того же раздела не зовётся именем раздела, в котором стоишь', () => {
    const catalog = (catalogCategory: PanelTabs['catalogCategory']) => at('build', { tabs: { ...tabs, catalogCategory } });
    expect(backLabel(catalog('energy'), here('build'), null)).toBe('Энергия');
    expect(backLabel(catalog(null), here('build'), null)).toBe('Все');
    expect(backLabel(catalog('energy'), here('research'), null)).toBe('Строительство');
    expect(backLabel(at('prestige'), here('prestige'), null)).toBe('Назад');
  });
});
