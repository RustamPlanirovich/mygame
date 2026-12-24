/**
 * Мегаструктуры через настоящие действия и настоящий шаг: взносы, отмена, сохранение, эффекты
 * (аудит 12.2026, п. 44, 69).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLoadedSave, resetTickSchedule, useGameStore } from './gameStore';
import { serializeGame } from './gameSave';
import { D, formatRate } from '../core/math/format';
import { MEGASTRUCTURES } from '../core/constants/megastructures';
import { megastructureWaste } from '../core/systems/ecologyOutlook';
import { influenceIncome } from '../core/systems/influenceIncome';
import { megastructurePrice } from '../core/systems/megastructureFunding';
import { baseOutputMeter } from '../core/systems/outputMeter';
import { setTuningOverrides } from '../core/tuning/tuning';
import type { MegastructureFunds, MegastructureId, ResourceType } from '../core/gameTypes';

const S = () => useGameStore.getState();
const NOW = new Date('2026-12-24T12:00:00Z').getTime();
const ID = 'dyson_sphere' as const;
const reload = () => applyLoadedSave(JSON.parse(JSON.stringify(serializeGame(S()))));
const stock = (r: ResourceType) => D(S().grid.buffers.base?.[r] ?? 0).toNumber();
const everything = (id: MegastructureId = ID): MegastructureFunds => megastructurePrice(id);
const openTech = () =>
  useGameStore.setState((s) => ({
    research: { ...s.research, technologies: { ...s.research.technologies, megastructures: true, quantum_teleport: true, ai_restoration: true } },
  }));

/** Положить на склад: и буфер, и вместимость. */
const give = (goods: Partial<Record<ResourceType, number>>, room = 1e9) =>
  useGameStore.setState((s) => {
    const base = { ...s.grid.buffers.base };
    const resources = { ...s.resources };
    for (const [r, amount] of Object.entries(goods) as Array<[ResourceType, number]>) {
      base[r] = String(amount);
      resources[r] = { ...resources[r], amount: D(amount), max: D(room) };
    }
    return { resources, grid: { ...s.grid, buffers: { ...s.grid.buffers, base } } };
  });
const wallet = (credits: number, researchPoints: number, influence: number) =>
  useGameStore.setState((s) => ({
    currency: { ...s.currency, credits: D(credits), researchPoints: D(researchPoints), influence: D(influence) },
  }));
const rich = (id: MegastructureId = ID) => {
  const { credits, researchPoints, influence, ...goods } = everything(id);
  give(Object.fromEntries(Object.entries(goods).map(([r, a]) => [r, a!.toNumber()])));
  wallet(credits!.toNumber(), researchPoints!.toNumber(), influence!.toNumber());
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  S().resetGame();
  openTech();
});
afterEach(() => {
  setTuningOverrides({});
  S().resetGame();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('взносы', () => {
  it('списываются со склада базы и переживают шаг и загрузку', () => {
    give({ steel: 1_000 });
    wallet(500, 40, 3);
    S().fundMegastructure(ID, { steel: D(600), credits: D(200), researchPoints: D(1e9), influence: D(1) });
    expect(stock('steel')).toBe(400);
    expect(S().currency.credits.toNumber()).toBe(300);
    expect(S().currency.researchPoints.toNumber()).toBe(0);
    expect(S().currency.influence.toNumber()).toBe(2);

    reload();
    S().tick(0.05);
    const funds = S().megastructures.funds[ID]!;
    expect(funds.steel!.toNumber()).toBe(600);
    expect(funds.researchPoints!.toNumber()).toBe(40);
    // Буфер — источник склада: списание только с зеркала вернулось бы на этом шаге.
    expect(stock('steel')).toBe(400);
    expect(S().megastructures.constructionQueue).toHaveLength(0);
  });

  it('последний взнос начинает стройку, а достроенная закрывает запись о взносах', () => {
    rich();
    S().fundMegastructure(ID, { ...everything(), steel: D(1) });
    expect(S().megastructures.constructionQueue).toHaveLength(0);
    S().fundMegastructure(ID, everything());
    expect(S().megastructures.constructionQueue).toHaveLength(1);

    vi.setSystemTime(NOW + MEGASTRUCTURES[ID].buildTime * 1000 + 1);
    S().tick(0.05);
    expect(S().megastructures.built[ID]?.active).toBe(true);
    expect(S().megastructures.funds[ID]).toBeUndefined();
  });

  it('без технологии не принимаются', () => {
    useGameStore.setState((s) => ({ research: { ...s.research, technologies: {} as typeof s.research.technologies } }));
    rich();
    S().fundMegastructure(ID, everything());
    expect(S().megastructures.funds[ID]).toBeUndefined();
    expect(S().currency.credits.eq(everything().credits!)).toBe(true);
  });

  it('цену снизили до уже внесённого — стройку начинает кнопка', () => {
    rich();
    S().fundMegastructure(ID, { ...everything(), steel: D(500_000) });
    setTuningOverrides({ 'megastructures.price_divisor.resources': 10_000 });
    S().startMegastructure(ID);
    expect(S().megastructures.constructionQueue).toHaveLength(1);
    // Лишнее не вернулось и не пропало: оно всё ещё в записи и вернётся при отмене.
    expect(S().megastructures.funds[ID]!.steel!.toNumber()).toBe(500_000);
  });
});

describe('отмена', () => {
  it('внёс всё — отменил стройку — забрал: ровно то же самое', () => {
    rich();
    const before = { ...S().currency };
    S().fundMegastructure(ID, everything());
    S().withdrawMegastructureFunds(ID);
    // Во время стройки забрать нельзя: иначе она достроится даром.
    expect(S().megastructures.funds[ID]?.steel?.eq(everything().steel!)).toBe(true);
    expect(stock('steel')).toBe(0);

    S().cancelMegastructure(ID);
    S().withdrawMegastructureFunds(ID);
    S().tick(0);
    expect(S().currency.credits.toNumber()).toBe(before.credits.toNumber());
    expect(S().currency.researchPoints.toNumber()).toBe(before.researchPoints.toNumber());
    expect(S().currency.influence.toNumber()).toBe(before.influence.toNumber());
    expect(stock('steel')).toBe(everything().steel!.toNumber());
    expect(S().megastructures.funds[ID]).toBeUndefined();

    S().withdrawMegastructureFunds(ID);
    expect(stock('steel')).toBe(everything().steel!.toNumber());
  });

  it('на полном складе остаток ждёт во взносах, а не сгорает', () => {
    give({ steel: 1_000 }, 1_000);
    S().fundMegastructure(ID, { steel: D(1_000) });
    give({ steel: 700 }, 1_000);
    S().withdrawMegastructureFunds(ID);
    expect(stock('steel')).toBe(1_000);
    expect(S().megastructures.funds[ID]!.steel!.toNumber()).toBe(700);
    expect(S().galaxies.notifications.at(-1)!.title).toBe('Вернулись не все взносы');
  });

  it('стройку из старого сейва, без записи о взносах, отменить нельзя', () => {
    useGameStore.setState({
      megastructures: { funds: {}, built: {}, constructionQueue: [{ megastructureId: ID, startedAt: NOW, duration: 1e6 }] },
    });
    S().cancelMegastructure(ID);
    expect(S().megastructures.constructionQueue).toHaveLength(1);
  });
});

describe('эффекты в шаге игры (п. 69)', () => {
  const build = (...ids: MegastructureId[]) =>
    useGameStore.setState({
      megastructures: {
        funds: {},
        constructionQueue: [],
        built: Object.fromEntries(ids.map((id) => [id, { completedAt: 1, buildProgress: 100, active: true }])),
      },
    });
  /** Улучшения престижа для прогона: `run` начинает с чистой партии. */
  let upgrades: ReturnType<typeof S>['prestige']['upgrades'] = {};
  /** База с шахтой, лабораторией и запасом энергии; сколько набежало за десять секунд. */
  const run = (...ids: MegastructureId[]) => {
    S().resetGame();
    resetTickSchedule();
    const tiles = { '0,1': 'solar_panel_mk1', '1,1': 'miner_mk1', '1,2': 'research_center_mk1' };
    useGameStore.setState((s) => ({
      grid: {
        ...s.grid,
        tiles,
        // Одна жила, а не случайная карта: соседние жилы дали бы шахте разный бонус в двух прогонах.
        deposits: { '1,1': 'ore' },
        depositReserves: { '1,1': { left: '1e9', total: '1e9' } as never },
      },
      buildings: s.buildings.map((b) => ({ ...b, count: Object.values(tiles).filter((id) => id === b.id).length })),
      randomEvents: { ...s.randomEvents, eventsEnabled: false },
      combat: { ...s.combat, nextWaveAt: NOW + 1e12, waveEndsAt: 0 },
      prestige: { ...s.prestige, upgrades },
    }));
    give({ energy: 1e6, ore: 0 }, 1e12);
    build(...ids);
    const before = { rp: S().currency.researchPoints.toNumber(), influence: S().currency.influence.toNumber() };
    for (let i = 0; i < 100; i++) {
      vi.advanceTimersByTime(100);
      S().tick(0.1);
    }
    return {
      rp: S().currency.researchPoints.toNumber() - before.rp,
      influence: S().currency.influence.toNumber() - before.influence,
      // Вместе с буфером клетки: на склад добыча уезжает партиями, и за десять секунд это видно.
      ore: Object.values(S().grid.buffers).reduce((sum, row) => sum + D(row?.ore ?? 0).toNumber(), 0),
      consumption: S().energyConsumption.toNumber(),
    };
  };

  it('Врата: исследования ×5 и производство ×1,3', () => {
    const plain = run();
    const gate = run('dimensional_gate');
    expect(plain.rp).toBeGreaterThan(0);
    expect(gate.rp / plain.rp).toBeCloseTo(5, 1);
    expect(gate.ore / plain.ore).toBeCloseTo(1.3, 1);
  });

  it('Сфера: производство ×1,5, здания тратят вдесятеро меньше энергии', () => {
    const plain = run();
    const sphere = run('dyson_sphere');
    expect(sphere.ore / plain.ore).toBeCloseTo(1.5, 1);
    // Ускорение производства поднимает и расход — поэтому ×1,5 × 0,1.
    expect(sphere.consumption / plain.consumption).toBeCloseTo(0.15, 2);
  });

  it('Сфера множит и отходы, а карточка называет ставку, которую потом даст шаг (bigplan 73)', () => {
    run();
    const before = { ...baseOutputMeter.waste };
    expect(before.waste).toBeGreaterThan(0);
    const promised = megastructureWaste(MEGASTRUCTURES.dyson_sphere.effects.productionBonus!, 1, false, S().pollution, before)!;
    run('dyson_sphere');
    expect(baseOutputMeter.waste.waste / before.waste).toBeCloseTo(1.5, 6);
    expect(promised.text).toContain(formatRate(D(baseOutputMeter.waste.waste)));
  });

  it('Врата: караван в чужую галактику идёт секунду, внутри своей — как прежде', () => {
    const trip = (galaxyId: 'galaxy_1_nebula_beginning' | 'galaxy_2_gas_giants', ...ids: MegastructureId[]) => {
      S().resetGame();
      build(...ids);
      give({ ore: 100 });
      useGameStore.setState((s) => ({
        galaxies: { ...s.galaxies, fuelReserve: D(1e6), platforms: [{ id: 'p', galaxyId }] as never },
      }));
      S().sendCaravan('main_base', 'p', { ore: D(10) });
      const [caravan] = S().intergalacticLogistics.caravans;
      return (caravan.arrivalTime - caravan.departureTime) / 1000;
    };
    expect(trip('galaxy_2_gas_giants')).toBe(180);
    expect(trip('galaxy_2_gas_giants', 'dimensional_gate')).toBe(1);
    expect(trip('galaxy_1_nebula_beginning', 'dimensional_gate')).toBe(30);
  });

  it('влияние капает за секунду, а не за шаг', () => {
    expect(run('ring_world', 'quantum_supercomputer').influence).toBeCloseTo(60_000, 0);
  });

  it('«Освободитель» удваивает и влияние мегаструктур: шаг, шапка и «Политика» говорят одно (bigplan 73)', () => {
    const plain = run('ring_world', 'quantum_supercomputer').influence;
    upgrades = { enlightened_one: 1 };
    try {
      expect(run('ring_world', 'quantum_supercomputer').influence / plain).toBeCloseTo(2, 6);
      expect(influenceIncome(S())).toBe(12_000);
    } finally {
      upgrades = {};
    }
  });
});
