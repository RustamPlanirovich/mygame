/**
 * Квантовые чертежи (Scens/18, §6).
 *
 * Проверяются свойства, нарушение которых игрок увидит как обман: чертёж на несуществующее
 * здание, запертая магистраль к концовке, технология, которая после запирания чертежом
 * не открывает ничего, и старый сейв, у которого отобрали то, что он уже построил.
 */
import { describe, expect, it } from 'vitest';
import {
  QUANTUM_BLUEPRINTS,
  availableBlueprints,
  blueprintPurchaseBlock,
  isBlueprintOwned,
  isBuildingBlueprintOwned,
  mainlineTechnologies,
} from './blueprints';
import { TECHNOLOGIES } from './technologies';
import { CHAPTERS } from './chapters';
import { useGameStore } from '../../features/gameStore';

const CATALOG = new Set(useGameStore.getState().buildings.map((b) => b.id));

describe('содержимое чертежей', () => {
  it('id уникальны, здания и технологии существуют', () => {
    expect(new Set(QUANTUM_BLUEPRINTS.map((bp) => bp.id)).size).toBe(QUANTUM_BLUEPRINTS.length);
    for (const bp of QUANTUM_BLUEPRINTS) {
      expect((bp.buildings?.length ?? 0) + (bp.technologies?.length ?? 0), bp.id).toBeGreaterThan(0);
      for (const id of bp.buildings ?? []) expect(CATALOG.has(id), `${bp.id}: ${id}`).toBe(true);
      for (const id of bp.technologies ?? []) expect(TECHNOLOGIES[id], `${bp.id}: ${id}`).toBeDefined();
      expect(bp.cost, bp.id).toBeGreaterThan(0);
    }
  });

  it('одно здание или технология не запираются двумя чертежами', () => {
    const buildings = QUANTUM_BLUEPRINTS.flatMap((bp) => bp.buildings ?? []);
    const techs = QUANTUM_BLUEPRINTS.flatMap((bp) => bp.technologies ?? []);
    expect(new Set(buildings).size).toBe(buildings.length);
    expect(new Set(techs).size).toBe(techs.length);
  });

  it('глава чертежа существует, и первая глава что-то предлагает', () => {
    const last = CHAPTERS[CHAPTERS.length - 1].prestigeRequired;
    for (const bp of QUANTUM_BLUEPRINTS) expect(bp.prestigeRequired, bp.id).toBeLessThanOrEqual(last);
    expect(availableBlueprints(0).length).toBeGreaterThan(0);
    expect(availableBlueprints(0).length).toBeLessThan(QUANTUM_BLUEPRINTS.length);
  });

  it('магистраль до «Галактического правления» не заперта ни одним чертежом', () => {
    const mainline = mainlineTechnologies();
    for (const bp of QUANTUM_BLUEPRINTS) {
      for (const tech of bp.technologies ?? []) expect(mainline.has(tech), `${bp.id}: ${tech}`).toBe(false);
    }
  });

  it('технология, у которой чертёж забрал здания, всё ещё открывает хотя бы одно', () => {
    const locked = new Set(QUANTUM_BLUEPRINTS.flatMap((bp) => bp.buildings ?? []));
    for (const tech of Object.values(TECHNOLOGIES)) {
      const unlocks = tech.unlocks.buildings ?? [];
      if (unlocks.length === 0) continue;
      const free = unlocks.filter((id) => !locked.has(id));
      expect(free.length, `${tech.id} открывает только запертое`).toBeGreaterThan(0);
    }
  });
});

describe('владение чертежом', () => {
  const bp = QUANTUM_BLUEPRINTS.find((b) => b.buildings?.length)!;
  const fresh = { prestige: { prestigeCount: 0, availableQuantumPoints: 0, blueprints: [] } } as unknown as Parameters<typeof isBlueprintOwned>[1];

  it('без покупки и без улик чертежа нет, здание без чертежа доступно всегда', () => {
    expect(isBlueprintOwned(bp, fresh)).toBe(false);
    expect(isBuildingBlueprintOwned('generator_mk1', fresh)).toBe(true);
  });

  it('старый сейв с уже построенным зданием считается владельцем чертежа', () => {
    const state = { ...fresh, grid: { tiles: { '1,1': bp.buildings![0] } } } as unknown as typeof fresh;
    expect(isBlueprintOwned(bp, state)).toBe(true);
  });

  it('покупка отражается в блокировке: нет очков → причина, есть → null', () => {
    expect(blueprintPurchaseBlock(bp, fresh, 0)).toMatch(/QP/);
    const rich = { prestige: { prestigeCount: 1, availableQuantumPoints: 1000, blueprints: [] } } as unknown as typeof fresh;
    expect(blueprintPurchaseBlock(bp, rich, 1)).toBeNull();
    const future = QUANTUM_BLUEPRINTS.find((b) => b.prestigeRequired >= 4)!;
    expect(blueprintPurchaseBlock(future, rich, 1)).toMatch(/глав/);
  });
});

describe('чертежи в сторе', () => {
  it('технология за чертежом не исследуется при любых очках, покупка чертежа снимает замок и списывает QP', () => {
    const S = () => useGameStore.getState();
    S().resetGame();
    useGameStore.setState((s) => ({
      currency: { ...s.currency, researchPoints: s.currency.researchPoints.add(1_000_000) },
      research: { ...s.research, technologies: { ...s.research.technologies, advanced_weapons: true } },
      prestige: { ...s.prestige, prestigeCount: 1, availableQuantumPoints: 100, blueprints: [] },
    }));
    S().researchTechnology('artillery');
    expect(S().research.technologies.artillery).toBe(false);

    S().buyBlueprint('bp_artillery');
    expect(S().prestige.blueprints).toContain('bp_artillery');
    expect(S().prestige.availableQuantumPoints).toBe(100 - 15);

    S().researchTechnology('artillery');
    expect(S().research.technologies.artillery).toBe(true);
  });

  it('без очков покупка не проходит и ничего не меняет; повторная покупка не списывает дважды', () => {
    const S = () => useGameStore.getState();
    S().resetGame();
    useGameStore.setState((s) => ({ prestige: { ...s.prestige, prestigeCount: 1, availableQuantumPoints: 3, blueprints: [] } }));
    S().buyBlueprint('bp_artillery');
    expect(S().prestige.blueprints).toEqual([]);
    expect(S().prestige.availableQuantumPoints).toBe(3);

    useGameStore.setState((s) => ({ prestige: { ...s.prestige, availableQuantumPoints: 40 } }));
    S().buyBlueprint('bp_artillery');
    S().buyBlueprint('bp_artillery');
    expect(S().prestige.availableQuantumPoints).toBe(25);
  });

  it('чертёж из будущей главы не покупается даже при очках', () => {
    const S = () => useGameStore.getState();
    S().resetGame();
    useGameStore.setState((s) => ({ prestige: { ...s.prestige, prestigeCount: 0, availableQuantumPoints: 10_000, blueprints: [] } }));
    S().buyBlueprint('bp_transcendence');
    expect(S().prestige.blueprints).toEqual([]);
  });
});
