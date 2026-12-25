/**
 * История цен в сейве (аудит 12.2026, п. 86; bigplan 73): график есть у каждого товара, а места она
 * занимает мало.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GameState, TradeResourceType } from '../gameTypes';
import { BASIC_GOODS, MARKET_RESOURCES } from '../constants/market';
import { D } from '../math/format';
import { setTuningOverrides } from '../tuning/tuning';
import { useGameStore } from '../../features/gameStore';
import { deserializeGame, serializeGame } from '../../features/gameSave';
import { MARKET_HISTORY_POINTS, compactHistory, recordPrices } from './marketHistory';

const S = () => useGameStore.getState();
const pricesAt = (value: number) =>
  Object.fromEntries(MARKET_RESOURCES.map((r) => [r, D(value)])) as Record<TradeResourceType, ReturnType<typeof D>>;

/** Ряд прежнего сейва: 180 точек раз в 30 секунд, цена — хвостом double. */
const oldRow = (base: number) =>
  Array.from({ length: 180 }, (_, i) => ({ t: 1_760_000_000_000 + i * 30_000, price: String(base + Math.sin(i) / 3) }));

beforeEach(() => {
  setTuningOverrides({});
  S().resetGame();
});
afterEach(() => setTuningOverrides({}));

describe('recordPrices', () => {
  it('новая точка — в конце, лишние уходят с начала', () => {
    let history = recordPrices(undefined, pricesAt(1));
    for (let i = 2; i <= 200; i++) history = recordPrices(history, pricesAt(i));
    expect(history.ore).toHaveLength(MARKET_HISTORY_POINTS.default);
    expect(history.ore!.at(-1)).toBe(200);
    expect(history.ore![0]).toBe(200 - MARKET_HISTORY_POINTS.default + 1);
  });

  it('точка — котировка: событие рынка видно на графике (bigplan 77)', () => {
    expect(recordPrices(undefined, pricesAt(10), 1.07).ore).toEqual([10.7]);
    expect(recordPrices(undefined, pricesAt(10)).ore).toEqual([10]);
  });

  it('пишет ряд каждому товару рынка: у любого из них есть график', () => {
    expect(Object.keys(recordPrices(undefined, pricesAt(1))).sort()).toEqual([...MARKET_RESOURCES].sort());
  });

  it('цена читается графиком и после округления: и мелкая, и огромная', () => {
    for (const value of [0.05, 2.0373829, 15.123456789, 999_999, 1.23456789e15]) {
      const [point] = recordPrices(undefined, pricesAt(value)).ore!;
      expect(String(point).length).toBeLessThanOrEqual(16);
      expect(point / value).toBeCloseTo(1, 3);
    }
  });

  it('предел меняется в редакторе игры и действует со следующего обновления', () => {
    const full = recordPrices({ ore: Array(180).fill(2) }, pricesAt(3));
    setTuningOverrides({ [MARKET_HISTORY_POINTS.key]: 5 });
    expect(recordPrices(full, pricesAt(4)).ore).toHaveLength(5);
  });
});

describe('старый сейв', () => {
  const withHistory = (history: unknown) => {
    const save = JSON.parse(JSON.stringify(serializeGame(S())));
    save.market.history = history;
    return save;
  };
  const oldest = () => Object.fromEntries(MARKET_RESOURCES.map((r, i) => [r, oldRow(10 + i)]));
  const reopen = (save: unknown) => {
    const loaded = deserializeGame(save);
    return { loaded, saved: JSON.parse(JSON.stringify(serializeGame({ ...S(), ...loaded } as GameState))) };
  };

  it('открывается, график продолжается с последних точек, а сейв худеет больше чем на 400 КБ', () => {
    const old = withHistory(oldest());
    const { loaded, saved } = reopen(old);
    const ore = loaded.market.history!.ore!;
    expect(ore).toHaveLength(MARKET_HISTORY_POINTS.default);
    expect(ore.at(-1)).toBeCloseTo(Number(old.market.history.ore.at(-1).price), 2);
    expect(JSON.stringify(old).length - JSON.stringify(saved).length).toBeGreaterThan(400_000);
    expect(JSON.stringify(saved.market.history).length).toBeLessThan(24_000);
  });

  it('сейв с графиками четырёх ресурсов: их ряды целы, у новых товаров — своя первая точка', () => {
    const row = oldRow(2).slice(-60);
    const { loaded } = reopen(withHistory(Object.fromEntries(BASIC_GOODS.map((r) => [r, row]))));
    const { history } = loaded.market;
    for (const r of MARKET_RESOURCES) expect(history![r], r).toHaveLength(BASIC_GOODS.includes(r) ? 60 : 1);
    // И следующее обновление цен дописывает каждый ряд.
    const next = recordPrices(history, pricesAt(5));
    expect(next.plastic).toHaveLength(2);
    expect(next.ore!.at(-2)).toBeCloseTo(Number(row.at(-1)!.price), 2);
  });

  it('цены, ордера и событие рынка от похудения не меняются', () => {
    const old = withHistory(oldest());
    expect({ ...reopen(old).saved.market, history: null }).toEqual({ ...old.market, history: null });
  });

  it.each([
    ['истории нет', undefined],
    ['история — не объект', 'пусто'],
    ['ряд — не массив', { ore: 5 }],
    ['точки испорчены', { ore: [null, { t: 'x', price: '1' }, { t: 1, price: 'NaN' }, 'два', {}] }],
  ])('%s — сейв открывается', (_name, history) => {
    const { loaded } = reopen(withHistory(history));
    for (const res of MARKET_RESOURCES) {
      for (const price of loaded.market.history![res]!) expect(Number.isFinite(price)).toBe(true);
    }
  });

  it('повторное сжатие ничего не меняет', () => {
    const once = compactHistory({ ore: oldRow(2), steel: oldRow(15), oil: oldRow(6) });
    expect(compactHistory(once)).toEqual(once);
  });
});

describe('рынок в игре', () => {
  it('обновление цен дописывает точку графику каждого товара', () => {
    const before = S().market.history!;
    useGameStore.setState((s) => ({ market: { ...s.market, nextUpdateAt: 0 } }));
    S().tick(0.05);
    const { history, prices, event } = S().market;
    for (const res of MARKET_RESOURCES) {
      expect(history![res]).toHaveLength(before[res]!.length + 1);
      expect(history![res]!.at(-1)! / (prices[res].toNumber() * (event?.multiplier ?? 1))).toBeCloseTo(1, 2);
    }
  });
});
