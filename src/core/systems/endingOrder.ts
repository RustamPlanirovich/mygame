/**
 * ПОРЯДОК КОНЦОВОК И ЕСТЬ ЛИ ТАМ ДЕЛО (bigplan 77).
 *
 * Ради чего сюда пришли — первым: неполученная награда, потом то, что уже можно завершить. Порядок берут один
 * раз при открытии: получили награду — карточка уезжала вниз, и под палец вставала соседняя.
 */
import type { EndingId, GameState } from '../gameTypes';
import { GAME_ENDINGS, achievedEndingIds, checkEndingRequirements, endingCheckStateFrom } from '../constants/megastructures';
import { canBuyPrestigeUpgrade, endingRewardUpgrade } from '../constants/prestige';

const REWARD = 0;
const READY = 1;
const AHEAD = 2;
const DONE = 3;

function rankOf(id: EndingId, state: GameState, collected: readonly EndingId[]): number {
  const reward = endingRewardUpgrade(id);
  if (reward && canBuyPrestigeUpgrade(reward.id, state.prestige, collected).canBuy) return REWARD;
  if (state.endgame.endings[id]?.unlocked) return DONE;
  return checkEndingRequirements(id, endingCheckStateFrom(state)).met ? READY : AHEAD;
}

const ranked = (state: GameState): { id: EndingId; rank: number }[] => {
  const collected = achievedEndingIds(state);
  return (Object.keys(GAME_ENDINGS) as EndingId[])
    .map((id) => ({ id, rank: rankOf(id, state, collected) }))
    .sort((a, b) => a.rank - b.rank);
};

export const endingOrder = (state: GameState): EndingId[] => ranked(state).map(({ id }) => id);

/** Есть что забрать или завершить: только тогда «Мегаструктуры» открываются на «Концовках». */
export const endingWaits = (state: GameState): boolean => ranked(state)[0].rank <= READY;
