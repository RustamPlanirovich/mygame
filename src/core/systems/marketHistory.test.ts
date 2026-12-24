/**
 * История цен в сейве (аудит 12.2026, п. 86): хранится то, что показывает график, и не больше.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GameState, TradeResourceType } from '../gameTypes';
import { D } from '../math/format';
import { setTuningOverrides } from '../tuning/tuning';
import { useGameStore } from '../../features/gameStore';
import { TRADEABLE } from './baseMarket';
import { deserializeGame, serializeGame } from '../../features/gameSave';
import { MARKET_HISTORY_POINTS, SPOT_RESOURCES, compactHistory, recordPrices, type PricePoint } from './marketHistory';

const S = () => useGameStore.getState();
const pricesAt = (value: number) =>
  Object.fromEntries(TRADEABLE.map((r) => [r, D(value)])) as Record<TradeResourceType, ReturnType<typeof D>>;

/** Ряд прежнего сейва: 180 точек раз в 30 секунд, цена — хвостом double. */
const oldRow = (base: number): PricePoint[] =>
  Array.from({ length: 180 }, (_, i) => ({ t: 1_760_000_000_000 + i * 30_000, price: String(base + Math.sin(i) / 3) }));

beforeEach(() => {
  setTuningOverrides({});
  S().resetGame();
});
afterEach(() => setTuningOverrides({}));

describe('recordPrices', () => {
  it('новая точка — в конце, лишние уходят с начала', () => {
    let history = recordPrices(undefined, pricesAt(1), 1);
    for (let i = 2; i <= 200; i++) history = recordPrices(history, pricesAt(i), i);
    const ore = history.ore!;
    expect(ore).toHaveLength(MARKET_HISTORY_POINTS.default);
    expect(ore.at(-1)).toEqual({ t: 200, price: '200' });
    expect(ore[0]).toEqual({ t: 200 - MARKET_HISTORY_POINTS.default + 1, price: String(200 - MARKET_HISTORY_POINTS.default + 1) });
  });

  it('пишет ровно те ресурсы, у которых есть график', () => {
    expect(Object.keys(recordPrices(undefined, pricesAt(1), 1)).sort()).toEqual([...SPOT_RESOURCES].sort());
  });

  it('цена читается графиком и после округления: и мелкая, и огромная', () => {
    for (const value of [0.0123456789, 14.843684332175327, 987654.321, 1.23456789e21]) {
      const point = recordPrices(undefined, pricesAt(value), 1).ore![0];
      expect(point.price.length).toBeLessThanOrEqual(10);
      expect(Number(point.price) / value).toBeCloseTo(1, 4);
    }
  });

  it('предел меняется в редакторе игры и действует со следующего обновления', () => {
    const full = recordPrices({ ore: oldRow(2) }, pricesAt(3), 9);
    setTuningOverrides({ [MARKET_HISTORY_POINTS.key]: 5 });
    expect(recordPrices(full, pricesAt(4), 10).ore).toHaveLength(5);
  });
});

describe('старый сейв', () => {
  const withOldHistory = () => {
    const save = JSON.parse(JSON.stringify(serializeGame(S())));
    save.market.history = Object.fromEntries(TRADEABLE.map((r, i) => [r, oldRow(10 + i)]));
    return save;
  };

  it('открывается, график продолжается с последних точек, а сейв худеет больше чем на 400 КБ', () => {
    const old = withOldHistory();
    const loaded = deserializeGame(old);
    const ore = loaded.market.history!.ore!;
    expect(ore).toHaveLength(MARKET_HISTORY_POINTS.default);
    expect(ore.at(-1)!.t).toBe(old.market.history.ore.at(-1).t);
    expect(Number(ore.at(-1)!.price)).toBeCloseTo(Number(old.market.history.ore.at(-1).price), 2);

    const saved = JSON.stringify(serializeGame({ ...S(), ...loaded } as GameState));
    expect(JSON.stringify(old).length - saved.length).toBeGreaterThan(400_000);
    expect(JSON.stringify(JSON.parse(saved).market.history).length).toBeLessThan(12_000);
  });

  it('цены, ордера и событие рынка от похудения не меняются', () => {
    const old = withOldHistory();
    const loaded = deserializeGame(old);
    const back = JSON.parse(JSON.stringify(serializeGame({ ...S(), ...loaded } as GameState)));
    expect({ ...back.market, history: null }).toEqual({ ...old.market, history: null });
  });

  it.each([
    ['истории нет', undefined],
    ['история — не объект', 'пусто'],
    ['ряд — не массив', { ore: 5 }],
    ['точки испорчены', { ore: [null, { t: 'x', price: '1' }, { t: 1, price: 'NaN' }] }],
  ])('%s — сейв открывается', (_name, history) => {
    const old = withOldHistory();
    old.market.history = history;
    const loaded = deserializeGame(old);
    for (const res of SPOT_RESOURCES) {
      for (const p of loaded.market.history![res]!) expect(Number.isFinite(p.t) && Number.isFinite(Number(p.price))).toBe(true);
    }
  });

  it('повторное сжатие ничего не меняет', () => {
    const once = compactHistory({ ore: oldRow(2), steel: oldRow(15), oil: oldRow(6) });
    expect(compactHistory(once)).toEqual(once);
  });
});

describe('рынок в игре', () => {
  it('обновление цен дописывает точку всем четырём графикам', () => {
    const before = S().market.history!;
    useGameStore.setState((s) => ({ market: { ...s.market, nextUpdateAt: 0 } }));
    S().tick(0.05);
    const { history, prices } = S().market;
    for (const res of SPOT_RESOURCES) {
      expect(history![res]).toHaveLength(before[res]!.length + 1);
      expect(Number(history![res]!.at(-1)!.price)).toBeCloseTo(prices[res].toNumber(), 2);
    }
  });
});
