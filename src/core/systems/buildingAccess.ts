/**
 * ОТКРЫТО ЛИ ЗДАНИЕ ИГРОКУ — ОДИН ОТВЕТ НА ВСЕХ, КТО О НЁМ СПРАШИВАЕТ (bigplan 73).
 *
 * Аналитик советует, что строить, «Где взять» — чего не хватает, а рынок базы продаёт то, чьё производство
 * уже открыто. Вопрос у всех один — те же замки, что у строки «Строительства»: глава, вкладка каталога,
 * технология, чертёж, уровень культуры. Место на карте и цена сюда не входят: это уже не «открыто», а
 * «можно прямо сейчас», и решает его тот, кто спрашивает.
 */

import type { Building, GameState, ResearchState } from '../gameTypes';
import { blueprintForBuilding, blueprintForTechnology, isBlueprintOwned, isBuildingBlueprintOwned, type BlueprintEvidence } from '../constants/blueprints';
import { buildingCategory, isBuildingPanelVisible } from '../constants/buildCategories';
import { chapterPrestigeOf, isBuildCategoryOpen, type ScenarioGate } from '../constants/chapters';
import { isCultureBuilding, isCultureBuildingAvailable } from '../constants/cultureBuildings';
import { getTechnologyForBuilding, isBuildingUnlocked } from '../constants/technologies';
import type { CultureBuildingType } from '../gameTypes.culture';

export interface BuildingGate {
  prestigeCount: number;
  scenario: ScenarioGate;
  technologies: ResearchState['technologies'];
  cultureLevel: number;
  blueprints: BlueprintEvidence;
}

export type BuildingAccessState = Pick<GameState, 'research' | 'prestige' | 'scenario' | 'culture'> &
  BlueprintEvidence &
  Parameters<typeof chapterPrestigeOf>[0];

/** Замки игрока одним объектом: глава считается по уликам, и считать её на каждое здание незачем. */
export const buildingGateOf = (state: BuildingAccessState): BuildingGate => ({
  prestigeCount: chapterPrestigeOf(state),
  scenario: state.scenario,
  technologies: state.research.technologies,
  cultureLevel: state.culture.currentLevel,
  blueprints: state,
});

/** Показывают ли здание в «Строительстве» вообще, хотя бы закрытым. */
export const isInCatalog = (b: Building, gate: BuildingGate): boolean =>
  isBuildingPanelVisible(b, gate.prestigeCount) &&
  isBuildCategoryOpen(buildingCategory(b), gate.prestigeCount, gate.scenario);

/** Есть ли здание в «Строительстве» без единого замка. */
export function isBuildingOpen(b: Building, gate: BuildingGate): boolean {
  return (
    isInCatalog(b, gate) &&
    isBuildingUnlocked(b.id, gate.technologies) &&
    (!isCultureBuilding(b.id) || isCultureBuildingAvailable(b.id as CultureBuildingType, gate.cultureLevel)) &&
    isBuildingBlueprintOwned(b.id, gate.blueprints)
  );
}

/** Что отделяет игрока от здания. */
export interface BuildingKey {
  kind: 'technology' | 'blueprint';
  /** Меньше — ближе к делу: технологии по эрам, чертежи после них. */
  rank: number;
  /** Название технологии или чертежа. */
  name: string;
  /** Какую технологию открыть по ссылке; у чертежа её нет. */
  technologyId?: string;
}

const BLUEPRINT_RANK = 100;

/** Чем открывается здание; null — открыто, спрятано до следующей главы или ждёт чего-то другого. */
export function buildingKey(b: Building, gate: BuildingGate): BuildingKey | null {
  if (!isInCatalog(b, gate)) return null;
  const tech = getTechnologyForBuilding(b.id);
  const missingTech = tech && !gate.technologies[tech.id] ? tech : null;
  // Чертёж раньше технологии: закрытую им технологию изучить нельзя, и совет «изучите» вёл бы в тупик.
  const blueprint = [blueprintForBuilding(b.id), missingTech ? blueprintForTechnology(missingTech.id) : undefined].find(
    (bp) => bp && !isBlueprintOwned(bp, gate.blueprints),
  );
  if (blueprint) return { kind: 'blueprint', rank: BLUEPRINT_RANK, name: blueprint.name };
  if (missingTech) return { kind: 'technology', rank: missingTech.era, name: missingTech.name, technologyId: missingTech.id };
  return null;
}
