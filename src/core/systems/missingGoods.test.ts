/** «Купить 5 за 834 ₡»: предлагают только то, что купится и поможет (bigplan 77). */
import { describe, expect, it } from 'vitest';
import type { TechnologyId } from '../gameTypes';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { TECHNOLOGIES } from '../constants/technologies';
import { D } from '../math/format';
import { INITIAL_MARKET } from './baseMarket';
import { buyUnitPrice, marketQuote, tradeTermsOf } from './marketPrice';
import { missingOffer, type MissingState } from './missingGoods';

const state = ({ credits = 1e6, cap = 1000, market = true, tech = true } = {}): MissingState =>
  ({
    grid: { tiles: {}, deposits: {}, basePos: { x: 9, y: 9 } },
    buildings: BUILDINGS_WITH_PROXIMITY,
    research: { technologies: Object.fromEntries(Object.keys(TECHNOLOGIES).map((id) => [id as TechnologyId, tech])), levels: {} },
    prestige: { prestigeCount: market ? 1 : 0, blueprints: [] },
    scenario: { completedIds: [], unlockedAll: false, waveNear: false },
    culture: { currentLevel: 1 },
    npcTrader: { met: false },
    galaxies: { platforms: [], unlockedGalaxies: [] },
    market: INITIAL_MARKET,
    politics: { activePolicies: [] },
    currency: { credits: D(credits) },
    resources: { ore: { amount: D(0), max: D(cap) }, steel: { amount: D(0), max: D(cap) }, weapon: { amount: D(0), max: D(cap) }, energy: { amount: D(0), max: D(cap) } },
  }) as unknown as MissingState;

describe('покупка недостающего', () => {
  it('число — недостающее целыми, цена — та же, что у «Торговли»', () => {
    const s = state();
    const offer = missingOffer('steel', D(5), D(3.4), s)!;
    expect(offer.amount.toNumber()).toBe(2);
    const unit = buyUnitPrice(marketQuote(s.market.prices.steel, s.market.event?.multiplier), tradeTermsOf([], s.research.levels), 'steel');
    expect(offer.credits.toNumber()).toBeCloseTo(unit.toNumber() * 2, 6);
    expect(offer.affordable).toBe(true);
  });

  it('не хватает кредитов — предложение остаётся и говорит об этом', () => {
    expect(missingOffer('steel', D(5), D(0), state({ credits: 1 }))).toMatchObject({ affordable: false });
  });

  it('не предлагает: хватает, рынок закрыт, товар не открыт, не торгуется, не влезет на склад', () => {
    expect(missingOffer('steel', D(5), D(5), state())).toBeNull();
    // Технологии — улика прошедших глав (chapterEvidencePrestige): рынок закрыт только у того, кто их не изучал.
    expect(missingOffer('ore', D(5), D(0), state({ tech: false }))).not.toBeNull();
    expect(missingOffer('ore', D(5), D(0), state({ market: false, tech: false }))).toBeNull();
    expect(missingOffer('weapon', D(5), D(0), state({ tech: false }))).toBeNull();
    expect(missingOffer('credits', D(5), D(0), state())).toBeNull();
    expect(missingOffer('steel', D(500), D(0), state({ cap: 100 }))).toBeNull();
  });
});
