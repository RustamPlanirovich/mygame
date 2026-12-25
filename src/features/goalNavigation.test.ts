/** Ссылка с платформы открывает каталог платформы, ссылка цели — базы (bigplan 77). */
import { beforeEach, describe, expect, it } from 'vitest';
import type { SpacePlatform } from '../core/gameTypes';
import { followGoalLink } from './goalNavigation';
import { useGameStore } from './gameStore';
import { useUiStore } from './uiStore';

const onPlatform = () => useGameStore.getState().galaxies.activePlatformId;

beforeEach(() => {
  useGameStore.setState((s) => ({
    galaxies: { ...s.galaxies, platforms: [{ id: 'p1', name: 'Платформа 1' } as SpacePlatform], activePlatformId: 'p1' },
  }));
  useUiStore.setState({ section: 'platforms', buildFocus: null });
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
    expect(useUiStore.getState().buildFocus?.buildingId).toBe('solar_panel_mk1');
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
