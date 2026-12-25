/** Порядок магазина улучшений и вкладка, с которой открывается «Престиж» (bigplan 73). */
import { describe, expect, it } from 'vitest';
import type { PrestigeState, PrestigeUpgradeId } from '../gameTypes';
import {
  PRESTIGE_UPGRADES,
  canBuyPrestigeUpgrade,
  getTotalPrestigeBonuses,
  getUpgradeEffect,
  isInfinitePrestigeUpgrade,
  prestigeLevelsFor,
  prestigeUpgradeCost,
  shownPrestigeUpgrades,
} from '../constants/prestige';
import { INITIAL_PRESTIGE } from '../constants/initialState';
import { defaultPrestigeTab, keepShopLayout, prestigeEffectLines, prestigeShop, shopAdvice, shopHeadline, shopLayout } from './prestigeShop';

const prestige = (points: number, upgrades: PrestigeState['upgrades'] = {}): PrestigeState => ({
  ...INITIAL_PRESTIGE,
  availableQuantumPoints: points,
  upgrades,
});
const ids = (points: number, upgrades?: PrestigeState['upgrades']) => prestigeShop(prestige(points, upgrades), []).map((i) => i.id);
const find = (shop: ReturnType<typeof prestigeShop>, id: PrestigeUpgradeId) => shop.find((item) => item.id === id)!;

describe('магазин улучшений', () => {
  it('показывает каждое улучшение ровно один раз', () => {
    expect([...ids(12)].sort()).toEqual([...shownPrestigeUpgrades()].sort());
  });

  it('то, на что хватает, — первым и от дешёвого к дорогому; группа та же, что решает стор', () => {
    const state = prestige(8);
    const shop = prestigeShop(state, []);
    const affordable = shop.filter((i) => i.group === 'affordable');
    expect(affordable.map((i) => i.id)).toEqual(['quantum_starter', 'quantum_research', 'quantum_energy', 'quantum_production']);
    expect(shop.slice(0, affordable.length)).toEqual(affordable);
    for (const item of shop) {
      expect(item.group === 'affordable', item.id).toBe(canBuyPrestigeUpgrade(item.id, state, []).canBuy);
    }
  });

  it('не хватает — сколько именно; нужно другое улучшение — какое, даже если и очков мало', () => {
    const shop = prestigeShop(prestige(5), []);
    expect(find(shop, 'quantum_production')).toMatchObject({ group: 'saving', missing: 3 });
    expect(find(shop, 'quantum_credits')).toMatchObject({ group: 'locked', needs: ['Квантовый Стартер'] });
    expect(find(prestigeShop(prestige(5, { quantum_starter: 1 }), []), 'quantum_credits')).toMatchObject({ group: 'saving', needs: [] });
  });

  it('награда концовки: без неё — в хвосте, с ней — бесплатная и самая первая', () => {
    const reward = shownPrestigeUpgrades().find((id) => PRESTIGE_UPGRADES[id].category === 'ending')!;
    const ending = PRESTIGE_UPGRADES[reward].endingId!;
    expect(find(prestigeShop(prestige(1e6), []), reward).group).toBe('ending');
    const shop = prestigeShop(prestige(100), [ending]);
    expect(shop[0]).toMatchObject({ id: reward, group: 'affordable', cost: 0 });
  });

  it('купленное целиком — в самом конце', () => {
    const { maxLevel } = PRESTIGE_UPGRADES.quantum_starter;
    expect(ids(1e6, { quantum_starter: maxLevel }).at(-1)).toBe('quantum_starter');
  });

  it('заголовок не обещает купить всё сразу и называет, сколько не хватает', () => {
    const say = (points: number, upgrades?: PrestigeState['upgrades']) => shopHeadline(points, prestigeShop(prestige(points, upgrades), []));
    expect(say(8)).toBe('У вас 8 QP — хватает на любое из 4');
    expect(say(3)).toBe('У вас 3 QP — хватает на «Квантовый Стартер»');
    expect(say(1)).toBe('У вас 1 QP — до ближайшего улучшения не хватает 2');
  });
});

/** Купить один уровень так, как это делает стор. */
const buy = (state: PrestigeState, id: PrestigeUpgradeId): PrestigeState => {
  const level = state.upgrades[id] ?? 0;
  return {
    ...state,
    availableQuantumPoints: state.availableQuantumPoints - prestigeUpgradeCost(id, level),
    upgrades: { ...state.upgrades, [id]: level + 1 },
  };
};

describe('карточки стоят на месте, пока вкладка открыта (bigplan 77)', () => {
  it('шесть покупок в одну точку — шесть уровней одной карточки', () => {
    let state = prestige(5000);
    let layout = shopLayout(prestigeShop(state, []));
    const spot = layout.front.indexOf('quantum_production');
    for (let i = 0; i < 6; i++) {
      state = buy(state, layout.front[spot]);
      layout = keepShopLayout(layout, prestigeShop(state, []));
    }
    expect(state.upgrades).toEqual({ quantum_production: 6 });
  });

  it('то, что покупка открыла, встаёт в конец; купленное целиком не уходит', () => {
    const { maxLevel } = PRESTIGE_UPGRADES.quantum_starter;
    const before = prestige(1e6, { quantum_starter: maxLevel - 1 });
    const held = shopLayout(prestigeShop(before, []));
    const after = keepShopLayout(held, prestigeShop(buy(buy(before, 'quantum_starter'), 'quantum_production'), []));
    expect(after.front.slice(0, held.front.length)).toEqual(held.front);
    expect(after.front.length).toBeGreaterThan(held.front.length);
    expect(after.maxed).not.toContain('quantum_starter');
    const all = [...after.front, ...after.locked, ...after.ending, ...after.maxed];
    expect(all.sort()).toEqual([...shownPrestigeUpgrades()].sort());
  });

  it('ничего не открылось — раскладка та же самая', () => {
    const shop = prestigeShop(prestige(3), []);
    const held = shopLayout(shop);
    expect(keepShopLayout(held, shop)).toBe(held);
  });
});

describe('с чего начать (bigplan 77)', () => {
  it('советуют открывающее больше всего других, и только пока оно не куплено', () => {
    expect(shopAdvice(prestigeShop(prestige(100), []))).toBe('quantum_production');
    expect(shopAdvice(prestigeShop(prestige(100, { quantum_production: 1 }), []))).toBeNull();
  });

  it('первым встаёт, когда на него хватает; не хватает — первым то, что можно купить', () => {
    expect(shopLayout(prestigeShop(prestige(100), [])).front[0]).toBe('quantum_production');
    expect(shopLayout(prestigeShop(prestige(3), [])).front[0]).toBe('quantum_starter');
  });
});

describe('несколько уровней за раз (bigplan 77)', () => {
  const costOf = (id: PrestigeUpgradeId, from: number, levels: number) =>
    Array.from({ length: levels }, (_, i) => prestigeUpgradeCost(id, from + i)).reduce((a, b) => a + b, 0);

  it('цена — сумма цен уровней; лишнего не берёт', () => {
    const { levels, cost } = prestigeLevelsFor('quantum_production', prestige(1000), 10);
    expect(cost).toBe(costOf('quantum_production', 0, levels));
    expect(levels === 10 || cost + prestigeUpgradeCost('quantum_production', levels) > 1000).toBe(true);
    expect(cost).toBeLessThanOrEqual(1000);
  });

  it('выше предела не поднимает, а бесконечное берёт столько, на сколько хватает', () => {
    const { maxLevel } = PRESTIGE_UPGRADES.quantum_starter;
    expect(prestigeLevelsFor('quantum_starter', prestige(1e9, { quantum_starter: 1 }), Infinity).levels).toBe(maxLevel - 1);
    const endless = shownPrestigeUpgrades().find(isInfinitePrestigeUpgrade)!;
    const { levels, cost } = prestigeLevelsFor(endless, prestige(1e5), Infinity);
    expect(levels).toBeGreaterThan(1);
    expect(cost + prestigeUpgradeCost(endless, levels)).toBeGreaterThan(1e5);
  });

  it('не хватает и на один — ноль', () => {
    expect(prestigeLevelsFor('quantum_production', prestige(0), 10)).toEqual({ levels: 0, cost: 0 });
  });
});

describe('с какой вкладки открыть «Престиж»', () => {
  it('есть что купить — улучшения, нечего — перезапуск, готово вознесение — оно', () => {
    expect(defaultPrestigeTab(prestigeShop(prestige(3), []), false)).toBe('upgrades');
    expect(defaultPrestigeTab(prestigeShop(prestige(2), []), false)).toBe('prestige');
    expect(defaultPrestigeTab(prestigeShop(prestige(3), []), true)).toBe('ascension');
  });
});

describe('строки эффектов', () => {
  it('пустых «×1.00» и «−0 %» нет', () => {
    expect(prestigeEffectLines(getTotalPrestigeBonuses(prestige(0)))).toEqual([]);
    expect(prestigeEffectLines(getUpgradeEffect('quantum_energy', 2)).map((l) => l.text)).toEqual(['расход энергии: −10%']);
  });

  it('у каждого улучшения есть строка эффекта или особое описание', () => {
    // «Удваивает остальные» строкой не показать — об этом говорит само описание улучшения.
    const doubling: PrestigeUpgradeId[] = ['quantum_transcendence', 'time_loop_master'];
    for (const id of shownPrestigeUpgrades().filter((u) => !doubling.includes(u))) {
      const said = prestigeEffectLines(getUpgradeEffect(id, 1)).length > 0 || Boolean(PRESTIGE_UPGRADES[id].effects.special);
      expect(said, id).toBe(true);
    }
  });
});
