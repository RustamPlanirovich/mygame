/**
 * ГДЕ ВЗЯТЬ РЕСУРС, КОТОРЫЙ БАЗА НЕ ДЕЛАЕТ, НО ТРАТИТ (bigplan 71).
 *
 * Подпись «держит» в шапке и «Цепочки» отвечали одной фразой на всё: «постройте здание или купите
 * на рынке». На планете без титана шахту ставить некуда, спот титаном не торгует, а сплав закрыт
 * чертежом, — и игрок искал то, чего нет. Совет называет только то, что можно сделать сейчас; если
 * нельзя ничего — говорит, что именно мешает.
 */

import type { Building, DepositType, GameState, ResourceType } from '../gameTypes';
import { blueprintForBuilding, blueprintForTechnology, isBlueprintOwned } from '../constants/blueprints';
import { buildingCategory, isBuildingPanelVisible } from '../constants/buildCategories';
import { chapterPrestigeOf, isBuildCategoryOpen, isFeatureUnlocked, isSectionOpen } from '../constants/chapters';
import { TRADEABLE_RESOURCES } from '../constants/market';
import { getTechnologyForBuilding } from '../constants/technologies';
import { depositLabel } from '../i18n/label';
import { canPlaceOnGrid } from './defensePlacement';
import { BUILDING_DEPOSIT_REQUIREMENT, absentOnGrid } from './deposits';
import { SPOT_RESOURCES } from './marketHistory';
import { freeDepositTypes, isOracleCandidate } from './oracleAdvice';

export type SupplyState = Pick<
  GameState,
  'grid' | 'buildings' | 'research' | 'prestige' | 'scenario' | 'culture' | 'npcTrader' | 'galaxies'
> & Parameters<typeof chapterPrestigeOf>[0];

/** Чего не хватает зданию, чтобы его поставить. Меньше ранг — ближе к делу. */
interface Way {
  rank: number;
  text: string;
}

function wayTo(b: Building, state: SupplyState, prestige: number): Way | null {
  if (!isBuildingPanelVisible(b, prestige) || !isBuildCategoryOpen(buildingCategory(b), prestige, state.scenario)) {
    return null;
  }
  const tech = getTechnologyForBuilding(b.id);
  const missingTech = tech && !state.research.technologies[tech.id] ? tech : null;
  const blueprint = [blueprintForBuilding(b.id), missingTech ? blueprintForTechnology(missingTech.id) : undefined]
    .find((bp) => bp && !isBlueprintOwned(bp, state));
  if (blueprint) return { rank: 3, text: `«${b.name}» закрыт квантовым чертежом «${blueprint.name}» — он в разделе «Престиж».` };
  if (missingTech) return { rank: 2, text: `Изучите «${missingTech.name}» — откроется «${b.name}».` };
  return null;
}

/** Откуда привезти то, что здесь не добыть и не сделать. */
function outsideSources(resource: ResourceType, state: SupplyState, prestige: number, absent: boolean): string[] {
  const sources: string[] = [];
  if (isSectionOpen('market', prestige, state.scenario)) {
    if ((SPOT_RESOURCES as readonly ResourceType[]).includes(resource)) sources.push('купите на рынке базы');
    else if (TRADEABLE_RESOURCES.includes(resource)) sources.push('поищите предложения на бирже');
  }
  // Торговец возит только то, чего нет под ногами (generateDeals).
  if (absent && state.npcTrader?.met) sources.push('дождитесь его в предложениях Торговца');
  if (absent && isSectionOpen('platforms', prestige, state.scenario)) sources.push('поставьте добычу на платформе');
  if (absent && isFeatureUnlocked('maps', prestige)) sources.push('смените планету при перезапуске');
  return sources;
}

/** Одно-два предложения: чем закрыть нехватку ресурса, который на базе никто не производит. */
export function supplyHint(resource: ResourceType, state: SupplyState): string {
  const prestige = chapterPrestigeOf(state);
  const makers = state.buildings.filter((b) => b.production?.[resource]?.gt(0) && canPlaceOnGrid(b.id, 'base'));
  const freeDeposits = freeDepositTypes(state.grid);
  const gate = {
    prestigeCount: prestige,
    scenario: state.scenario,
    technologies: state.research.technologies,
    cultureLevel: state.culture.currentLevel,
    blueprints: state,
    freeDeposits,
  };
  const ready = makers.find((b) => isOracleCandidate(b, gate));
  if (ready) return `Постройте «${ready.name}».`;

  // Добытчик без жилы не поможет ни технологией, ни чертежом: сначала — есть ли куда его ставить.
  const placeable = makers.filter((b) => {
    const deposit = BUILDING_DEPOSIT_REQUIREMENT[b.id];
    return !deposit || freeDeposits.has(deposit);
  });
  const way = placeable
    .map((b) => wayTo(b, state, prestige))
    .filter((w): w is Way => w !== null)
    .sort((a, b) => a.rank - b.rank)[0];
  if (way) return way.text;

  const deposit = makers.map((b) => BUILDING_DEPOSIT_REQUIREMENT[b.id]).find(Boolean) as DepositType | undefined;
  const absent = deposit !== undefined && absentOnGrid(state.grid.deposits ?? {}).includes(deposit);
  const why = absent
    ? `Жилы «${depositLabel(deposit)}» на этой планете нет.`
    : deposit
      ? `Свободных жил «${depositLabel(deposit)}» не осталось.`
      : 'Здание, которое его выпускает, пока не открыто.';
  const sources = outsideSources(resource, state, prestige, absent);
  if (sources.length === 0) return `${why} Пока его взять негде — остановите здания, которым он нужен.`;
  const list = sources.join(', или ');
  return `${why} ${list[0].toUpperCase()}${list.slice(1)}.`;
}
