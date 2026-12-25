/**
 * Ссылки в репликах ИКАРа (просьба Rustam: «нажал — перешёл туда, о чём говорит ИКАР»).
 *
 * Ссылка ищется по id реплики, и опечатка в ключе молча выключила бы её: кнопка просто не
 * появится, и ни один экран об этом не скажет. Поэтому ключи сверяются с настоящими репликами,
 * а у каждой реплики главы — той самой «Найдены чертежи корабля» — ссылка обязана быть.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { followIcarusLink, icarusLineLink, linkedLineIds } from './icarusLinks';
import { supplyLink } from './supplyLinks';
import { useUiStore } from './uiStore';
import { useGameStore } from './gameStore';
import { ICARUS_LINES, PROLOGUE_LINES } from '../core/icarus/lines';
import { CHAPTERS } from '../core/constants/chapters';

/** Реплики сцены торговца живут в gameStore.updateNpcTrader, а не в lines.ts. */
const TRADER_SCENE = ['trader_discovery', 'trader_signal', 'trader_offer', 'trader_income', 'trader_thanks'];

beforeEach(() => {
  useGameStore.getState().resetGame();
  useUiStore.setState({ section: null });
});

describe('ссылки реплик', () => {
  it('каждый ключ — настоящая реплика', () => {
    const real = new Set([...PROLOGUE_LINES, ...ICARUS_LINES].map((line) => line.id).concat(TRADER_SCENE));
    for (const id of linkedLineIds()) expect(real.has(id), id).toBe(true);
  });

  it('у каждой реплики главы есть ссылка; проект корабля ведёт во флот', () => {
    for (const chapter of CHAPTERS.filter((c) => c.prestigeRequired > 0)) {
      expect(icarusLineLink(`chapter_${chapter.number}`), `глава ${chapter.number}`).not.toBeNull();
    }
    const ship = CHAPTERS.find((c) => c.line.startsWith('Найден проект корабля'))!;
    expect(icarusLineLink(`chapter_${ship.number}`)?.target).toEqual({ kind: 'section', section: 'fleet' });
  });

  it('реплике-настроению ссылка не нужна', () => {
    expect(icarusLineLink('flavor_quiet')).toBeNull();
    expect(icarusLineLink('prologue_1')).toBeNull();
  });

  it('переход открывает раздел, вкладку ядра и категорию постройки', () => {
    followIcarusLink(icarusLineLink('chapter_6')!.target);
    expect(useUiStore.getState().section).toBe('fleet');

    followIcarusLink(icarusLineLink('archivist_hint')!.target);
    expect(useUiStore.getState().section).toBe('demons');
    expect(useUiStore.getState().icarusTab).toBe('automation');

    followIcarusLink(icarusLineLink('energy_starving')!.target);
    expect(useUiStore.getState().section).toBe('build');
    expect(useUiStore.getState().catalogBuilding).toBe('generator_mk1');
    // Вкладка каталога, выбранная игроком, остаётся его (bigplan 77).
    expect(useGameStore.getState().uiPrefs.buildPanel.category).toBe('all');
  });

  it('о полных складах — в «Склад», а не в каталог: там и что полно, и где место (bigplan 77)', () => {
    followIcarusLink(icarusLineLink('storage_caps')!.target);
    expect(useUiStore.getState()).toMatchObject({ warehouseOpen: true, section: null });
    useUiStore.getState().setWarehouseOpen(false);
  });

  it('«нет топлива» открывает караван к той самой платформе с её топливом (bigplan 77)', () => {
    const follow = () => followIcarusLink(icarusLineLink('platform_out_of_fuel')!.target);
    follow();
    expect(useUiStore.getState()).toMatchObject({ section: 'logistics', caravanDraft: null });
    const tank = (share: number) => ({ fuel: [{ resource: 'gasoline', share, left: 0, grace: false }] });
    useGameStore.setState((s) => ({
      galaxies: { ...s.galaxies, platforms: [{ id: 'p1', name: 'П1', status: tank(1) }, { id: 'p2', name: 'П2', status: tank(0) }] as never },
    }));
    follow();
    expect(useUiStore.getState().caravanDraft).toMatchObject({ platformId: 'p2', cargo: 'gasoline' });
  });

  it('реплики о перезапуске открывают «Перезапуск», а совет про чертёж — «Чертежи» (bigplan 73)', () => {
    for (const id of ['prestige_offer', 'archive_exhausted', 'maps_differ']) {
      useUiStore.setState({ section: null, prestigeTab: 'upgrades' });
      followIcarusLink(icarusLineLink(id)!.target);
      expect(useUiStore.getState(), id).toMatchObject({ section: 'prestige', prestigeTab: 'prestige' });
    }
    followIcarusLink(supplyLink({ kind: 'prestige' })!.target);
    expect(useUiStore.getState()).toMatchObject({ section: 'prestige', prestigeTab: 'blueprints' });
  });

  it('раздел, открытый без названной вкладки, выбирает её сам; технология открывает дерево', () => {
    const ui = useUiStore.getState();
    ui.openPrestige('ascension');
    ui.open('prestige');
    expect(useUiStore.getState().prestigeTab).toBeNull();
    ui.openResearch('repeatable');
    ui.openTechnology('space_stations');
    expect(useUiStore.getState()).toMatchObject({ section: 'research', researchTab: 'tree', techFocus: { technologyId: 'space_stations' } });
  });

  it('реплика о клетке ведёт к ней на карте, а не в раздел (bigplan 77)', () => {
    expect(icarusLineLink('deposit_running_low', '3,17')).toEqual({ label: 'Показать', target: { kind: 'tile', key: '3,17' } });
    // Реплики из старых сейвов клетки не знают — и никуда не зовут.
    expect(icarusLineLink('deposit_running_low')).toBeNull();
  });
});
