/**
 * Достижимость концовок (Scens/14, разрыв №1).
 *
 * Главный тест здесь — самый скучный: «при выполненных условиях met === true».
 * Раньше он бы падал для всех четырёх концовок, потому что специальное условие
 * безусловно добавлялось в список недостающих, и met был false при любом состоянии.
 */
import { describe, it, expect } from 'vitest';
import {
  GAME_ENDINGS,
  MEGASTRUCTURES,
  checkEndingRequirements,
  endingConditions,
  isConditionMet,
  megastructureSwitchNote,
  type EndingCheckState,
} from './megastructures';
import { formatNumber } from '../math/format';
import { ANCIENT_ARTIFACTS, ANCIENT_ARTIFACT_COUNT, countAncientArtifacts } from './ancientArtifacts';
import { TECHNOLOGIES } from './technologies';
import type { EndingId, TechnologyId } from '../gameTypes';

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

describe('прогресс концовки (bigplan 73)', () => {
  const progress = (id: Parameters<typeof checkEndingRequirements>[0], state: Partial<EndingCheckState>) =>
    checkEndingRequirements(id, { ...emptyState(), ...state }).progress;

  it('растёт с каждым шагом, а не только с выполненным требованием целиком', () => {
    expect(progress('liberator', { contracts: 0 })).toBe(0);
    expect(progress('liberator', { contracts: 250 })).toBe(50);
    expect(progress('liberator', { contracts: 5 })).toBe(1);
    const one = progress('digital_god', { megastructures: { built: { dyson_sphere: { active: true } } } });
    const two = progress('digital_god', { megastructures: { built: { dyson_sphere: { active: true }, ring_world: { active: true } } } });
    expect(one).toBeGreaterThan(0);
    expect(two).toBeGreaterThan(one);
    // Семь галактик из семи — половина дела, двадцать пять платформ из пятидесяти — ещё восьмая.
    const galaxies = Array.from({ length: 7 }, () => ({ explored: true }));
    expect(progress('galactic_emperor', { galaxies })).toBe(50);
    expect(progress('galactic_emperor', { galaxies, platforms: Array(25).fill({}) })).toBe(62);
    expect(progress('rebirth_cycle', { technologies: { ai_restoration: true } })).toBe(50);
  });

  it('100 % — только у выполненной: без одного контракта и при военной политике — 99', () => {
    expect(progress('liberator', { contracts: 499 })).toBe(99);
    expect(progress('liberator', { contracts: 500, activePolicies: ['aggressive_expansion'] })).toBe(99);
    expect(progress('liberator', { contracts: 500 })).toBe(100);
  });

  it('построенная, но выключенная мегаструктура названа, а не «постройте»', () => {
    const { missingRequirements } = checkEndingRequirements('digital_god', {
      ...emptyState(),
      megastructures: { built: { dyson_sphere: { active: true }, ring_world: { active: false } } },
    });
    expect(missingRequirements[0]).toContain('(1/4), выключенные не в счёт: 1');
  });
});

describe('условия концовки по одному (bigplan 73)', () => {
  it('у каждой концовки они есть, со счётом, и проверка из них и складывается', () => {
    for (const id of Object.keys(GAME_ENDINGS) as EndingId[]) {
      const conditions = endingConditions(id, emptyState()).flat();
      expect(conditions.length, id).toBeGreaterThan(0);
      const { missingRequirements } = checkEndingRequirements(id, emptyState());
      expect(missingRequirements, id).toHaveLength(conditions.filter((c) => !isConditionMet(c)).length);
      for (const { need } of conditions) expect(need, id).toBeGreaterThan(0);
    }
  });

  it('у «Освободителя» политика — своя строка со ссылкой в «Политику», и видна, только когда мешает', () => {
    const policy = (activePolicies: string[]) =>
      endingConditions('liberator', { ...emptyState(), activePolicies }).flat().find((c) => c.blocker)!;
    expect(isConditionMet(policy([]))).toBe(true);
    const blocked = policy(['aggressive_expansion', 'military_economy']);
    expect(isConditionMet(blocked)).toBe(false);
    expect(blocked.note).toBe('включено: 2');
    expect(blocked.target).toEqual({ to: 'section', section: 'politics' });
  });
});

describe('переключатель «Работает» у мегаструктуры (bigplan 73)', () => {
  it('называет, что пропадёт, — по каталогу, у каждой', () => {
    for (const { id, effects } of Object.values(MEGASTRUCTURES)) {
      const on = megastructureSwitchNote(id, true);
      expect(on, id).toContain('Если выключить, пропадёт: ');
      expect(on, id).toContain('Постройка останется');
      if (effects.influenceBonus) expect(on, id).toContain(`влияние +${formatNumber(effects.influenceBonus)}/с`);
      expect(on, id).not.toContain('пропадёт: .');
      expect(on, id).toContain('«Цифровой Бог»');
      expect(megastructureSwitchNote(id, false), id).toContain('сейчас не действует');
    }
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
