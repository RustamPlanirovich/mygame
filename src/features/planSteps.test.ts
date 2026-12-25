/** Шаг пункта из «Планов» (bigplan 77): шахту без жилы предлагали строить, а молоток вместо здания открывал каталог. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DepositType, SpacePlatform } from '../core/gameTypes';
import { TECHNOLOGIES } from '../core/constants/technologies';
import { D } from '../core/math/format';
import { useGameStore } from './gameStore';
import { baseFits, planStep, takeFromPlan } from './planSteps';
import { useUiStore } from './uiStore';

vi.mock('../hooks/usePanelFullscreen', () => ({ isPanelFullscreen: () => false }));

const start = useGameStore.getState();
const step = (kind: string, refId: string, targetCount: number | null = null) => planStep({ kind, refId, targetCount }, useGameStore.getState())!;

/** Первый перезапуск позади, рынок открыт, технологии первых трёх эр изучены. */
function party({ deposits = { '3,3': 'ore' }, tech = 3, tiles = {} }: { deposits?: Record<string, DepositType>; tech?: number; tiles?: Record<string, string> } = {}) {
  useGameStore.setState({
    ...start,
    prestige: { ...start.prestige, prestigeCount: 1 },
    research: {
      ...start.research,
      technologies: Object.fromEntries(Object.values(TECHNOLOGIES).map((t) => [t.id, t.era <= tech])) as typeof start.research.technologies,
    },
    grid: { ...start.grid, deposits, tiles, depositReserves: {}, selectedBuildId: null },
    galaxies: { ...start.galaxies, activePlatformId: undefined },
    resources: { ...start.resources, chrome: { ...start.resources.chrome, amount: D(3), max: D(1000) } },
  });
}

beforeEach(() => {
  party();
  useUiStore.setState({ mapHint: null, section: 'plans' });
});

describe('что делать с пунктом списка', () => {
  it('открытое здание — в руку, закрытое — к своей технологии', () => {
    expect(step('building', 'miner_mk1')).toMatchObject({ obstacle: null, action: { label: 'Поставить', build: 'miner_mk1' } });
    party({ tech: 0 });
    const locked = step('building', 'steel_smelter_mk1');
    expect(locked.obstacle).toMatch(/^Нужна технология «.+»$/);
    expect(locked.action).toMatchObject({ target: { to: 'technology' } });
  });

  it('шахте негде встать — вместо «Поставить» покупка того, что она добывает', () => {
    const mine = step('building', 'chrome_mine_mk1');
    expect(mine.obstacle).toBe('На этой планете нет жилы «Хром»');
    expect(mine.action).toMatchObject({ label: 'Купить', target: { to: 'market', tab: 'spot', good: 'chrome' } });
    party({ tiles: { '3,3': 'miner_mk1' } });
    expect(step('building', 'miner_mk1').obstacle).toMatch(/^Свободных жил /);
  });

  it('ресурс, которого здесь не добыть, назван покупкой — ровно недостающего', () => {
    const chrome = step('resource', 'chrome', 10);
    expect(chrome.title).toBe('Купить на рынке: Хром');
    expect(chrome.action).toMatchObject({ target: { good: 'chrome', amount: '7' } });
    // Цели нет — нет и числа; цель достигнута — покупать нечего.
    expect((step('resource', 'chrome').action as { target: object }).target).not.toHaveProperty('amount', expect.any(String));
    expect(step('resource', 'chrome', 3)).toMatchObject({ action: null, reached: true });
    // Рынок хромом не торгует: его шахта ещё не открыта.
    party({ tech: 1 });
    expect(step('resource', 'chrome', 10).title).toBe('Достать: Хром');
  });

  it('жила есть — ресурс зовётся по имени', () => {
    party({ deposits: { '3,3': 'chrome' } });
    expect(step('resource', 'chrome', 10)).toMatchObject({ title: 'Хром', obstacle: null });
  });

  it('пункт без ссылки на игру шага не даёт', () => {
    expect(planStep({ kind: 'note', refId: null }, useGameStore.getState())).toBeNull();
    expect(planStep({ kind: 'building', refId: 'нет_такого' }, useGameStore.getState())).toBeNull();
  });
});

describe('взять из списка', () => {
  it('здание сразу в руке, а добытчику показана жила', () => {
    takeFromPlan('miner_mk1');
    expect(useGameStore.getState().grid.selectedBuildId).toBe('miner_mk1');
    expect(useUiStore.getState().mapHint).toMatchObject({ x: 3, y: 3 });
  });

  it('с платформы — сначала на базу: списки про неё', () => {
    useGameStore.setState((s) => ({
      galaxies: { ...s.galaxies, platforms: [{ id: 'p1', name: 'Платформа 1' } as SpacePlatform], activePlatformId: 'p1' },
    }));
    takeFromPlan('steel_smelter_mk1');
    expect(useGameStore.getState().galaxies.activePlatformId).toBeFalsy();
    expect(useGameStore.getState().grid.selectedBuildId).toBe('steel_smelter_mk1');
  });
});

it('на базе не место обороне платформы и шахте без жилы', () => {
  const fits = baseFits(useGameStore.getState());
  const fit = (id: string) => fits(useGameStore.getState().buildings.find((b) => b.id === id)!);
  expect([fit('miner_mk1'), fit('steel_smelter_mk1'), fit('chrome_mine_mk1'), fit('defense_turret_mk1')]).toEqual([true, true, false, false]);
});
