/**
 * ЧТО ЕЩЁ НУЖНО, ЧТОБЫ ЧЕРТЁЖ ЗАРАБОТАЛ (bigplan 77).
 *
 * У здания за чертежом бывает и вторая преграда — своя технология. Магазин о ней молчал: первые шесть QP уходили
 * за «Логистический центр», а поставить его можно было только после исследований на 60 900 ОИ. Чертёж-технология
 * тоже сам ничего не строит: её ещё изучать. Обе суммы — вместе с неизученными перед ними.
 */
import type { ResearchState, Technology } from '../gameTypes';
import type { QuantumBlueprint } from '../constants/blueprints';
import { TECHNOLOGIES, getTechnologyForBuilding, isBuildingUnlocked } from '../constants/technologies';
import { researchLeft } from './buildCatalog';

export interface BlueprintNeed {
  technology: Technology;
  /** Очков исследований до неё, вместе с предыдущими. */
  left: number;
}

export function blueprintNeeds(bp: QuantumBlueprint, known: ResearchState['technologies']): BlueprintNeed[] {
  const technologies = new Set<Technology>();
  for (const id of bp.technologies ?? []) if (!known[id]) technologies.add(TECHNOLOGIES[id]);
  for (const id of bp.buildings ?? []) {
    const technology = isBuildingUnlocked(id, known) ? undefined : getTechnologyForBuilding(id);
    if (technology) technologies.add(technology);
  }
  return [...technologies]
    .map((technology) => ({ technology, left: researchLeft(technology, known) }))
    .sort((a, b) => a.left - b.left);
}
