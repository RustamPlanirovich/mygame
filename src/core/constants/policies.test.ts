/**
 * Содержание политик (bigplan 72).
 *
 * Что было: 2 % цены в секунду. Самая дешёвая политика просила восемь-десять уровней Политического Центра, и
 * стартовые пятьсот влияния четвёртой главы заканчивались за три минуты. Политики включали и бросали.
 */

import { describe, expect, it } from 'vitest';
import { POLICIES, canActivatePolicy, policyObstacles } from './policies';
import { technologyLabel } from '../i18n/label';
import { INFLUENCE_PER_SECOND } from '../production/currencyRates';

const PER_LEVEL = INFLUENCE_PER_SECOND.political_center_mk1;
/** Сколько уровней центров покрывают содержание. */
const levels = (upkeep: number) => Math.ceil(upkeep / PER_LEVEL - 1e-9);
const all = Object.values(POLICIES).sort((a, b) => a.influenceCost - b.influenceCost);
const ofCost = (from: number, to: number) => all.filter((p) => p.influenceCost >= from && p.influenceCost <= to);

describe('кто держит политику', () => {
  it('один центр первого уровня — любую за 80–100, два — любую до 150 или две дешёвые сразу', () => {
    expect(ofCost(0, 100).length).toBeGreaterThanOrEqual(3); // иначе проверять нечего
    for (const p of ofCost(0, 100)) expect(levels(p.influenceUpkeep), p.name).toBe(1);
    for (const p of ofCost(101, 150)) expect(levels(p.influenceUpkeep), p.name).toBe(2);
    const cheap = ofCost(0, 100);
    for (const a of cheap) for (const b of cheap) expect(levels(a.influenceUpkeep + b.influenceUpkeep)).toBeLessThanOrEqual(2);
  });

  it('средние просят прокачанных центров, дорогие — десятков уровней', () => {
    for (const p of ofCost(180, 400)) {
      expect(levels(p.influenceUpkeep), p.name).toBeGreaterThanOrEqual(3);
      expect(levels(p.influenceUpkeep), p.name).toBeLessThanOrEqual(8);
    }
    for (const p of ofCost(500, 999)) expect(levels(p.influenceUpkeep), p.name).toBeGreaterThanOrEqual(10);
    for (const p of ofCost(1000, 1e9)) expect(levels(p.influenceUpkeep), p.name).toBeGreaterThanOrEqual(30);
  });

  it('и без центров политика живёт минуты, а не секунды: запаса в её цену хватает на две и дольше', () => {
    for (const p of all) expect(p.influenceCost / p.influenceUpkeep, p.name).toBeGreaterThan(120);
  });
});

describe('порядок', () => {
  it('дороже включить — дороже держать, и доля содержания в цене не падает', () => {
    for (let i = 1; i < all.length; i++) {
      const [cheap, dear] = [all[i - 1], all[i]];
      const note = `${cheap.name} → ${dear.name}`;
      if (cheap.influenceCost === dear.influenceCost) expect(dear.influenceUpkeep, note).toBe(cheap.influenceUpkeep);
      else expect(dear.influenceUpkeep, note).toBeGreaterThan(cheap.influenceUpkeep);
    }
    const share = (p: (typeof all)[number]) => p.influenceUpkeep / p.influenceCost;
    expect(share(all[all.length - 1])).toBeGreaterThan(share(all[0]) * 2);
  });
});

describe('отказ политики называет все причины сразу (bigplan 73)', () => {
  const locked = all.find((p) => p.influenceCost >= 1000 && (p.prerequisites?.length ?? 0) > 0)!;
  const learned = Object.fromEntries((locked.prerequisites ?? []).map((id) => [id, true]));

  it('технология — первой, влияние — последним: копить его раньше времени незачем', () => {
    const reasons = policyObstacles(locked.id, 500, {}, [], 3);
    expect(reasons).toHaveLength(2);
    expect(reasons[0]).toMatch(/^Нужн/);
    expect(reasons[0]).toContain(technologyLabel(locked.prerequisites![0]));
    expect(reasons[1]).toMatch(/^Не хватает влияния: 500 из /);
    const { can, reason } = canActivatePolicy(locked.id, 500, {}, [], 3);
    expect(can).toBe(false);
    expect(reason).toBe(reasons.join('. '));
  });

  it('накопленное влияние технологию не заменяет, а выполненное из списка уходит', () => {
    expect(policyObstacles(locked.id, 1e9, {}, [], 3)).toHaveLength(1);
    expect(policyObstacles(locked.id, 500, learned, [], 3)).toEqual([expect.stringMatching(/^Не хватает влияния/)]);
    expect(canActivatePolicy(locked.id, 1e9, learned, [], 3)).toEqual({ can: true });
  });

  it('занятые места и уже включённая политика', () => {
    const others = all.filter((p) => p.id !== locked.id).slice(0, 3).map((p) => p.id);
    expect(policyObstacles(locked.id, 1e9, learned, others, 3)).toEqual([expect.stringContaining('3 из 3')]);
    // Уже работает — остальное не имеет значения.
    expect(policyObstacles(locked.id, 0, {}, [locked.id], 1)).toEqual(['Политика уже активна']);
  });
});
