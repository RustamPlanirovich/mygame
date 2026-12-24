/** Достижение говорит, что подарило (bigplan 73): раньше тысячи очков приходили без единого слова. */
import { beforeEach, describe, expect, it } from 'vitest';
import { ACHIEVEMENTS } from '../core/constants/achievements';
import { rewardLabel } from '../core/i18n/rewardLabel';
import { useGameStore } from './gameStore';

const S = () => useGameStore.getState();
beforeEach(() => S().resetGame());

describe('уведомление о достижении', () => {
  it('называет награду, и она ровно та, что начислена', () => {
    const gift = Object.values(ACHIEVEMENTS).find((a) => a.reward?.researchPoints && a.reward.credits)!;
    const before = S().currency;
    S().unlockAchievements([gift.id]);
    const { currency, galaxies } = S();
    const came = {
      credits: currency.credits.sub(before.credits),
      researchPoints: currency.researchPoints.sub(before.researchPoints),
      influence: currency.influence.sub(before.influence),
    };
    expect(galaxies.notifications[0].title).toContain(gift.name);
    expect(galaxies.notifications[0].message).toBe(`Достижение открыто. Награда: ${rewardLabel(came)}`);
    expect(rewardLabel(came)).toMatch(/₡ · .*ОИ/);
  });
});
