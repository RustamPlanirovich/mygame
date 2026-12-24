/**
 * Разложение QP и прогноз (Scens/19, этап 4.2).
 *
 * Разложение — та же формула, что кнопка: сумма слагаемых со штрафом и наградой за главу
 * обязана совпадать с calculateQuantumPoints. Прогноз растёт только валютами со ставкой:
 * в первой главе ставок нет, и прогноз обязан быть плоским, а не выдуманным.
 */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import {
  CHAPTER_CLEAR_QP,
  calculateQuantumPoints,
  forecastQuantumPointsInput,
  quantumPointBreakdown,
  softenedPoints,
  type QuantumPointsInput,
} from './prestige';

const run: QuantumPointsInput = {
  runCredits: D(1_200_000),
  researchPoints: D(60_000),
  influence: D(0),
  megastructuresBuilt: 1,
  endingsAchieved: 0,
  peakValuePerSec: D(100),
  technologiesResearched: 9,
  chapterCleared: true,
  prestigeCount: 2,
};

describe('разложение QP', () => {
  it('сумма слагаемых со штрафом и главой равна тому, что платит кнопка', () => {
    const b = quantumPointBreakdown(run);
    expect(b.terms.map((t) => [t.id, t.qp])).toEqual([
      ['peak', 10],
      ['technologies', 3],
      ['credits', 2],
      ['research', 1],
      ['megastructures', 100],
    ]);
    expect(b.subtotal).toBe(116);
    expect(b.penalty).toBeCloseTo(0.92 ** 2, 9);
    expect(b.chapterBonus).toBe(CHAPTER_CLEAR_QP);
    expect(b.total).toBe(Math.floor(116 * 0.92 ** 2) + CHAPTER_CLEAR_QP);
    expect(calculateQuantumPoints(run)).toBe(b.total);
  });

  it('нулевые слагаемые в списке не показываются, но пустой забег — ноль без главы', () => {
    const empty = quantumPointBreakdown({ ...run, runCredits: D(0), researchPoints: D(0), megastructuresBuilt: 0, peakValuePerSec: D(0), technologiesResearched: 0, chapterCleared: false });
    expect(empty.terms).toHaveLength(0);
    expect(empty.total).toBe(0);
  });
});

describe('валюты выше порога — по корню (bigplan 72)', () => {
  const influence = (n: number) => softenedPoints(D(n), 1_000, 50_000);

  it('до порога тариф прежний, в самом пороге скачка нет', () => {
    for (const n of [0, 999, 1_000, 2_300_000, 49_999_999, 50_000_000]) expect(influence(n)).toBe(Math.floor(n / 1_000));
    // Сразу за порогом скорость та же: ещё 100 тыс. влияния — ещё 100 QP, а не 0 и не 200.
    expect(influence(50_100_000) - influence(50_000_000)).toBeGreaterThanOrEqual(98);
    expect(influence(50_100_000) - influence(50_000_000)).toBeLessThanOrEqual(100);
  });

  it('выше порога больше валюты — больше очков, но всё медленнее; огромные числа не дают NaN', () => {
    const steps = [1, 2, 4, 8, 16, 32].map((k) => influence(50_000_000 * k));
    steps.slice(1).forEach((qp, i) => {
      expect(qp).toBeGreaterThan(steps[i]);
      expect(qp).toBeLessThan(steps[i] * 2);
    });
    expect(influence(200_000_000)).toBe(150_000); // пример из справки
    expect(Number.isFinite(softenedPoints(D('1e320'), 1_000, 50_000))).toBe(true);
    expect(influence(-5)).toBe(0);
  });

  it('807 млрд ₡ — десятки тысяч QP, а не миллион, и подпись говорит, что отдача упала', () => {
    const rich = quantumPointBreakdown({ ...run, runCredits: D(807e9), researchPoints: D(0) });
    const credits = rich.terms.find((t) => t.id === 'credits')!;
    expect(credits.qp).toBeGreaterThan(50_000);
    expect(credits.qp).toBeLessThan(100_000);
    expect(credits.label).toMatch(/выше 1\s000 QP — медленнее/);
    expect(quantumPointBreakdown(run).terms.find((t) => t.id === 'credits')!.label).toBe('кредиты забега (1 за 500 k)');
  });

  it('прогноз считает тем же корнем: второй десяток часов приносит меньше первого', () => {
    const rates = { credits: D(0), researchPoints: D(0), influence: D(6_000) };
    const at = (hours: number) => calculateQuantumPoints(forecastQuantumPointsInput(run, rates, hours * 3600));
    expect(at(20) - at(10)).toBeLessThan((at(10) - at(0)) * 0.7);
  });
});

describe('прогноз QP', () => {
  const zero = { credits: D(0), researchPoints: D(0), influence: D(0) };

  it('без ставок валют прогноз плоский: пик сам не растёт', () => {
    expect(calculateQuantumPoints(forecastQuantumPointsInput(run, zero, 7200))).toBe(calculateQuantumPoints(run));
  });

  it('со ставкой кредитов прогноз через два часа выше, чем сейчас, и не убывает со временем', () => {
    const rates = { ...zero, credits: D(200) }; // 200 ₡/с → 1,44 M за два часа → ещё 2 QP до штрафа
    const now = calculateQuantumPoints(run);
    const half = calculateQuantumPoints(forecastQuantumPointsInput(run, rates, 1800));
    const two = calculateQuantumPoints(forecastQuantumPointsInput(run, rates, 7200));
    expect(two).toBeGreaterThan(now);
    expect(half).toBeGreaterThanOrEqual(now);
    expect(two).toBeGreaterThanOrEqual(half);
  });

  it('отрицательное время не уводит прогноз в прошлое', () => {
    const rates = { ...zero, credits: D(1e9) };
    expect(calculateQuantumPoints(forecastQuantumPointsInput(run, rates, -100))).toBe(calculateQuantumPoints(run));
  });
});
