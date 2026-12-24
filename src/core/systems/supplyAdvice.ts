/**
 * ГДЕ ВЗЯТЬ РЕСУРС, КОТОРЫЙ БАЗА НЕ ДЕЛАЕТ, НО ТРАТИТ (bigplan 71).
 *
 * Подпись «держит» в шапке и «Цепочки» отвечали одной фразой на всё: «постройте здание или купите
 * на рынке». На планете без титана шахту ставить некуда, спот титаном не торгует, а сплав закрыт
 * чертежом, — и игрок искал то, чего нет. Совет называет только то, что можно сделать сейчас; если
 * нельзя ничего — говорит, что именно мешает.
 */

import type { BuildPanelCategory, Building, DepositType, GameState, ResourceType } from '../gameTypes';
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

/** Куда идти за названным в совете: кнопка обязана вести туда же, куда зовёт текст (bigplan 73). */
export type SupplyPlace =
  | { kind: 'build'; category: BuildPanelCategory }
  | { kind: 'research' | 'prestige' | 'spot' | 'exchange' | 'trader' | 'platforms' };

export interface SupplyAdvice {
  text: string;
  /** Место первого из названных предложений; null — идти некуда. */
  place: SupplyPlace | null;
}

/** Чего не хватает зданию, чтобы его поставить. Меньше ранг — ближе к делу. */
interface Way extends SupplyAdvice {
  rank: number;
}

function wayTo(b: Building, state: SupplyState, prestige: number): Way | null {
  if (!isBuildingPanelVisible(b, prestige) || !isBuildCategoryOpen(buildingCategory(b), prestige, state.scenario)) {
    return null;
  }
  const tech = getTechnologyForBuilding(b.id);
  const missingTech = tech && !state.research.technologies[tech.id] ? tech : null;
  const blueprint = [blueprintForBuilding(b.id), missingTech ? blueprintForTechnology(missingTech.id) : undefined]
    .find((bp) => bp && !isBlueprintOwned(bp, state));
  if (blueprint) {
    return {
      rank: 3,
      text: `«${b.name}» закрыт квантовым чертежом «${blueprint.name}» — он в разделе «Престиж».`,
      place: isSectionOpen('prestige', prestige, state.scenario) ? { kind: 'prestige' } : null,
    };
  }
  if (missingTech) return { rank: 2, text: `Изучите «${missingTech.name}» — откроется «${b.name}».`, place: { kind: 'research' } };
  return null;
}

/** Откуда привезти то, что здесь не добыть и не сделать. */
function outsideSources(resource: ResourceType, state: SupplyState, prestige: number, absent: boolean): SupplyAdvice[] {
  const sources: SupplyAdvice[] = [];
  if (isSectionOpen('market', prestige, state.scenario)) {
    if ((SPOT_RESOURCES as readonly ResourceType[]).includes(resource)) {
      sources.push({ text: 'купите на рынке базы', place: { kind: 'spot' } });
    } else if (TRADEABLE_RESOURCES.includes(resource)) {
      sources.push({ text: 'поищите предложения на бирже', place: { kind: 'exchange' } });
    }
  }
  // Торговец возит только то, чего нет под ногами (generateDeals).
  if (absent && state.npcTrader?.met) sources.push({ text: 'дождитесь его в предложениях Торговца', place: { kind: 'trader' } });
  if (absent && isSectionOpen('platforms', prestige, state.scenario)) {
    sources.push({ text: 'поставьте добычу на платформе', place: { kind: 'platforms' } });
  }
  // Планету выбирают на экране перезапуска: кнопкой туда не зовут.
  if (absent && isFeatureUnlocked('maps', prestige)) sources.push({ text: 'смените планету при перезапуске', place: null });
  return sources;
}

/**
 * Нужное здание уже стоит, но не работает: «Постройте „Завод Полупроводников“» звучало, пока единственный
 * такой завод улучшался (bigplan 73).
 */
function idleMaker(makers: readonly Building[], grid: SupplyState['grid']): string | null {
  const names = new Map(makers.map((b) => [b.id, b.name]));
  let idle: string | null = null;
  for (const [key, id] of Object.entries(grid.tiles)) {
    const name = names.get(id);
    if (name === undefined) continue;
    const job = grid.tileJobs?.[key];
    if (job) idle = `«${name}» уже есть: идёт ${job.kind === 'build' ? 'постройка' : 'улучшение'}, выпуск пойдёт сразу после.`;
    else if (grid.tileDisabled?.[key]) idle ??= `«${name}» уже есть, но остановлен — включите его на карте.`;
    // Работает — значит, дело не в нём.
    else return null;
  }
  return idle;
}

/** Одно-два предложения: чем закрыть нехватку ресурса, который на базе никто не производит. */
export function supplyAdvice(resource: ResourceType, state: SupplyState): SupplyAdvice {
  const prestige = chapterPrestigeOf(state);
  const makers = state.buildings.filter((b) => b.production?.[resource]?.gt(0) && canPlaceOnGrid(b.id, 'base'));
  const idle = idleMaker(makers, state.grid);
  if (idle) return { text: idle, place: null };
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
  if (ready) return { text: `Постройте «${ready.name}».`, place: { kind: 'build', category: buildingCategory(ready) } };

  // Добытчик без жилы не поможет ни технологией, ни чертежом: сначала — есть ли куда его ставить.
  const placeable = makers.filter((b) => {
    const deposit = BUILDING_DEPOSIT_REQUIREMENT[b.id];
    return !deposit || freeDeposits.has(deposit);
  });
  const way = placeable
    .map((b) => wayTo(b, state, prestige))
    .filter((w): w is Way => w !== null)
    .sort((a, b) => a.rank - b.rank)[0];
  if (way) return { text: way.text, place: way.place };

  const deposit = makers.map((b) => BUILDING_DEPOSIT_REQUIREMENT[b.id]).find(Boolean) as DepositType | undefined;
  const absent = deposit !== undefined && absentOnGrid(state.grid.deposits ?? {}).includes(deposit);
  const why = absent
    ? `Жилы «${depositLabel(deposit)}» на этой планете нет.`
    : deposit
      ? `Свободных жил «${depositLabel(deposit)}» не осталось.`
      : 'Здание, которое его выпускает, пока не открыто.';
  const sources = outsideSources(resource, state, prestige, absent);
  if (sources.length === 0) {
    return { text: `${why} Пока его взять негде — остановите здания, которым он нужен.`, place: null };
  }
  const list = sources.map((source) => source.text).join(', или ');
  return {
    text: `${why} ${list[0].toUpperCase()}${list.slice(1)}.`,
    place: sources.find((source) => source.place)?.place ?? null,
  };
}

/** Только текст — для подписей, где кнопки нет. */
export const supplyHint = (resource: ResourceType, state: SupplyState): string => supplyAdvice(resource, state).text;
