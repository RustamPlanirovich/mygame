import { describe, expect, it } from 'vitest';
import { panelForTile, panelOnRepeat, type TilePanelInput } from './tilePanel';

const tap = (patch: Partial<TilePanelInput>): TilePanelInput => ({
  selected: true,
  occupied: false,
  fullscreen: true,
  justBuilt: false,
  stillInHand: false,
  section: null,
  ...patch,
});

describe('панель по нажатию на клетку', () => {
  it('телефон: построил — остался на карте', () => {
    expect(panelForTile(tap({ occupied: true, justBuilt: true }))).toBe('map');
  });

  it('телефон: постройка не удалась — карта тоже на месте, здание ещё в руке', () => {
    expect(panelForTile(tap({ stillInHand: true }))).toBe('map');
  });

  it('телефон: нажал на готовое здание или пустую клетку — панель открывается', () => {
    expect(panelForTile(tap({ occupied: true }))).toBe('inspector');
    expect(panelForTile(tap({}))).toBe('build');
  });

  it('компьютер: всё по-прежнему, после постройки — инспектор', () => {
    expect(panelForTile(tap({ fullscreen: false, occupied: true, justBuilt: true }))).toBe('inspector');
    expect(panelForTile(tap({ fullscreen: false, stillInHand: true, section: 'build' }))).toBe('build');
  });

  it('телефон: здание появилось при открытой панели — игрок занят ею, на карту не выбрасываем', () => {
    expect(panelForTile(tap({ section: 'inspector', occupied: true, justBuilt: true }))).toBe('inspector');
  });

  it('снёс здание из инспектора — панель не пропадает под рукой', () => {
    expect(panelForTile(tap({ section: 'inspector' }))).toBe('build');
  });

  it('выбор снят: инспектору нечего показывать, остальное не трогаем', () => {
    expect(panelForTile(tap({ selected: false, section: 'inspector' }))).toBe('menu');
    expect(panelForTile(tap({ selected: false, section: 'market' }))).toBeNull();
    expect(panelForTile(tap({ selected: false }))).toBeNull();
  });
});

describe('повторное нажатие на выбранную клетку (bigplan 73)', () => {
  it('открывает клетку поверх любого раздела, кроме «Строительства»', () => {
    for (const section of [null, 'market', 'menu', 'chains'] as const) {
      expect(panelOnRepeat(true, section)).toBe('inspector');
      expect(panelOnRepeat(false, section)).toBe('build');
    }
    expect(panelOnRepeat(false, 'inspector')).toBe('build');
    expect(panelOnRepeat(true, 'build')).toBeNull();
    expect(panelOnRepeat(true, 'inspector')).toBeNull();
  });
});
