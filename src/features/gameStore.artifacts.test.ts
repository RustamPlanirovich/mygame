/**
 * Артефакты действуют так, как подписаны (аудит 12.2026, п. 166).
 *
 * «Максимум энергии» увеличивал все склады, а «Маяк Древних», «Навигационный Маяк» и «Карта
 * Звёзд» не делали ничего: их множители считались, но никто их не читал.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLoadedSave, useGameStore } from './gameStore';
import { serializeGame } from './gameSave';
import { GALAXIES, galaxyUnlockCost } from '../core/constants/galaxies';
import { getDiscoveryCost } from '../utils/galaxyGenerator';
import { calculateArtifactBonuses } from '../utils/artifactHelpers';
import { setTuningOverrides } from '../core/tuning/tuning';
import { D } from '../core/math/format';
import type { Artifact, ArtifactEffectType, GalaxyId, ResourceType } from '../core/gameTypes';

const S = () => useGameStore.getState();
const G2: GalaxyId = 'galaxy_2_gas_giants';

const artifact = (id: string, stat: ArtifactEffectType, value: number): Artifact => ({
  id, name: id, description: '', rarity: 'mythic', effects: [{ stat, value, isPercentage: true }],
  level: 0, maxLevel: 10, source: 'galaxy', discoveredAt: 0, slotsRequired: 1,
});

const own = (...list: Artifact[]) =>
  useGameStore.setState((s) => ({ artifacts: { ...s.artifacts, discovered: list, equipped: [], maxSlots: 5 } }));

const caps = () => Object.fromEntries(
  Object.entries(S().resources).map(([r, v]) => [r, v.max.toNumber()]),
) as Record<ResourceType, number>;

const put = (stock: Partial<Record<ResourceType, number>>) =>
  useGameStore.setState((s) => ({
    grid: { ...s.grid, buffers: { ...s.grid.buffers, base: {
      ...s.grid.buffers.base, ...Object.fromEntries(Object.entries(stock).map(([r, v]) => [r, String(v)])),
    } } },
    resources: Object.fromEntries(Object.entries(s.resources).map(([r, v]) =>
      [r, stock[r as ResourceType] === undefined ? v : { ...v, amount: D(stock[r as ResourceType]!) }])) as typeof s.resources,
  }));

beforeEach(() => {
  setTuningOverrides({});
  S().resetGame();
});
afterEach(() => {
  setTuningOverrides({});
  vi.restoreAllMocks();
  S().resetGame();
});

describe('«Максимум энергии»', () => {
  beforeEach(() => own(artifact('seed', 'energyCapacity', 75)));

  it('увеличивает накопитель энергии и не трогает остальные склады', () => {
    S().tick(0.05);
    const before = caps();
    S().equipArtifact('seed');
    S().tick(0.05);
    const { energy, ...others } = caps();
    const { energy: energyBefore, ...othersBefore } = before;
    expect(energy).toBeCloseTo(energyBefore * 1.75, 6);
    expect(others).toEqual(othersBefore);
  });

  it('снятие опускает предел, но накопленную энергию не сжигает', () => {
    S().equipArtifact('seed');
    S().tick(0.05);
    const full = caps().energy;
    put({ energy: full });
    S().unequipArtifact('seed');
    for (let i = 0; i < 5; i += 1) S().tick(0.05);
    expect(caps().energy).toBeCloseTo(full / 1.75, 6);
    expect(S().resources.energy.amount.toNumber()).toBeCloseTo(full, 6);
  });

  it('старый сейв, где артефакт поднимал и руду, открывается с тем же запасом руды', () => {
    S().equipArtifact('seed');
    S().tick(0.05);
    const held = Math.round(caps().ore * 1.75);
    put({ ore: held });
    const payload = JSON.parse(JSON.stringify(serializeGame(S())));
    S().resetGame();
    applyLoadedSave(payload);
    S().tick(0.05);
    expect(S().resources.ore.amount.toNumber()).toBe(held);
    expect(caps().ore).toBeLessThan(held);
  });
});

describe('«Успех экспедиций»', () => {
  const launch = (roll: number, equipped: boolean) => {
    own(artifact('beacon', 'expeditionSuccess', 70));
    if (equipped) S().equipArtifact('beacon');
    put({ energy: 500, steel: 100 });
    useGameStore.setState((s) => ({ starChart: { ...s.starChart, levels: { ...s.starChart.levels, anomaly: 10 } } }));
    vi.spyOn(Math, 'random').mockReturnValue(roll);
    S().startExpedition();
    return S().expedition;
  };

  // Сталь: 35% → 59,5%; аномалия на десятом уровне сканеров: 25% → 42,5%.
  it('поднимает шанс бонусной стали', () => {
    expect(launch(0.5, false).reward).not.toHaveProperty('steel');
    S().resetGame();
    expect(launch(0.5, true).reward).toHaveProperty('steel');
  });

  it('поднимает шанс аномалии', () => {
    expect(launch(0.4, false).anomaly).toBe(false);
    S().resetGame();
    expect(launch(0.4, true).anomaly).toBe(true);
  });
});

describe('«Карта Звёзд»', () => {
  const price = GALAXIES[G2].unlockCost!;
  const money = (credits: number, influence: number) =>
    useGameStore.setState((s) => ({
      currency: { ...s.currency, credits: D(credits), influence: D(influence) },
      research: { ...s.research, technologies: { ...s.research.technologies, gas_exploration: true } },
    }));

  it('открытие списывает цену со скидкой', () => {
    own(artifact('map', 'galaxyUnlockCost', 20));
    S().equipArtifact('map');
    money(price.credits, price.influence);
    S().unlockGalaxy(G2);
    expect(S().galaxies.unlockedGalaxies).toContain(G2);
    expect(S().currency.credits.toNumber()).toBe(price.credits * 0.2);
    expect(S().currency.influence.toNumber()).toBe(price.influence * 0.2);
  });

  it('скидка больше 100% не делает цену ни нулевой, ни отрицательной', () => {
    const maps = [artifact('m1', 'galaxyUnlockCost', 200), artifact('m2', 'galaxyUnlockCost', 180)];
    for (const worn of [['m1'], ['m1', 'm2']]) {
      expect(calculateArtifactBonuses(maps, worn).galaxyUnlockCost).toBe(0.25);
    }
    own(...maps);
    S().equipArtifact('m1');
    money(price.credits, price.influence);
    S().unlockGalaxy(G2);
    expect(S().currency.credits.toNumber()).toBe(price.credits - galaxyUnlockCost(G2, 0.25).credits);
    expect(S().currency.credits.toNumber()).toBeLessThan(price.credits);
  });

  it('предел скидки задаётся в редакторе', () => {
    setTuningOverrides({ 'galaxies.artifact_discount_max': 0.5 });
    expect(calculateArtifactBonuses([artifact('m1', 'galaxyUnlockCost', 200)], ['m1']).galaxyUnlockCost).toBe(0.5);
  });

  it('действует и на процедурные галактики', () => {
    own(artifact('map', 'galaxyUnlockCost', 20));
    S().equipArtifact('map');
    const cost = getDiscoveryCost(8 + S().proceduralGalaxies.galaxies.length);
    useGameStore.setState((s) => ({
      ascension: { ...s.ascension, unlocks: { ...s.ascension.unlocks, proceduralGalaxies: true } },
    }));
    money(cost * 0.8, 0);
    S().generateProceduralGalaxy();
    expect(S().proceduralGalaxies.galaxies).toHaveLength(1);
    expect(S().currency.credits.toNumber()).toBe(0);
  });
});

describe('древний артефакт из вылета (bigplan 73)', () => {
  const returnWith = (galaxies: GalaxyId[]) => {
    useGameStore.setState((s) => ({
      galaxies: { ...s.galaxies, unlockedGalaxies: galaxies },
      expedition: { active: true, kind: 'recon', endsAt: 1, reward: { ore: '1' }, lastReport: null, anomaly: true },
    }));
    S().tick(0.05);
  };

  it('назван отдельно от добычи, а уведомление ведёт в «Артефакты»', () => {
    returnWith(['galaxy_1_nebula_beginning', 'galaxy_7_ancient_ruins']);
    const found = S().artifacts.discovered.at(-1)!;
    expect(S().expedition.foundArtifactId).toBe(found.id);
    expect(S().expedition.lastReport).not.toContain(found.name);
    expect(S().galaxies.notifications.find((n) => n.section === 'artifacts')?.message).toContain(found.name);
  });

  it('аномалия без «Древних Руин» артефакта не обещает', () => {
    returnWith(['galaxy_1_nebula_beginning']);
    expect(S().expedition.foundArtifactId).toBeNull();
    expect(S().galaxies.notifications.some((n) => n.section === 'artifacts')).toBe(false);
  });
});
