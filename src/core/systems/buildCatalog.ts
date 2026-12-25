/**
 * ПОРЯДОК В КАТАЛОГЕ «СТРОИТЕЛЬСТВА» (bigplan 73): что поднять первой строкой и что откроется раньше.
 *
 * Закрытые здания стояли по алфавиту: «Завод Антиматерии» — выше «Солнечной панели», до которой одна
 * технология. Близость — это сколько ещё платить: цена своей технологии и всех неизученных перед ней.
 */
import type { Building, DepositType, ResearchState, Technology } from '../gameTypes';
import type { CultureBuildingType } from '../gameTypes.culture';
import { blueprintForBuilding, blueprintForTechnology, type QuantumBlueprint } from '../constants/blueprints';
import { getCultureBuilding, isCultureBuilding } from '../constants/cultureBuildings';
import { TECHNOLOGIES, getTechnologyForBuilding, isBuildingUnlocked } from '../constants/technologies';
import { BUILDING_DEPOSIT_REQUIREMENT } from './deposits';

type Known = ResearchState['technologies'];

/** Добытчик жилы: его каталог ставит первой строкой, когда на карте выбрана клетка с ней. */
export const minerFor = (deposit: DepositType, buildings: readonly Building[]): Building | undefined =>
  buildings.find((b) => BUILDING_DEPOSIT_REQUIREMENT[b.id] === deposit);

/** Сколько очков исследований осталось до технологии — вместе с неизученными перед ней. */
export function researchLeft(tech: Technology, known: Known): number {
  const seen = new Set<string>();
  const walk = (one: Technology | undefined): number => {
    if (!one || known[one.id] || seen.has(one.id)) return 0;
    seen.add(one.id);
    return one.cost + one.prerequisites.reduce((sum, id) => sum + walk(TECHNOLOGIES[id]), 0);
  };
  return walk(tech);
}

/** Что закрывает здание: одно препятствие, то, с которого начинать. */
export type BuildingLock =
  | { kind: 'technology'; technology: Technology; left: number }
  | { kind: 'culture'; level: number }
  /** `then` — технология, которая понадобится и после покупки: одна преграда из двух обманывала (bigplan 77). */
  | { kind: 'blueprint'; blueprint: QuantumBlueprint; then?: { technology: Technology; left: number } };

export function buildingLock(
  buildingId: string,
  technologies: Known,
  cultureLevel: number,
  owns: (blueprint: QuantumBlueprint) => boolean,
): BuildingLock | null {
  const technology = isBuildingUnlocked(buildingId, technologies) ? null : getTechnologyForBuilding(buildingId);
  // Чертёж раньше технологии: закрытую им технологию не изучить, и ссылка на неё вела бы в тупик.
  const blueprint = [blueprintForBuilding(buildingId), technology ? blueprintForTechnology(technology.id) : undefined].find(
    (bp) => bp && !owns(bp),
  );
  const research = technology ? { technology, left: researchLeft(technology, technologies) } : null;
  if (blueprint) return { kind: 'blueprint', blueprint, ...(research && { then: research }) };
  if (research) return { kind: 'technology', ...research };
  const level = isCultureBuilding(buildingId)
    ? (getCultureBuilding(buildingId as CultureBuildingType)?.requiredCultureLevel ?? 1)
    : 0;
  return level > cultureLevel ? { kind: 'culture', level } : null;
}

const LOCK_ORDER: readonly BuildingLock['kind'][] = ['technology', 'culture', 'blueprint'];

/** Кто откроется раньше. Технологии, уровень культуры и чертежи одной мерой не сравнить — идут группами. */
export function compareLocks(a: BuildingLock, b: BuildingLock): number {
  if (a.kind === 'technology' && b.kind === 'technology') return a.left - b.left;
  if (a.kind === 'culture' && b.kind === 'culture') return a.level - b.level;
  if (a.kind === 'blueprint' && b.kind === 'blueprint') return a.blueprint.cost - b.blueprint.cost;
  return LOCK_ORDER.indexOf(a.kind) - LOCK_ORDER.indexOf(b.kind);
}

/** Ищут корабль: в «Строительстве» его нет и не будет — корабли строит «Флот». */
export const isShipQuery = (query: string): boolean =>
  /верф|кораб|флот|истребител|корвет|крейсер|дредноут|флагман/i.test(query);
