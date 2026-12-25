/** Ссылка с платформы открывает каталог платформы, ссылка цели — базы (bigplan 77). */
import { beforeEach, describe, expect, it } from 'vitest';
import type { SpacePlatform } from '../core/gameTypes';
import { BUILD_CATEGORY_TABS, buildingCategory } from '../core/constants/buildCategories';
import { catalogTab } from '../core/systems/catalogList';
import { followGoalLink } from './goalNavigation';
import { followIcarusLink, icarusLineLink } from './icarusLinks';
import { useGameStore } from './gameStore';
import { useUiStore } from './uiStore';

const onPlatform = () => useGameStore.getState().galaxies.activePlatformId;

beforeEach(() => {
  useGameStore.setState((s) => ({
    galaxies: { ...s.galaxies, platforms: [{ id: 'p1', name: 'Платформа 1' } as SpacePlatform], activePlatformId: 'p1' },
  }));
  useUiStore.setState({ section: 'platforms', catalogBuilding: null, catalogCategory: null });
});

describe('ссылка на каталог', () => {
  it('с платформы остаётся на платформе: станция нужна здесь, а не на базе', () => {
    followGoalLink({ target: { to: 'catalog', category: 'energy' }, stayOnGrid: true });
    expect(onPlatform()).toBe('p1');
    expect(useUiStore.getState().section).toBe('build');
    // Вкладку называет ссылка, выбор самого игрока она не трогает.
    expect(useUiStore.getState().catalogCategory).toBe('energy');
    expect(useGameStore.getState().uiPrefs?.buildPanel?.category).toBe('all');

    followGoalLink({ target: { to: 'building', buildingId: 'solar_panel_mk1' }, stayOnGrid: true });
    expect(onPlatform()).toBe('p1');
    expect(useUiStore.getState().catalogBuilding).toBe('solar_panel_mk1');
  });

  it('цель — про базу и уводит на неё', () => {
    followGoalLink({ target: { to: 'building', buildingId: 'turret_mk1' } });
    expect(onPlatform()).toBeFalsy();
  });

  it('раздел платформы не сбрасывает', () => {
    followGoalLink({ target: { to: 'section', section: 'logistics' } });
    expect(onPlatform()).toBe('p1');
  });
});

/**
 * Каталог застревал на здании прошлой ссылки (bigplan 77): оно жило в самом каталоге, а следующая ссылка меняла только
 * вкладку, и рамка прошлой её перебивала. Проверяем то, что видит игрок: какая вкладка горит и что в рамке.
 */
describe('следующая ссылка при открытом каталоге', () => {
  const shown = () => {
    const { catalogBuilding, catalogCategory } = useUiStore.getState();
    const building = useGameStore.getState().buildings.find((b) => b.id === catalogBuilding);
    return {
      framed: catalogBuilding,
      tab: catalogTab({
        searching: false,
        linked: building && buildingCategory(building),
        wanted: catalogCategory ?? useGameStore.getState().uiPrefs.buildPanel.category,
        tabs: BUILD_CATEGORY_TABS,
      }),
    };
  };
  const smelter = () => followGoalLink({ target: { to: 'building', buildingId: 'steel_smelter_mk1' } });

  it('ИКАР зовёт ставить генератор — в рамке генератор, а не плавильня', () => {
    smelter();
    expect(shown()).toEqual({ framed: 'steel_smelter_mk1', tab: 'processing' });
    followIcarusLink(icarusLineLink('energy_starving')!.target);
    expect(shown()).toEqual({ framed: 'generator_mk1', tab: 'energy' });
  });

  it('цель «30 зданий» открывает «Все» без рамки', () => {
    smelter();
    followGoalLink({ target: { to: 'catalog', category: 'all' } });
    expect(shown()).toEqual({ framed: null, tab: 'all' });
  });

  it('открыли из меню — ни рамки, ни вкладки прошлой ссылки', () => {
    smelter();
    useUiStore.getState().close();
    useUiStore.getState().open('build');
    expect(shown()).toEqual({ framed: null, tab: 'all' });
  });

  it('та же ссылка второй раз снова зовёт к началу списка', () => {
    useUiStore.setState({ catalogAt: 1 });
    smelter();
    expect(useUiStore.getState().catalogAt).toBeGreaterThan(1);
  });
});
