/** Бусты сигналов и событий действуют и не печатают ×49 (аудит 12.2026, пп. 61, 64). */

import { describe, expect, it } from 'vitest';
import type { ActiveBoost } from '../gameTypes';
import { addBoost, boostEffects } from './activeBoosts';

const NOW = 1_000_000;
const boost = (type: string, multiplier: number, seconds = 30, extra: Partial<ActiveBoost> = {}): ActiveBoost => ({
  id: `${type}${multiplier}${seconds}`,
  type,
  multiplier,
  startedAt: NOW,
  expiresAt: NOW + seconds * 1000,
  ...extra,
});

describe('boostEffects', () => {
  it('без бустов и после срока — единицы', () => {
    expect(boostEffects([], NOW)).toEqual({ production: 1, energyCost: 1 });
    expect(boostEffects([boost('a', 7)], NOW + 30_000)).toEqual({ production: 1, energyCost: 1 });
  });

  it('разные умножаются, одинаковые — нет', () => {
    expect(boostEffects([boost('a', 7), boost('b', 2)], NOW).production).toBe(14);
    expect(boostEffects([boost('a', 7), boost('a', 7, 60)], NOW).production).toBe(7);
  });

  it('скачок делает энергию бесплатной и не трогает выпуск', () => {
    expect(boostEffects([boost('скачок', 1, 60, { energyCost: 0 })], NOW)).toEqual({ production: 1, energyCost: 0 });
  });
});

describe('addBoost', () => {
  it('такой же продлевается, истёкшие уходят', () => {
    const list = addBoost([boost('a', 7), boost('старый', 3, -1)], boost('a', 7), NOW + 10_000);
    expect(list).toHaveLength(1);
    // Оставалось 20 секунд, новый на 30 — считая от своей выдачи.
    expect(list[0].expiresAt).toBe(NOW + 30_000 + 20_000);
    expect(addBoost(list, boost('b', 2), NOW)).toHaveLength(2);
  });
});
