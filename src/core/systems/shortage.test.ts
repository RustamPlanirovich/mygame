/** Нехватка ведёт к стоящему заводу, а без него — туда же, куда зовёт общий совет (bigplan 73). */
import { describe, expect, it } from 'vitest';
import { supplyGoalLink } from '../../features/supplyLinks';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { QUANTUM_BLUEPRINTS, blueprintForTechnology } from '../constants/blueprints';
import { SHIP_DEFINITIONS } from '../constants/ships';
import { TECHNOLOGIES } from '../constants/technologies';
import type { ShipType, TechnologyId } from '../gameTypes';
import { D } from '../math/format';
import { rankProducers } from '../plans/planChain';
import { costLines } from './shipCost';
import { shortageRows, type ShortageState } from './shortage';
import { INITIAL_MARKET } from './baseMarket';

const known = (open: boolean) =>
  Object.fromEntries(Object.values(TECHNOLOGIES).map((t) => [t.id, open && !blueprintForTechnology(t.id as TechnologyId)]));

const state = ({ tech = true, tiles = {}, deposits = ['ore', 'ice', 'carbon', 'natural_gas', 'oil', 'sand', 'uranium', 'chrome', 'titanium', 'copper'], stock = 0 }: {
  tech?: boolean; tiles?: Record<string, string>; deposits?: string[]; stock?: number;
} = {}): ShortageState =>
  ({
    grid: { tiles, deposits: Object.fromEntries(deposits.map((d, i) => [`${i},0`, d])), basePos: { x: 9, y: 9 } },
    maps: { currentMapId: null },
    buildings: BUILDINGS_WITH_PROXIMITY,
    research: { technologies: known(tech), levels: {} },
    market: INITIAL_MARKET,
    politics: { activePolicies: [] },
    currency: { credits: D(1e6) },
    resources: new Proxy({}, { get: () => ({ amount: D(stock), max: D(1e6) }) }),
    prestige: { prestigeCount: 6, upgrades: {}, blueprints: QUANTUM_BLUEPRINTS.map((b) => b.id) },
    scenario: { completedIds: [], unlockedAll: true, waveNear: false },
    culture: { currentLevel: 1 },
    npcTrader: { met: true },
    galaxies: { platforms: [], unlockedGalaxies: [] },
  }) as unknown as ShortageState;

const lack = (id: string, have: number, need: number) => ({ id, need: D(need), have: D(have), short: have < need });
const weapon = (over: Parameters<typeof state>[0]) => shortageRows([lack('weapon', 1, 6)], state(over))[0];

describe('чего не хватает и куда идти', () => {
  it('только нехватка, и разницей: хватающее не названо', () => {
    const rows = shortageRows([lack('steel', 200, 100), lack('credits', 0, 5000), lack('weapon', 1, 6)], state());
    expect(rows.map((r) => r.label)).toEqual(['Кредиты 5.00K', 'Оружие 5']);
    expect(rows[0].hint).toBeNull();
  });

  it('завод стоит — к нему, нет — в каталог на него же, закрыт — к его технологии', () => {
    const maker = rankProducers('weapon', BUILDINGS_WITH_PROXIMITY, known(true) as never)[0];
    expect(weapon({ tiles: { '3,3': maker.id } })).toMatchObject({ placedId: maker.id });

    const missing = weapon({});
    expect(missing.placedId).toBeUndefined();
    const build = supplyGoalLink(missing.advice!)!;
    expect(build.target).toMatchObject({ to: 'building' });
    const named = BUILDINGS_WITH_PROXIMITY.find((b) => b.id === (build.target as { buildingId: string }).buildingId)!;
    expect(missing.hint).toContain(named.name);

    const locked = weapon({ tech: false });
    const target = supplyGoalLink(locked.advice!)!.target as { to: string; technologyId: string };
    expect(target.to).toBe('technology');
    expect(locked.hint).toContain(TECHNOLOGIES[target.technologyId as TechnologyId].name);
  });

  it('у каждого ресурса каждого корабля есть ответ, и в нём нет сырых id (bigplan 71, Б19)', () => {
    for (const type of Object.keys(SHIP_DEFINITIONS) as ShipType[]) {
      for (const tech of [true, false]) {
        for (const row of shortageRows(costLines(SHIP_DEFINITIONS[type].buildCost, () => D(0)), state({ tech }))) {
          expect(`${row.label} ${row.hint}`, type).not.toMatch(/[a-z]_[a-z]/);
          if (row.id !== 'credits') expect(row.hint, `${type}: ${row.id}`).toBeTruthy();
        }
      }
    }
  });

  it('что продаёт рынок — с готовой покупкой: недостающее, а не вся цена (bigplan 77)', () => {
    expect(weapon({}).offer).toMatchObject({ good: 'weapon', affordable: true });
    expect(weapon({}).offer!.amount.toNumber()).toBe(5);
    expect(weapon({ tech: false }).offer).toBeUndefined();
  });

  it('заводу не хватает того, чего здесь не добыть, — только покупка, без дороги в тупик (bigplan 77)', () => {
    expect(weapon({}).advice?.buildingId).toBeDefined();
    const deadEnd = weapon({ deposits: ['ore'] });
    expect(deadEnd.offer).toBeDefined();
    expect(deadEnd.advice).toBeUndefined();
    // Всё на завод уже лежит на складе — дорога снова есть.
    expect(weapon({ deposits: ['ore'], stock: 1e5 }).advice?.buildingId).toBeDefined();
  });
});
