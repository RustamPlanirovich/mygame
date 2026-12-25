/**
 * Чем торгует рынок базы (bigplan 73): продаётся всё торгуемое со склада, покупается то, чьё производство
 * открыто. Проверяется на настоящем каталоге зданий: новое здание проходит по тем же правилам без правки теста.
 */

import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { QUANTUM_BLUEPRINTS, blueprintForBuilding, blueprintForTechnology } from '../constants/blueprints';
import { BASIC_GOODS, MARKET_RESOURCES } from '../constants/market';
import { TECHNOLOGIES, getTechnologyForBuilding } from '../constants/technologies';
import type { ResourceType, TechnologyId, TradeResourceType } from '../gameTypes';
import { D } from '../math/format';
import { buildingGateOf, type BuildingAccessState } from './buildingAccess';
import { closedSpotGoods, isSpotBuyOpen, isStockFull, openSpotGoods, spotBuyLock, spotChips, spotGoods, unsellable } from './spotMarket';

const ALL_TECH = Object.fromEntries(Object.keys(TECHNOLOGIES).map((id) => [id, true]));
const state = (over: { tech?: Record<string, boolean>; prestige?: number; blueprints?: string[]; culture?: number } = {}) =>
  buildingGateOf({
    research: { technologies: over.tech ?? {} },
    prestige: { prestigeCount: over.prestige ?? 9, blueprints: over.blueprints ?? QUANTUM_BLUEPRINTS.map((b) => b.id) },
    scenario: { completedIds: [], unlockedAll: true, waveNear: false },
    culture: { currentLevel: over.culture ?? 99 },
    grid: { tiles: {} },
    galaxies: { platforms: [], unlockedGalaxies: [] },
  } as unknown as BuildingAccessState);

const techsOf = (resource: ResourceType) =>
  BUILDINGS_WITH_PROXIMITY.filter((b) => b.production?.[resource]?.gt(0)).map((b) => getTechnologyForBuilding(b.id)!);

describe('покупка на рынке базы', () => {
  it('без технологий продаются руда, лёд, углерод и сталь; пластик — нет', () => {
    const open = openSpotGoods(BUILDINGS_WITH_PROXIMITY, state());
    for (const r of BASIC_GOODS) expect(open).toContain(r);
    expect(open).not.toContain('plastic');
    expect(open).not.toContain('weapon');
  });

  it.each(['plastic', 'titanium', 'weapon'] as TradeResourceType[])('%s открывают технологии его заводов', (resource) => {
    const techs = techsOf(resource);
    const locked = state({ tech: { ...ALL_TECH, ...Object.fromEntries(techs.map((t) => [t.id, false])) } });
    expect(isSpotBuyOpen(resource, BUILDINGS_WITH_PROXIMITY, locked)).toBe(false);
    // Называет ближайшую из технологий, а не первую по каталогу.
    const nearest = techs.reduce((a, b) => (b.era < a.era ? b : a));
    expect(spotBuyLock(resource, BUILDINGS_WITH_PROXIMITY, locked)?.text).toContain(`«${nearest.name}»`);

    const open = state({ tech: ALL_TECH });
    expect(isSpotBuyOpen(resource, BUILDINGS_WITH_PROXIMITY, open)).toBe(true);
    expect(spotBuyLock(resource, BUILDINGS_WITH_PROXIMITY, open)).toBeNull();
  });

  it('закрытое чертежом отправляет за чертежом, а не к технологии', () => {
    // Товар, который умеют делать только здания за чертежом.
    const isBehindBlueprint = (id: string) => {
      const tech = getTechnologyForBuilding(id);
      return Boolean(blueprintForBuilding(id) ?? (tech && blueprintForTechnology(tech.id as TechnologyId)));
    };
    const goods = MARKET_RESOURCES.filter((r) => {
      const makers = BUILDINGS_WITH_PROXIMITY.filter((b) => b.production?.[r]?.gt(0));
      return makers.length > 0 && makers.every((b) => isBehindBlueprint(b.id));
    });
    expect(goods.length).toBeGreaterThan(0);
    // Технологий нет: изученная закрытая технология сама считалась бы доказательством чертежа.
    const gate = state({ blueprints: [] });
    for (const r of goods) {
      const lock = spotBuyLock(r, BUILDINGS_WITH_PROXIMITY, gate);
      expect(lock?.kind, r).toBe('blueprint');
      expect(lock?.text, r).toContain('чертёж');
    }
  });

  it('закрытые товары собраны по тому, чем открываются; открытых среди них нет (bigplan 77)', () => {
    const gate = state();
    const groups = closedSpotGoods(MARKET_RESOURCES, BUILDINGS_WITH_PROXIMITY, gate);
    const listed = groups.flatMap((g) => g.goods);
    expect(listed.length).toBe(MARKET_RESOURCES.length - openSpotGoods(BUILDINGS_WITH_PROXIMITY, gate).length);
    expect(new Set(listed).size).toBe(listed.length);
    const names = groups.map((g) => g.lock.name);
    expect(new Set(names).size).toBe(names.length);
    for (const g of groups) for (const r of g.goods) expect(spotBuyLock(r, BUILDINGS_WITH_PROXIMITY, gate)?.name, r).toBe(g.lock.name);
  });

  it('не продаётся то, что лежит и рынку не нужно; отходы и энергию не называем', () => {
    const amounts = { chemicals: 17_800, dark_matter: 20, waste: 500, energy: 1e6, steel: 100, streaming_service: 0.5 };
    const resources = Object.fromEntries(Object.entries(amounts).map(([r, n]) => [r, { amount: D(n) }])) as never;
    expect(unsellable(resources)).toEqual(['chemicals', 'dark_matter']);
  });

  it('список и ответ про один товар совпадают на любом наборе технологий', () => {
    const ids = Object.keys(TECHNOLOGIES);
    for (let n = 0; n <= ids.length; n += 7) {
      const gate = state({ tech: Object.fromEntries(ids.map((id, i) => [id, i < n])), blueprints: n % 2 ? [] : undefined });
      const list = openSpotGoods(BUILDINGS_WITH_PROXIMITY, gate);
      expect(list, `${n} технологий`).toEqual(MARKET_RESOURCES.filter((r) => isSpotBuyOpen(r, BUILDINGS_WITH_PROXIMITY, gate)));
    }
  });

  it('со всеми технологиями и чертежами рынок продаёт всё торгуемое, а чужого не продаёт', () => {
    const gate = state({ tech: ALL_TECH });
    expect(openSpotGoods(BUILDINGS_WITH_PROXIMITY, gate)).toEqual([...MARKET_RESOURCES]);
    expect(isSpotBuyOpen('waste', BUILDINGS_WITH_PROXIMITY, gate)).toBe(false);
    expect(isSpotBuyOpen('dark_matter', BUILDINGS_WITH_PROXIMITY, gate)).toBe(false);
  });
});

describe('списки «Торговли»', () => {
  it('сначала склад, потом то, что можно купить; закрытое и крошки не показываются', () => {
    const stock: Partial<Record<TradeResourceType, number>> = { ore: 5, gasoline: 300, weapon: 0.001 };
    const goods = spotGoods((r) => D(stock[r] ?? 0), new Set<TradeResourceType>(['ore', 'ice', 'plastic']));
    expect(goods).toEqual({ held: ['ore', 'gasoline'], buyable: ['ice', 'plastic'] });
  });

  it('короткая строка: полные первыми, выбранный на виду, даже если его нет на складе (bigplan 73)', () => {
    const held: TradeResourceType[] = ['ore', 'ice', 'carbon', 'steel', 'gasoline'];
    const isFull = (r: TradeResourceType) => r === 'gasoline' || r === 'steel';
    expect(spotChips(held, { isFull, selected: 'ore', limit: 4 })).toEqual(['steel', 'gasoline', 'ore', 'ice']);
    expect(spotChips(held, { isFull, selected: 'plastic', limit: 4 })).toEqual(['plastic', 'steel', 'gasoline', 'ore']);
    expect(spotChips([], { isFull, selected: 'ore', limit: 4 })).toEqual(['ore']);
    expect([isStockFull(D(996), D(1000)), isStockFull(D(900), D(1000)), isStockFull(D(0), D(0))]).toEqual([true, false, false]);
  });
});
