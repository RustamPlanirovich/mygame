/**
 * СТАРТОВЫЙ БОНУС, КУПЛЕННЫЙ УЖЕ ПОСЛЕ ПЕРЕЗАПУСКА (bigplan 71).
 *
 * «Квантовый Стартер», «Капитал» и соседи выдаются при сбросе, а Quantum Points появляются как раз после
 * него. Игрок покупал Стартер на пустой базе, не получал ничего и не знал почему: забег начинался
 * беднее, чем обещала карточка. Пока на поле нет ни одного здания, забег по сути не начат — бонус
 * выдаётся сразу; на начатом забеге он ждёт следующего, и карточка об этом говорит.
 */
import type { AscensionState, GameState, PrestigeState, PrestigeUpgradeId, RunStart } from '../gameTypes';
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

/** Подарок, с которым начнётся забег при таких улучшениях. */
export const runStartOf = (prestige: PrestigeState, ascension: AscensionState): RunStart => ({
  ...getRunStartCurrency(prestige, ascension),
  technologies: Boolean(prestige.upgrades.quantum_tech_unlock),
});

/**
 * Подарок ЭТОГО забега — его и вычитает `quantumPointsInputOf`. Считался он по нынешним улучшениям, и купленное
 * перед перезапуском отнимало заработанное: «Квантовое Влияние» за 12 QP съедало пять тысяч влияния, то есть
 * ещё 5 QP, хотя само должно было прийти только в следующем забеге (bigplan 77).
 */
export const runStartNow = (state: Pick<GameState, 'prestige' | 'ascension'>): RunStart =>
  state.prestige.runStart ?? runStartOf(state.prestige, state.ascension);

/**
 * Что изменит в забеге покупка: на пустом стартовый бонус приходит сразу (bigplan 71), на начатом меняются только
 * улучшения, а подарок запоминается прежним.
 *
 * Прибавка — разница между двумя стартами, старым и новым, а не сам бонус: ровно на столько же растёт
 * запомненный подарок, поэтому в Quantum Points он не превращается.
 */
export function boughtUpgrades(
  state: GameState,
  after: PrestigeState,
): Pick<GameState, 'prestige'> & Partial<Pick<GameState, 'currency' | 'research'>> {
  const given = runStartNow(state);
  if (!isRunEmpty(state)) return { prestige: { ...after, runStart: given } };
  const was = runStartOf(state.prestige, state.ascension);
  const now = runStartOf(after, state.ascension);
  // Планета поднимает стартовые кредиты до своего минимума: внутри него бонус ничего не добавляет.
  const mapStart = D(getMapDefinition(state.maps.currentMapId ?? '')?.startingCredits ?? 0);
  const { credits, researchPoints, influence } = state.currency;
  const technologies = { ...state.research.technologies };
  if (now.technologies) {
    for (const tech of Object.values(TECHNOLOGIES)) if (tech.era <= 3) technologies[tech.id] = true;
  }
  return {
    prestige: {
      ...after,
      runStart: {
        credits: given.credits.add(now.credits.sub(was.credits)),
        researchPoints: given.researchPoints.add(now.researchPoints.sub(was.researchPoints)),
        influence: given.influence.add(now.influence.sub(was.influence)),
        technologies: given.technologies || now.technologies,
      },
    },
    currency: {
      ...state.currency,
      credits: credits.add(now.credits.max(mapStart).sub(was.credits.max(mapStart))),
      researchPoints: researchPoints.add(now.researchPoints.sub(was.researchPoints)),
      influence: influence.add(now.influence.sub(was.influence)),
    },
    research: { ...state.research, technologies },
  };
}
