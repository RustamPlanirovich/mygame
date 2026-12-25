/** Взносы на повторяемые исследования (bigplan 72): цена, доступ, уровень и излишек. */
import { afterEach, describe, expect, it } from 'vitest';
import { INITIAL_REPEATABLE_RESEARCH } from '../constants/initialState';
import { REPEATABLE_RESEARCHES } from '../constants/repeatableResearch';
import type { GameState, RepeatableResearchId, RepeatableResearchState } from '../gameTypes';
import { D } from '../math/format';
import { setTuningOverrides } from '../tuning/tuning';
import { getTotalRepeatableBonuses, isExoticResource } from '../../utils/repeatableResearchHelpers';
import {
  canFundRepeatable, emptiedBy, payRepeatable, planRepeatablePayment, repeatableBulk, repeatableEffectText, repeatableLines,
  repeatablePrice, type RepeatableFunds,
} from './repeatableFunding';

const IDS = Object.keys(REPEATABLE_RESEARCHES) as RepeatableResearchId[];
const plenty = () => D(1e30);
const empty: RepeatableResearchState = INITIAL_REPEATABLE_RESEARCH;

afterEach(() => setTuningOverrides({}));

describe('цена уровня', () => {
  it('первый — из каталога, каждый следующий в полтора раза дороже и целый', () => {
    for (const id of IDS) {
      for (const [key, base] of Object.entries(REPEATABLE_RESEARCHES[id].baseCost)) {
        const at = (level: number) => repeatablePrice(id, level)[key as keyof RepeatableFunds]!;
        expect(at(0).toNumber()).toBe(base);
        expect(at(7).toNumber()).toBe(Math.floor(base! * 1.5 ** 7));
        expect(at(125).gt(at(124))).toBe(true); // предел круга считается без потери точности
      }
    }
  });

  it('и цену, и рост правит владелец', () => {
    setTuningOverrides({ 'repeatable.matter_compression.cost.ore': 500, 'repeatable.matter_compression.cost_scaling': 2 });
    expect(repeatablePrice('matter_compression', 0).ore!.toNumber()).toBe(500);
    expect(repeatablePrice('matter_compression', 3).ore!.toNumber()).toBe(4_000);
  });
});

describe('кому можно вносить', () => {
  const state = (over: { open?: boolean; map?: string; level?: number; ascensions?: number } = {}) => ({
    ascension: { ascensionCount: over.ascensions ?? 1, unlocks: { infiniteResearch: over.open ?? true } },
    maps: { currentMapId: over.map ?? 'map_crash_site' },
    repeatableResearch: { ...empty, researches: { neural_networks: over.level ?? 0 } },
  }) as unknown as GameState;

  it('после вознесения, вне песочницы и до предела круга', () => {
    expect(canFundRepeatable('neural_networks', state())).toEqual({ ok: true });
    expect(canFundRepeatable('neural_networks', state({ open: false })).reason).toContain('вознесения');
    expect(canFundRepeatable('neural_networks', state({ map: 'map_creative' })).reason).toContain('Творческом режиме');
    expect(canFundRepeatable('neural_networks', state({ level: 125 })).reason).toContain('125');
    expect(canFundRepeatable('neural_networks', state({ level: 125, ascensions: 2 })).ok).toBe(true);
  });
});

describe('несколько уровней за раз (bigplan 77)', () => {
  const id = 'neural_networks';
  const at = (research: RepeatableResearchState, ascensionCount = 1) =>
    ({ ascension: { ascensionCount }, repeatableResearch: research }) as unknown as GameState;
  const priceOf = (levels: number[], key: keyof RepeatableFunds) =>
    levels.reduce((sum, level) => sum + repeatablePrice(id, level)[key]!.toNumber(), 0);
  const [key] = Object.keys(repeatablePrice(id, 0)) as [keyof RepeatableFunds];

  it('цена — сумма цен уровней за вычетом внесённого; на следующий уже не хватает', () => {
    const paid = { ...empty, funds: { [id]: { [key]: D(1) } } };
    const budget = priceOf([0, 1, 2], key) - 1;
    const stock = (k: keyof RepeatableFunds) => (k === key ? D(budget) : D(1e30));
    const { levels, cost, next } = repeatableBulk(at(paid), id, stock, Infinity);
    expect(levels).toBe(3);
    expect(cost[key]!.toNumber()).toBe(budget);
    expect(next.researches[id]).toBe(3);
    expect(next.funds[id]).toBeUndefined();
    expect(repeatableBulk(at(paid), id, (k) => (k === key ? D(budget - 1) : D(1e30)), Infinity).levels).toBe(2);
  });

  it('не больше, чем просили, и не выше предела круга', () => {
    expect(repeatableBulk(at(empty), id, plenty, 10).levels).toBe(10);
    expect(repeatableBulk(at({ ...empty, researches: { [id]: 124 } }), id, plenty, 10).levels).toBe(1);
    expect(repeatableBulk(at({ ...empty, researches: { [id]: 125 } }), id, plenty, 10)).toMatchObject({ levels: 0, cost: {} });
  });
});

describe('взнос', () => {
  it('часть цены копится, последняя часть поднимает уровень и очищает взносы', () => {
    const half = payRepeatable(empty, 'dark_matter_manipulation', { dark_matter: D(2_000), antimatter: D(5) })!;
    expect(half.raisedTo).toBeNull();
    expect(half.next.researches.dark_matter_manipulation).toBeUndefined();
    expect(repeatableLines(half.next, 'dark_matter_manipulation').map((l) => l.share)).toEqual([1, 0.25]);

    const done = payRepeatable(half.next, 'dark_matter_manipulation', { antimatter: D(15) })!;
    expect(done.raisedTo).toBe(1);
    expect(done.next.researches.dark_matter_manipulation).toBe(1);
    expect(done.next.funds).toEqual({});
    expect(done.next.totalLevelsThisAscension).toBe(1);
    expect(done.next.stats.dark_matter_manipulation).toEqual({
      totalLevels: 1, highestLevel: 1, totalSpent: { dark_matter: 2_000, antimatter: 20 },
    });
    // Следующий уровень — с нуля и по своей цене.
    expect(repeatableLines(done.next, 'dark_matter_manipulation').map((l) => l.left.toNumber())).toEqual([3_000, 30]);
  });

  it('больше недостающего не берётся, пустой взнос ничего не меняет', () => {
    const lines = repeatableLines({ ...empty, funds: { automation_efficiency: { credits: D(199_990) } } }, 'automation_efficiency');
    expect(planRepeatablePayment(lines, plenty, { credits: D(1e9) }).credits!.toNumber()).toBe(10);
    expect(planRepeatablePayment(lines, plenty, { credits: D(-5) })).toEqual({});
    expect(payRepeatable(empty, 'automation_efficiency', {})).toBeNull();
  });

  it('цену снизили после взноса: уровень поднимается пустым взносом, излишек идёт на следующий', () => {
    const paid = payRepeatable(empty, 'energy_optimization', { energy: D(80_000) })!.next;
    setTuningOverrides({ 'repeatable.energy_optimization.cost.energy': 50_000 });
    const done = payRepeatable(paid, 'energy_optimization', {})!;
    expect(done.raisedTo).toBe(1);
    expect(done.next.funds.energy_optimization!.energy!.toNumber()).toBe(30_000);
  });

  it('Quantum Points берутся целыми', () => {
    const lines = repeatableLines(empty, 'quantum_computing');
    expect(planRepeatablePayment(lines, () => D(35), { quantumPoints: D(3.5) }).quantumPoints!.toNumber()).toBe(3);
    expect(planRepeatablePayment(lines, () => D(5), { quantumPoints: D(0.5) })).toEqual({});
  });

  it('переспрашиваем, только когда запас почти кончается', () => {
    const stock = () => D(100);
    expect(emptiedBy({ ore: D(100), copper: D(50) }, stock)).toEqual(['ore']);
    expect(emptiedBy({ ore: D(50) }, stock)).toEqual([]);
  });
});

describe('что даёт уровень', () => {
  it('карточка и игра берут прибавку из одного места', () => {
    const levels = Object.fromEntries(IDS.map((id) => [id, 10]));
    const b = getTotalRepeatableBonuses(levels);
    expect(b).toEqual({
      productionMultiplier: 1.1, researchSpeedMultiplier: 1.2, energyEfficiency: 0.9,
      qpGainMultiplier: 1.3, automationSpeed: 1.2, exoticResourcesMultiplier: 1.15,
    });
    setTuningOverrides({ 'repeatable.neural_networks.value_per_level': 0.05 });
    expect(getTotalRepeatableBonuses(levels).researchSpeedMultiplier).toBe(1.5);
    expect(repeatableEffectText(REPEATABLE_RESEARCHES.neural_networks, 10)).toBe('Очки исследований +50 %');
  });

  it('расход энергии уменьшается, и знак это говорит', () => {
    expect(repeatableEffectText(REPEATABLE_RESEARCHES.energy_optimization, 3)).toBe('Расход энергии −3 %');
    expect(repeatableEffectText(REPEATABLE_RESEARCHES.dark_matter_manipulation, 1)).toContain('+1.5 %');
  });

  it('«Манипуляция Тёмной Материей» действует на тёмную материю', () => {
    for (const res of Object.keys(REPEATABLE_RESEARCHES.dark_matter_manipulation.baseCost)) {
      expect(isExoticResource(res), res).toBe(true);
    }
    expect(isExoticResource('ore')).toBe(false);
  });
});
