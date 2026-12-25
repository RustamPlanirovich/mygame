/** Красное у платформы — только когда она погибнет (bigplan 73). Числа — те же, что у шага игры. */
import { describe, expect, it } from 'vitest';
import type { Building, Ship, SpacePlatform } from '../gameTypes';
import { INITIAL_POLITICS } from '../constants/initialState';
import { D } from '../math/format';
import { platformBattle, platformBattleContext, platformHullWarning, platformVerdict, sortPlatforms } from './platformSafety';

const NOW = 1_800_000_000_000;
const CATALOG = [{ id: 'defense_turret_mk1', combat: { dps: D(25), energyPerSecond: D(8) } }] as unknown as Building[];

interface Setup {
  turrets?: number;
  hull?: number;
  /** Запас прочности врага; ноль — врагов нет. */
  enemyHp?: number;
  energy?: number;
  ships?: number;
}

const view = ({ turrets = 0, hull = 1000, enemyHp = 0, energy = 1, ships = 0 }: Setup) => {
  const platform = {
    id: 'p1',
    galaxyId: 'galaxy_1_nebula_beginning',
    hp: D(hull), maxHp: D(1000), armor: D(0), maxArmor: D(0),
    // В бою щит уже сбит: срок до гибели — это корпус, делённый на урон.
    shieldHp: D(enemyHp > 0 ? 0 : 500), shieldMaxHp: D(500),
    grid: { tiles: Object.fromEntries(Array.from({ length: turrets }, (_, i) => [`${i},0`, 'defense_turret_mk1'])) },
    combat: { enemies: enemyHp > 0 ? [{ hp: D(enemyHp), dps: D(50) }] : [], nextWaveAt: NOW + 90_000 },
    status: { energyEfficiency: energy, fuel: [] },
  } as unknown as SpacePlatform;
  const fleet = Array.from({ length: ships }, (_, i) => ({
    id: `s${i}`, type: 'fighter', assignedTo: 'p1', status: 'defending', level: 1, hp: D(500), maxHp: D(500), dps: D(50), armor: D(20), speed: 0.5,
  })) as unknown as Ship[];
  const ctx = platformBattleContext(CATALOG, { ships: fleet, autoDefend: false, autoRetreat: true }, INITIAL_POLITICS.activePolicies, []);
  return platformVerdict(platformBattle(platform, ctx, NOW));
};

describe('приговор платформы', () => {
  it('атака, которую оборона отбивает, — не тревога', () => {
    // 25 урона в секунду по 100 HP — четыре секунды; корпус простоит двадцать.
    const held = view({ turrets: 1, enemyHp: 100 });
    expect(held).toEqual({ tone: 'ok', text: 'Атака: держится, волна отбита через 4с' });
  });

  it('оборона не успевает — красное, со сроком и причиной', () => {
    expect(view({ turrets: 1, enemyHp: 10_000 })).toEqual({ tone: 'danger', text: 'Погибнет через 20с: оборона не успевает' });
    expect(view({ enemyHp: 100 })).toEqual({ tone: 'danger', text: 'Погибнет через 20с: обороны нет' });
    expect(view({ turrets: 1, energy: 0, enemyHp: 100 }).text).toBe('Погибнет через 20с: турели без энергии');
  });

  it('в тишине: без турелей и кораблей спокойствие не обещает', () => {
    expect(view({})).toEqual({ tone: 'warning', text: 'Обороны нет · волна через 1м 30с' });
    expect(view({ turrets: 1 }).tone).toBe('ok');
    expect(view({ ships: 1 }).tone).toBe('ok');
    expect(view({ turrets: 1, energy: 0 }).text).toContain('Турели без энергии');
    // Кораблям энергия платформы не нужна.
    expect(view({ turrets: 1, energy: 0, ships: 1 }).tone).toBe('ok');
  });

  it('избитый корпус — не «под защитой», даже когда турели стоят (bigplan 71, Б31)', () => {
    const wrecked = view({ turrets: 2, hull: 58 });
    expect(wrecked.tone).toBe('warning');
    expect(wrecked.text).toContain('корпус 6%');
    expect(wrecked.text).not.toContain('Под защитой');
    // Царапина — не повод звать чинить.
    expect(view({ turrets: 2, hull: 900 }).tone).toBe('ok');
  });

  it('корпус при смерти не округляется до нуля', () => {
    expect(platformHullWarning(0.001)).toContain('1%');
    expect(platformHullWarning(0.5)).toBeNull();
  });
});

describe('порядок карточек', () => {
  const card = (id: string, galaxyId: string, tone: 'danger' | 'warning' | 'ok') => ({
    id,
    platform: { galaxyId } as Pick<SpacePlatform, 'galaxyId'>,
    verdict: { tone, text: '' },
  });

  it('гибнущие — первыми, остальные — по галактикам и в порядке постройки', () => {
    const order = sortPlatforms([
      card('b', 'galaxy_2_gas_giants', 'ok'),
      card('a2', 'galaxy_1_nebula_beginning', 'warning'),
      card('a1', 'galaxy_1_nebula_beginning', 'ok'),
      card('c', 'galaxy_3_crystal_belts', 'danger'),
    ]).map((v) => v.id);
    expect(order).toEqual(['c', 'a2', 'a1', 'b']);
  });
});
