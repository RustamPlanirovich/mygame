/**
 * Правка параметра баланса меняет поведение чистых подсистем (core/tuning/balance.ts).
 *
 * Проверяется смысл, а не форма: не «параметр зарегистрирован», а «стройка стала дольше»,
 * «запас клетки пересчитан в часах», «вес жилы изменил раскладку». И обе стороны: без правки
 * числа — ровно прежние, иначе редактор молча сдвинул бы баланс у всех игроков.
 */

import { afterEach, describe, expect, it } from 'vitest';
import Decimal from 'break_eternity.js';
import type { Building, DepositType } from '../gameTypes';
import { getTuningParam, setTuningOverrides } from '../tuning/tuning';
import { tuneFields } from '../tuning/balance';
import { CONSTRUCTION_BALANCE, buildDurationSeconds, upgradeDurationSeconds } from './construction';
import {
  DEPOSIT_PROFILES,
  RUIN_REFUND_MIN,
  generateDepositField,
  rollReserve,
  rollRuinRefundRate,
} from './deposits';
import { investedMultiplier } from './demolition';
import { pollutionEfficiencyMultiplier } from './pollution';
import { OFFLINE_MAX_SECONDS, computeOfflineMining } from './offlineProgress';

const D = (v: number) => new Decimal(v);

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const simple = (): Building =>
  ({ id: 't', name: 'Т', description: '', baseCost: { energy: D(100) }, costFactor: 1.15, production: {}, count: 0 }) as Building;

afterEach(() => setTuningOverrides({}));

describe('стройка', () => {
  it('без правки — прежние секунды, с правкой постоянной части — дольше ровно на неё', () => {
    const before = buildDurationSeconds(simple());
    // 5 + 3·lg(100) = 11 с — число из шапки construction.test.ts.
    expect(before).toBe(11);
    setTuningOverrides({ 'construction.base_seconds': 25 });
    expect(buildDurationSeconds(simple())).toBe(31);
  });

  it('минимальное время постройки поднимает дешёвое здание до порога', () => {
    setTuningOverrides({ 'construction.min_build_seconds': 40 });
    expect(buildDurationSeconds(simple())).toBe(40);
    expect(CONSTRUCTION_BALANCE.MIN_BUILD_SECONDS).toBe(40);
  });

  it('правка вне границ прижимается к ним, а не кладёт очередь', () => {
    setTuningOverrides({ 'construction.min_build_seconds': -100, 'construction.base_seconds': -100 });
    // min параметра — 0.5 с, базовой части — 0: отрицательное время не получится.
    expect(buildDurationSeconds(simple())).toBeGreaterThanOrEqual(0.5);
  });

  it('улучшение читает свой множитель', () => {
    const before = upgradeDurationSeconds(simple(), 1);
    setTuningOverrides({ 'construction.upgrade_factor': 1.2 });
    expect(upgradeDurationSeconds(simple(), 1)).toBeCloseTo(before * 2, 1);
  });

  it('рост цены улучшения меняет и вложенное при сносе руины', () => {
    const before = investedMultiplier(3);
    expect(before).toBeCloseTo(1.15 + 1.15 ** 2, 9);
    setTuningOverrides({ 'construction.upgrade_cost_growth': 2 });
    expect(investedMultiplier(3)).toBe(2 + 4);
  });
});

describe('месторождения', () => {
  it('запас клетки — часы из правки, переведённые через ставку', () => {
    setTuningOverrides({ 'deposits.ore.hours.min': 100, 'deposits.ore.hours.max': 100 });
    expect(DEPOSIT_PROFILES.ore.hours.min).toBe(100);
    expect(rollReserve('ore', 0.5, () => 0.5)).toBe(0.5 * 3600 * 100);
  });

  it('вес жилы меняет раскладку: нулевой вес оставляет только гарантированные пятна', () => {
    const layout = () =>
      generateDepositField({
        width: 30,
        height: 30,
        base: { x: 15, y: 15 },
        types: ['ore', 'sand'] as DepositType[],
        ratePerSecond: () => 0.5,
        rng: mulberry32(7),
      });
    const sandCells = (d: Record<string, DepositType>) => Object.values(d).filter((t) => t === 'sand').length;

    const byDefault = sandCells(layout().deposits);
    setTuningOverrides({ 'deposits.sand.weight': 0 });
    const tuned = sandCells(layout().deposits);

    expect(byDefault).toBeGreaterThan(20);
    // Одна жила на тип гарантирована раскладкой — не больше максимального пятна песка.
    expect(tuned).toBeLessThanOrEqual(DEPOSIT_PROFILES.sand.patch.max);
    expect(tuned).toBeLessThan(byDefault);
  });

  it('доля руин: правка видна и в функции, и в живом экспорте для инспектора', () => {
    expect(rollRuinRefundRate(0)).toBe(0.25);
    setTuningOverrides({ 'deposits.ruin_refund_min': 0.1, 'deposits.ruin_refund_max': 0.2 });
    expect(rollRuinRefundRate(0)).toBe(0.1);
    expect(rollRuinRefundRate(1)).toBe(0.2);
    expect(RUIN_REFUND_MIN).toBe(0.1);
  });
});

describe('загрязнение и офлайн', () => {
  it('штраф за мусор читает свою ступень', () => {
    expect(pollutionEfficiencyMultiplier(D(1000), D(0))).toBeCloseTo(0.95, 9);
    setTuningOverrides({ 'pollution.waste_penalty': 0.2 });
    expect(pollutionEfficiencyMultiplier(D(1000), D(0))).toBeCloseTo(0.8, 9);
  });

  it('потолок офлайна — из правки, и живой экспорт для окна тоже', () => {
    const resources = { ore: { amount: D(0), max: D(1e12), production: D(1) } } as never;
    const savedAt = 1_000;
    const now = savedAt + 48 * 3600 * 1000;
    setTuningOverrides({ 'offline.max_seconds': 3600 });
    const report = computeOfflineMining({ resources, savedAt, now })!;
    expect(report.creditedSeconds).toBe(3600);
    expect(OFFLINE_MAX_SECONDS).toBe(3600);
  });
});

describe('поля-геттеры (tuneFields)', () => {
  it('Decimal без правки — тот же экземпляр, что лежал в коде', () => {
    const original = D(0.1);
    const table = { rate: original, count: 3 };
    tuneFields(table, {
      prefix: 'test.table',
      group: 'Тест',
      fields: { rate: { label: 'ставка' }, count: { label: 'сколько', int: true, min: 1, max: 5 } },
    });
    expect(table.rate).toBe(original);
    expect(getTuningParam('test.table.rate')?.default).toBe(0.1);

    setTuningOverrides({ 'test.table.rate': 0.3, 'test.table.count': 9 });
    expect(table.rate.toNumber()).toBe(0.3);
    // Целое, прижатое к границе.
    expect(table.count).toBe(5);

    setTuningOverrides({});
    expect(table.rate).toBe(original);
    expect(table.count).toBe(3);
  });
});
