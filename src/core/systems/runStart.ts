/**
 * СТАРТОВЫЙ БОНУС, КУПЛЕННЫЙ УЖЕ ПОСЛЕ ПЕРЕЗАПУСКА (bigplan 71).
 *
 * «Квантовый Стартер», «Капитал» и соседи выдаются при сбросе, а Quantum Points появляются как раз после
 * него. Игрок покупал Стартер на пустой базе, не получал ничего и не знал почему: забег начинался
 * беднее, чем обещала карточка. Пока на поле нет ни одного здания, забег по сути не начат — бонус
 * выдаётся сразу; на начатом забеге он ждёт следующего, и карточка об этом говорит.
 */
import type { GameState, PrestigeState, PrestigeUpgradeId } from '../gameTypes';
import { getRunStartCurrency } from '../constants/initialState';
import { getMapDefinition, isSandboxMap } from '../constants/maps';
import { getUpgradeEffect } from '../constants/prestige';
import { TECHNOLOGIES } from '../constants/technologies';
import { D } from '../math/format';

/** Забег ещё не начат: ни здания на базе, ни платформы. */
export function isRunEmpty(state: Pick<GameState, 'grid' | 'galaxies'>): boolean {
  return Object.keys(state.grid.tiles).length === 0 && state.galaxies.platforms.length === 0;
}

/**
 * Песочница, начатая отдельной игрой (bigplan 77): улететь в неё из своей партии можно только престижем, значит, хотя бы
 * один уже есть. Из отдельной игры возвращаются не на планету, а к прежней партии — в «Сохранения».
 */
export const isSandboxGame = (state: { maps: Pick<GameState['maps'], 'currentMapId'>; prestige: Pick<PrestigeState, 'prestigeCount'> }): boolean =>
  isSandboxMap(state.maps.currentMapId) && state.prestige.prestigeCount === 0;

/** Действует ли улучшение только в начале забега. «Трансценденция» удваивает стартовые валюты. */
export function givesStartBonus(id: PrestigeUpgradeId): boolean {
  if (id === 'quantum_tech_unlock' || id === 'quantum_transcendence') return true;
  const effect = getUpgradeEffect(id, 1);
  return effect.startingCredits.gt(0) || effect.startingResearchPoints.gt(0) || effect.startingInfluence.gt(0);
}

/**
 * Что добавить в забег после покупки; null — забег уже начат.
 *
 * Прибавка — разница между двумя стартами, старым и новым, а не сам бонус: ровно столько же вычитает
 * `quantumPointsInputOf`, поэтому подаренное не превращается в Quantum Points.
 */
export function startBonusNow(state: GameState, after: PrestigeState): Pick<GameState, 'currency' | 'research'> | null {
  if (!isRunEmpty(state)) return null;
  const was = getRunStartCurrency(state.prestige, state.ascension);
  const now = getRunStartCurrency(after, state.ascension);
  // Планета поднимает стартовые кредиты до своего минимума: внутри него бонус ничего не добавляет.
  const mapStart = D(getMapDefinition(state.maps.currentMapId ?? '')?.startingCredits ?? 0);
  const { credits, researchPoints, influence } = state.currency;
  const technologies = { ...state.research.technologies };
  if (after.upgrades.quantum_tech_unlock) {
    for (const tech of Object.values(TECHNOLOGIES)) if (tech.era <= 3) technologies[tech.id] = true;
  }
  return {
    currency: {
      ...state.currency,
      credits: credits.add(now.credits.max(mapStart).sub(was.credits.max(mapStart))),
      researchPoints: researchPoints.add(now.researchPoints.sub(was.researchPoints)),
      influence: influence.add(now.influence.sub(was.influence)),
    },
    research: { ...state.research, technologies },
  };
}
