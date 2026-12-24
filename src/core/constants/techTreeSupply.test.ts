/**
 * Дерево технологий без тупиков (аудит 12.2026, п. 51 и 142).
 *
 * НПЗ — единственный источник пластика — стоил 30 стекла, а карьер песка открывался двумя
 * технологиями позже: здание лежало в каталоге, и построить его было не из чего. Глазами такое
 * не заметить (134 здания, 49 технологий), поэтому проверяется всё дерево: материалы постройки и
 * сырьё каждого здания должны производиться тем, что игрок к этому моменту может открыть.
 */
import { describe, expect, it } from 'vitest';
import { TECHNOLOGIES, canResearchTechnology, isBuildingUnlocked } from './technologies';
import { BUILDING_CHAPTER, maxEraForPrestige } from './chapters';
import { SCENARIO } from './scenario';
import { isCultureBuilding } from './cultureBuildings';
import { getTunedBuildingCatalog } from './buildings';
import { BLUEPRINT_BY_BUILDING, BLUEPRINT_BY_TECHNOLOGY } from './blueprints';
import { PLATFORM_TURRET_IDS } from '../systems/platformDefense';
import type { Building, Technology, TechnologyId } from '../gameTypes';

const CATALOG = getTunedBuildingCatalog();
const TECHS = Object.values(TECHNOLOGIES);

/** Всё, без чего здание не поставить и не запустить. */
const needsOf = (b: Building): string[] => [
  ...new Set([...Object.keys(b.baseCost), ...Object.keys(b.consumption ?? {})]),
];

/** Технология вместе со всем, что нужно для её открытия. */
function withPrerequisites(id: TechnologyId, acc = new Set<TechnologyId>()): Set<TechnologyId> {
  if (acc.has(id)) return acc;
  acc.add(id);
  for (const p of TECHNOLOGIES[id].prerequisites) withPrerequisites(p, acc);
  return acc;
}

/** Что производимо с нуля при этих технологиях: здание считается, когда всё нужное ему уже производимо. */
function producibleWith(techs: readonly Technology[], allowed: (b: Building) => boolean = () => true): Set<string> {
  const unlocked = Object.fromEntries(techs.map((t) => [t.id, true])) as Record<TechnologyId, boolean>;
  const catalog = CATALOG.filter((b) => isBuildingUnlocked(b.id, unlocked) && allowed(b));
  const have = new Set<string>(['energy']);
  for (let grew = true; grew; ) {
    grew = false;
    for (const b of catalog) {
      if (!needsOf(b).every((r) => have.has(r))) continue;
      for (const r of Object.keys(b.production ?? {})) {
        if (!have.has(r)) {
          have.add(r);
          grew = true;
        }
      }
    }
  }
  return have;
}

/** «технология → здание: чего не хватает» для всех зданий, которые открывают технологии. */
function deadEnds(techs: readonly Technology[], reachable: (tech: Technology) => Technology[]): string[] {
  return techs.flatMap((tech) => {
    const have = producibleWith(reachable(tech));
    return (tech.unlocks.buildings ?? []).flatMap((id) => {
      const building = CATALOG.find((b) => b.id === id);
      if (!building) return [`${tech.id} → ${id}: здания нет в каталоге`];
      const missing = needsOf(building).filter((r) => !have.has(r));
      return missing.length ? [`${tech.id} → ${id}: негде взять ${missing.join(', ')}`] : [];
    });
  });
}

describe('каждое здание можно построить и накормить, когда оно открылось', () => {
  it('всё нужное производится технологиями той же эры или раньше', () => {
    expect(deadEnds(TECHS, (tech) => TECHS.filter((t) => t.era <= tech.era))).toEqual([]);
  });

  it('ничто не ждёт технологий, которые открываются только ПОСЛЕ этой', () => {
    // Стартовая технология не в счёт: медная шахта ждёт стали, а сталь — первый же чертёж.
    const paid = TECHS.filter((t) => t.cost > 0);
    const reachable = (tech: Technology) =>
      TECHS.filter(
        (t) => t.era <= tech.era && (t.id === tech.id || !withPrerequisites(t.id).has(tech.id)),
      );
    expect(deadEnds(paid, reachable)).toEqual([]);
  });

  it('здания вне дерева собираются из того, что есть в их главе', () => {
    const stuck = CATALOG.filter(
      (b) => !isCultureBuilding(b.id) && !TECHS.some((t) => t.unlocks.buildings?.includes(b.id)),
    ).flatMap((b) => {
      const era = maxEraForPrestige(BUILDING_CHAPTER[b.id] ?? 0);
      const have = producibleWith(TECHS.filter((t) => t.era <= era));
      const missing = needsOf(b).filter((r) => !have.has(r));
      return missing.length ? [`${b.id}: негде взять ${missing.join(', ')}`] : [];
    });
    expect(stuck).toEqual([]);
  });

  it('песок, стекло и пластик — одна ступень: «Продвинутая переработка» самодостаточна с нефтью', () => {
    const have = producibleWith([
      ...[...withPrerequisites('advanced_processing')].map((id) => TECHNOLOGIES[id]),
      ...[...withPrerequisites('oil_drilling')].map((id) => TECHNOLOGIES[id]),
    ]);
    for (const r of ['sand', 'glass', 'plastic']) expect(have.has(r), r).toBe(true);
  });
});

/*
 * Платформу разрешают строить с технологией турели (platformBuildLock), а сама турель стоила пяти
 * радаров — отрасли за чертежом в 15 QP. Замок открывался, 50 000 ₡ и 1 000 влияния списывались, и
 * первая волна сбивала платформу, которую нечем было защитить (bigplan 71, А8).
 */
describe('первая турель платформы собирается без чертежей', () => {
  it('всё, что входит в её цену, производится к её технологии', () => {
    const turret = CATALOG.find((b) => b.id === PLATFORM_TURRET_IDS[0])!;
    const tech = TECHS.find((t) => t.unlocks.buildings?.includes(turret.id))!;
    const reachable = TECHS.filter(
      (t) =>
        t.era <= tech.era &&
        (t.id === tech.id || !withPrerequisites(t.id).has(tech.id)) &&
        ![...withPrerequisites(t.id)].some((id) => BLUEPRINT_BY_TECHNOLOGY[id]),
    );
    const have = producibleWith(reachable, (b) => !BLUEPRINT_BY_BUILDING[b.id]);
    expect(Object.keys(turret.baseCost).filter((r) => !have.has(r))).toEqual([]);
  });
});

describe('шаг «откройте технологию» не даёт потратить очки мимо', () => {
  it('на очки первых шагов покупается только та технология, которую просит шаг', () => {
    const until = SCENARIO.findIndex((s) => s.id === 'research');
    const budget = SCENARIO.slice(0, until).reduce((sum, s) => sum + (s.reward?.researchPoints ?? 0), 0);
    const start = Object.fromEntries(TECHS.map((t) => [t.id, t.cost === 0])) as Record<TechnologyId, boolean>;
    const affordable = TECHS.filter((t) => canResearchTechnology(t.id, start, budget)).map((t) => t.id);
    expect(affordable).toEqual(['basic_processing']);
  });
});
