/**
 * Торговля первой главы на настоящем сторе: сбыт торговцу за кредиты (Scens/17, §4.2), награды
 * поручений и автовыдача контрактов (Scens/18, §7).
 *
 * Сбыт торговцу:
 *
 * Проверяется, что продажа платит из базового буфера (а не только из отражения resources —
 * иначе сталь вернулась бы при перезагрузке), начисляет кредиты и съедает спрос окна; и что
 * до обучающей сделки торговец за кредиты не покупает.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QUEST_DEFS } from '../core/constants/quests';
import { useGameStore } from './gameStore';
import { D } from '../core/math/format';
import { TRADER_BUY_DEMAND, freshTraderDemand, traderBuyPrice } from '../core/constants/npcTrader';

const S = () => useGameStore.getState();
const steelInBuffer = () => D(S().grid.buffers.base?.steel ?? '0').toNumber();

function withSteel(amount: number) {
  useGameStore.setState((s) => ({
    grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, steel: String(amount) } } },
    resources: { ...s.resources, steel: { ...s.resources.steel, amount: D(amount) } },
  }));
}

beforeEach(() => {
  S().resetGame();
  withSteel(100);
});

describe('sellToTrader', () => {
  it('до обучающей сделки торговец за кредиты не покупает', () => {
    useGameStore.setState((s) => ({ npcTrader: { ...s.npcTrader, met: true, firstDealDone: false, demand: freshTraderDemand() } }));
    const credits = S().currency.credits.toNumber();
    S().sellToTrader('steel');
    expect(S().currency.credits.toNumber()).toBe(credits);
    expect(steelInBuffer()).toBe(100);
  });

  it('после неё — забирает сталь из буфера, платит кредиты и съедает спрос', () => {
    useGameStore.setState((s) => ({ npcTrader: { ...s.npcTrader, met: true, firstDealDone: true, demand: freshTraderDemand() } }));
    const credits = S().currency.credits.toNumber();

    S().sellToTrader('steel');

    expect(steelInBuffer()).toBe(0);
    expect(S().resources.steel.amount.toNumber()).toBe(0);
    expect(S().currency.credits.toNumber()).toBe(credits + Math.floor(100 * traderBuyPrice('steel')));
    expect(S().npcTrader.demand.steel).toBe(TRADER_BUY_DEMAND - 100);
  });

  it('выкупленный спрос больше не платит', () => {
    useGameStore.setState((s) => ({ npcTrader: { ...s.npcTrader, met: true, firstDealDone: true, demand: { steel: 0 } } }));
    const credits = S().currency.credits.toNumber();
    S().sellToTrader('steel');
    expect(S().currency.credits.toNumber()).toBe(credits);
    expect(steelInBuffer()).toBe(100);
  });
});

/**
 * Награда поручения — из определения, а не из сейва (Scens/18, §7). В старых сейвах поручения
 * первой главы записаны вместе со старой наградой, в которой было влияние; из определений его
 * убрали (Scens/16, §1.4), и забирать поручение должно по определению.
 */
describe('claimQuestReward', () => {
  it('платит награду из определения, а не записанную в сейве', () => {
    const def = QUEST_DEFS.quest_ten_buildings;
    useGameStore.setState((s) => ({
      quests: {
        ...s.quests,
        activeQuests: [
          // Как в сейве до правки: та же задача, но старая награда с влиянием.
          { ...def, isCompleted: true, isActive: true, reward: { credits: 1, influence: 25 } },
        ],
      },
    }));
    const before = S().currency;

    S().claimQuestReward(def.id);

    const after = S().currency;
    expect(after.influence.eq(before.influence.add(def.reward.influence ?? 0))).toBe(true);
    expect(after.credits.eq(before.credits.add(def.reward.credits ?? 0))).toBe(true);
  });
});

/**
 * Контракты не копятся до своей главы (Scens/18, §7): в первой главе панели контрактов нет, и
 * без этого правила игрока в начале второй встречали пять горящих контрактов, набранных втихую.
 */
describe('автовыдача контрактов', () => {
  const runSeconds = (sec: number) => {
    for (let i = 0; i < sec * 2; i++) {
      vi.advanceTimersByTime(500);
      S().tick(0.5);
    }
  };

  it('в первой главе контракты не появляются, во второй — появляются', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-27T12:00:00Z'));
    try {
      S().resetGame();
      runSeconds(200);
      expect(S().market.contracts ?? []).toHaveLength(0);

      useGameStore.setState((s) => ({ prestige: { ...s.prestige, prestigeCount: 1 } }));
      runSeconds(200);
      expect((S().market.contracts ?? []).length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
