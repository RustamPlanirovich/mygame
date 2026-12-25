/**
 * «‹» на настоящих сторах: раздел, вкладка и клетка возвращаются вместе (bigplan 77). Панели здесь нет, поэтому то,
 * что делает она сама — называет показанную клетку и открывает карточку по выбору, — повторяют `show` и `pick`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { getBasePos } from '../core/systems/baseGrid';
import { useGameStore } from './gameStore';
import { followGoalLink } from './goalNavigation';
import { goBack } from './panelBack';
import { setPanelScrollReader, useUiStore } from './uiStore';

const ui = () => useUiStore.getState();
const tile = () => useGameStore.getState().grid.selected;
const show = () => ui().noteShown({ section: ui().section, tile: tile(), platformId: useGameStore.getState().galaxies.activePlatformId ?? null });
const pick = (pos: { x: number; y: number }, panel: 'inspector' | 'build' = 'inspector') => {
  useGameStore.getState().selectTile(pos);
  ui().openForTile(panel);
  show();
};

beforeEach(() => {
  useGameStore.getState().resetGame();
  setPanelScrollReader(() => 0);
  ui().close();
  useUiStore.setState({ marketTab: 'spot', financeTab: 'savings', loansTab: 'bank' });
  show();
});

describe('назад по ссылкам', () => {
  it('контракт → «Купить» → назад: снова «Контракты», прокрученные туда же', () => {
    ui().openMarket('contracts');
    show();
    setPanelScrollReader(() => 420);
    followGoalLink({ target: { to: 'market', tab: 'spot', good: 'steel', amount: '5' } });
    expect(ui().marketTab).toBe('spot');
    goBack();
    expect(ui()).toMatchObject({ section: 'market', marketTab: 'contracts', trail: [] });
    expect(ui().scrollBack?.top).toBe(420);
  });

  it('вкладка, которую ссылка сменила вторым действием, в дорогу не попадает', () => {
    ui().openFinance('invest');
    show();
    followGoalLink({ target: { to: 'finance', tab: 'loans', loans: 'players' } });
    expect(ui()).toMatchObject({ financeTab: 'loans', loansTab: 'players' });
    goBack();
    expect(ui()).toMatchObject({ financeTab: 'invest', loansTab: 'bank' });
  });

  it('найденное в меню → настройка → статья → назад: снова тот же список, а закрыли — поле чистое', () => {
    ui().openSearch();
    show();
    ui().setMenuQuery('звук');
    followGoalLink({ target: { to: 'settings', tab: 'audio' } });
    show();
    expect(ui()).toMatchObject({ section: 'settings', settingsTab: 'audio' });
    ui().openHelp({ entryId: 'settings' });
    show();
    expect(ui()).toMatchObject({ section: 'help', helpView: { entryId: 'settings' } });
    goBack();
    expect(ui()).toMatchObject({ section: 'settings', settingsTab: 'audio' });
    goBack();
    expect(ui()).toMatchObject({ section: 'menu', menuQuery: 'звук' });
    ui().close();
    expect(ui().menuQuery).toBe('');
  });

  it('раздел из меню: «Назад» телефона проходит через меню, а с полосы — сразу закрывает', () => {
    const steps = () => ui().trail.length + (ui().viaMenu ? 1 : 0);
    ui().open('menu');
    ui().open('power');
    show();
    ui().open('build');
    show();
    expect(steps()).toBe(2);
    goBack();
    expect([ui().section, steps()]).toEqual(['power', 1]);
    goBack();
    expect([ui().section, steps()]).toEqual(['menu', 0]);
    ui().toggle('build');
    expect(steps()).toBe(0);
    ui().open('menu');
    ui().open('fleet');
    ui().clearTrail();
    expect(steps()).toBe(0);
  });

  it('меню, полоса и крестик начинают дорогу заново', () => {
    const wander = () => {
      ui().open('fleet');
      show();
      ui().open('research');
      show();
      expect(ui().trail).toHaveLength(1);
    };
    wander();
    ui().open('menu');
    expect(ui().trail).toEqual([]);
    wander();
    ui().toggle('market');
    expect(ui().trail).toEqual([]);
    ui().open('research');
    ui().close();
    expect(ui().trail).toEqual([]);
  });
});

describe('карточка здания', () => {
  it('с карты — к списку, из списка — в меню', () => {
    pick(getBasePos(useGameStore.getState().grid));
    goBack();
    expect(ui().section).toBe('inspector');
    expect(tile()).toBeNull();
    show();
    goBack();
    expect(ui().section).toBe('menu');
  });

  it('из «Боя» по ссылке — обратно в «Бой», без остановки на списке', () => {
    const base = getBasePos(useGameStore.getState().grid);
    ui().open('combat');
    show();
    // Ссылка выбирает клетку и открывает карточку одним нажатием, а панель узнаёт о клетке уже после.
    useGameStore.getState().selectTile(base);
    ui().open('inspector');
    ui().openForTile('inspector');
    show();
    expect(ui().trail.map((place) => place.section)).toEqual(['combat']);
    goBack();
    expect(ui().section).toBe('combat');
  });

  it('карточка → каталог → назад: та же клетка; снесли её — список, а не пустая клетка', () => {
    const base = getBasePos(useGameStore.getState().grid);
    pick(base);
    ui().open('build');
    useGameStore.getState().selectTile(null);
    show();
    goBack();
    expect(ui().section).toBe('inspector');
    expect(tile()).toEqual(base);

    const empty = { x: base.x + 3, y: base.y };
    pick(empty);
    ui().open('research');
    show();
    goBack();
    expect(ui().section).toBe('inspector');
    expect(tile()).toBeNull();
  });
});

it('каталог по ссылке — на названной вкладке, по клетке — на «Все», а из меню — на вкладке игрока', () => {
  useGameStore.getState().setUiPrefs({ buildPanel: { category: 'mining' } });
  followGoalLink({ target: { to: 'catalog', category: 'storage' } });
  show();
  expect(ui().catalogCategory).toBe('storage');
  ui().open('research');
  show();
  goBack();
  expect(ui().catalogCategory).toBe('storage');
  ui().close();
  pick({ x: 1, y: 1 }, 'build');
  // «Добыча» прошлого раза на клетке без жилы не предлагала ничего, что туда встаёт.
  expect(ui().catalogCategory).toBe('all');
  ui().close();
  ui().open('build');
  expect(ui().catalogCategory).toBeNull();
  expect(useGameStore.getState().uiPrefs.buildPanel.category).toBe('mining');
});
