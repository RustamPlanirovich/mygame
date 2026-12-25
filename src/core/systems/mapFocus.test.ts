/** Карта выделяет ту жилу, о которой сейчас речь (bigplan 77). */
import { describe, expect, it } from 'vitest';
import { SCENARIO } from '../constants/scenario';
import { STEP_VEIN, veinFocus, veinMark } from './mapFocus';

describe('жила в фокусе', () => {
  it('в руке добытчик — его жила, о чём бы ни говорила цель', () => {
    expect(veinFocus('carbon_harvester_mk1', 'mining', false)).toEqual({ deposit: 'carbon', inHand: true });
    expect(veinFocus('miner_mk1', null, true)).toEqual({ deposit: 'ore', inHand: true });
  });

  it('первые шаги показывают руду и с пустой рукой, и с генератором; на платформе — нет', () => {
    expect(veinFocus(null, 'mining', false)).toEqual({ deposit: 'ore', inHand: false });
    expect(veinFocus('generator_mk1', 'energy', false)).toEqual({ deposit: 'ore', inHand: false });
    expect(veinFocus('generator_mk1', 'energy', true)).toBeNull();
    expect(veinFocus('steel_smelter_mk1', 'storage', false)).toBeNull();
  });

  it('шаги из таблицы есть в сценарии', () => {
    for (const id of Object.keys(STEP_VEIN)) expect(SCENARIO.some((s) => s.id === id), id).toBe(true);
  });
});

describe('вид жилы', () => {
  const hand = { deposit: 'ore', inHand: true } as const;
  it('зовёт ставить только под током, чужие приглушает', () => {
    expect(veinMark(hand, 'ore', true)).toBe('place');
    expect(veinMark(hand, 'ore', false)).toBe('unpowered');
    expect(veinMark(hand, 'carbon', true)).toBe('muted');
  });
  it('цель только показывает, а без повода все жилы равны', () => {
    expect(veinMark({ deposit: 'ore', inHand: false }, 'ore', true)).toBe('wanted');
    expect(veinMark(null, 'ore', true)).toBe('plain');
  });
});
