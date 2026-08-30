/**
 * Достижимость концовок (Scens/14, разрыв №1).
 *
 * Главный тест здесь — самый скучный: «при выполненных условиях met === true».
 * Раньше он бы падал для всех четырёх концовок, потому что специальное условие
 * безусловно добавлялось в список недостающих, и met был false при любом состоянии.
 */
import { describe, it, expect } from 'vitest';
import { checkEndingRequirements, type EndingCheckState } from './megastructures';
import { ANCIENT_ARTIFACTS, ANCIENT_ARTIFACT_COUNT, countAncientArtifacts } from './ancientArtifacts';
import { TECHNOLOGIES } from './technologies';
import type { TechnologyId } from '../gameTypes';

function emptyState(): EndingCheckState {
  return {
    galaxies: [],
    platforms: [],
    ships: [],
    megastructures: { built: {} },
    contracts: 0,
    technologies: {},
    activePolicies: [],
    artifacts: [],
  };
}

/** Все технологии, ведущие к указанной, включая её саму. */
function researchedUpTo(rootId: TechnologyId): Partial<Record<TechnologyId, boolean>> {
  const out: Partial<Record<TechnologyId, boolean>> = {};
  const stack: TechnologyId[] = [rootId];
  while (stack.length > 0) {
    const id = stack.pop() as TechnologyId;
    if (out[id]) continue;
    out[id] = true;
    for (const prerequisite of TECHNOLOGIES[id]?.prerequisites ?? []) stack.push(prerequisite);
  }
  return out;
}

describe('Император Галактики', () => {
  it('не достигается без платформ и флота', () => {
    const result = checkEndingRequirements('galactic_emperor', emptyState());
    expect(result.met).toBe(false);
    expect(result.missingRequirements.join(' ')).toContain('0/50');
  });

  it('достигается при 7 галактиках, 50 платформах и 200 кораблях', () => {
    const result = checkEndingRequirements('galactic_emperor', {
      ...emptyState(),
      galaxies: Array.from({ length: 7 }, () => ({ explored: true })),
      platforms: Array.from({ length: 50 }, (_, i) => ({ id: `p${i}` })),
      ships: Array.from({ length: 200 }, (_, i) => ({ id: `s${i}` })),
    });
    expect(result.missingRequirements).toEqual([]);
    expect(result.met).toBe(true);
  });

  it('одного корабля не хватает — и это видно в тексте', () => {
    const result = checkEndingRequirements('galactic_emperor', {
      ...emptyState(),
      galaxies: Array.from({ length: 7 }, () => ({ explored: true })),
      platforms: Array.from({ length: 50 }, (_, i) => ({ id: `p${i}` })),
      ships: Array.from({ length: 199 }, (_, i) => ({ id: `s${i}` })),
    });
    expect(result.met).toBe(false);
    expect(result.missingRequirements.join(' ')).toContain('199/200');
  });
});

describe('Цифровой Бог', () => {
  const allMegastructures = {
    built: {
      dyson_sphere: { active: true },
      ring_world: { active: true },
      dimensional_gate: { active: true },
      quantum_supercomputer: { active: true },
    },
  };

  it('мегаструктур мало — нужна ещё вся ветка технологий', () => {
    const result = checkEndingRequirements('digital_god', {
      ...emptyState(),
      megastructures: allMegastructures,
    });
    expect(result.met).toBe(false);
  });

  it('достигается с мегаструктурами и всей веткой до «Галактическое правление»', () => {
    const result = checkEndingRequirements('digital_god', {
      ...emptyState(),
      megastructures: allMegastructures,
      technologies: researchedUpTo('galactic_rule'),
    });
    expect(result.missingRequirements).toEqual([]);
    expect(result.met).toBe(true);
  });

  it('без последней технологии ветки — не достигается', () => {
    const technologies = researchedUpTo('galactic_rule');
    delete technologies.galactic_rule;
    const result = checkEndingRequirements('digital_god', {
      ...emptyState(),
      megastructures: allMegastructures,
      technologies,
    });
    expect(result.met).toBe(false);
  });
});

describe('Освободитель', () => {
  const helped = { contracts: 500 };

  it('достигается при 500 контрактах без военных политик', () => {
    const result = checkEndingRequirements('liberator', { ...emptyState(), ...helped });
    expect(result.missingRequirements).toEqual([]);
    expect(result.met).toBe(true);
  });

  it('военная политика ломает условие', () => {
    const result = checkEndingRequirements('liberator', {
      ...emptyState(),
      ...helped,
      activePolicies: ['aggressive_expansion'],
    });
    expect(result.met).toBe(false);
  });

  it('«Мирное сосуществование» военной не считается, хотя лежит в категории military', () => {
    const result = checkEndingRequirements('liberator', {
      ...emptyState(),
      ...helped,
      activePolicies: ['peaceful_coexistence'],
    });
    expect(result.met).toBe(true);
  });
});

describe('Цикл Возрождения', () => {
  const allAncient = ANCIENT_ARTIFACTS.map((a) => ({ id: a.id }));

  it('семь артефактов без технологии не хватает', () => {
    const result = checkEndingRequirements('rebirth_cycle', {
      ...emptyState(),
      artifacts: allAncient,
    });
    expect(result.met).toBe(false);
  });

  it('технология без артефактов не хватает, и счётчик честный', () => {
    const result = checkEndingRequirements('rebirth_cycle', {
      ...emptyState(),
      technologies: { ai_restoration: true },
      artifacts: [{ id: 'random_relic_1' }],
    });
    expect(result.met).toBe(false);
    expect(result.missingRequirements.join(' ')).toContain(`0/${ANCIENT_ARTIFACT_COUNT}`);
  });

  it('семь артефактов и «Полное восстановление ИИ» — концовка достигнута', () => {
    const result = checkEndingRequirements('rebirth_cycle', {
      ...emptyState(),
      technologies: { ai_restoration: true },
      artifacts: allAncient,
    });
    expect(result.missingRequirements).toEqual([]);
    expect(result.met).toBe(true);
  });
});

describe('Древние Артефакты как данные', () => {
  it('их ровно семь и все id уникальны', () => {
    expect(ANCIENT_ARTIFACTS).toHaveLength(ANCIENT_ARTIFACT_COUNT);
    expect(new Set(ANCIENT_ARTIFACTS.map((a) => a.id)).size).toBe(ANCIENT_ARTIFACT_COUNT);
  });

  it('дубликат в списке найденных не засчитывается дважды', () => {
    const withDuplicate = [{ id: 'ancient_core_fragment' }, { id: 'ancient_core_fragment' }];
    expect(countAncientArtifacts(withDuplicate)).toBe(1);
  });

  it('случайные артефакты не считаются Древними', () => {
    expect(countAncientArtifacts([{ id: 'artifact_1735' }, { id: 'galaxy_relic' }])).toBe(0);
  });
});
