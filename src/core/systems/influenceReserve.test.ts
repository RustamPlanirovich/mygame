/** Влияние на исходе: прогноз, одно предупреждение, отключение на нуле (аудит 12.2026, п. 165). */

import { afterEach, describe, expect, it } from 'vitest';
import { POLICIES } from '../constants/policies';
import { setTuningOverrides } from '../tuning/tuning';
import {
  createInfluenceMemo,
  policyUpkeepPerSecond,
  secondsUntilBroke,
  watchInfluence,
  type InfluenceMemo,
} from './influenceReserve';

const ACTIVE = ['overtime'];
const NAME = POLICIES.overtime.name;

/** Прожить `seconds` шагами по `dt`; вернуть сказанное и момент отключения. */
function live(start: number, income: number, upkeep: number, seconds: number, dt = 0.1, memo: InfluenceMemo = createInfluenceMemo()) {
  let influence = start;
  const said: Array<{ at: number; title: string; message: string }> = [];
  for (let i = 1; i * dt <= seconds; i++) {
    influence = Math.max(0, influence + (income - upkeep) * dt);
    const r = watchInfluence(memo, { influence, income, upkeep, activePolicies: ACTIVE });
    if (r.notice) said.push({ at: i * dt, title: r.notice.title, message: r.notice.message });
    if (r.disable) return { said, offAt: i * dt };
  }
  return { said, offAt: null };
}

afterEach(() => setTuningOverrides({}));

describe('прогноз', () => {
  it('запас делится на чистый расход, а не на содержание', () => {
    expect(secondsUntilBroke(100, 1, 5)).toBeCloseTo(25, 9);
    expect(secondsUntilBroke(100, 5, 5)).toBeNull();
    expect(secondsUntilBroke(0, 6, 5)).toBeNull();
    expect(secondsUntilBroke(-3, 0, 5)).toBe(0);
  });

  it('содержание складывается по каталогу, незнакомая политика не в счёт', () => {
    expect(policyUpkeepPerSecond([])).toBe(0);
    expect(policyUpkeepPerSecond(['overtime', 'bitcoin_boom', 'нет такой'])).toBeCloseTo(
      POLICIES.overtime.influenceUpkeep + POLICIES.bitcoin_boom.influenceUpkeep,
      9,
    );
  });
});

describe('предупреждение и отключение', () => {
  it('предупреждает один раз за минуту до нуля, потом отключает', () => {
    for (const dt of [0.05, 0.1, 0.2]) {
      const { said, offAt } = live(500, 0, 2, 600, dt);
      expect(offAt!).toBeCloseTo(250, 0);
      expect(said.map((s) => s.title)).toEqual(['Влияние заканчивается', 'Политика отключена']);
      expect(offAt! - said[0].at).toBeCloseTo(60, 0);
      expect(said[1].message).toContain(NAME);
    }
  });

  it('приход покрывает содержание — ни предупреждения, ни отключения даже на нуле', () => {
    expect(live(0, 2, 2, 100)).toEqual({ said: [], offAt: null });
    expect(live(0, 3, 2, 100)).toEqual({ said: [], offAt: null });
  });

  it('включили на последние крохи — предупреждение сразу, и в нём настоящие секунды', () => {
    const { said } = live(20, 0, 2, 100);
    expect(said[0].at).toBeCloseTo(0.1, 9);
    expect(said[0].message).toContain('примерно на 10 с');
  });

  it('качание прихода около порога не повторяет предупреждение, новый запас — взводит снова', () => {
    const memo = createInfluenceMemo();
    const at = (influence: number, income = 0) =>
      watchInfluence(memo, { influence, income, upkeep: 2, activePolicies: ACTIVE }).notice?.title ?? null;
    expect(at(119)).toBe('Влияние заканчивается');
    expect(at(119, 0.5)).toBeNull(); // прогноз 79 с
    expect(at(110)).toBeNull();
    expect(at(1000)).toBeNull();
    expect(at(110)).toBe('Влияние заканчивается');
  });

  it('порог правит владелец, ноль выключает предупреждение, но не отключение', () => {
    setTuningOverrides({ 'policy.influence_warning_seconds': 120 });
    const early = live(500, 0, 2, 600);
    expect(early.offAt! - early.said[0].at).toBeCloseTo(120, 0);
    setTuningOverrides({ 'policy.influence_warning_seconds': 0 });
    const silent = live(500, 0, 2, 600);
    expect(silent.offAt!).toBeCloseTo(250, 0);
    expect(silent.said.map((s) => s.title)).toEqual(['Политика отключена']);
  });

  it('без политик молчит', () => {
    expect(watchInfluence(createInfluenceMemo(), { influence: 0, income: 0, upkeep: 0, activePolicies: [] })).toEqual({
      disable: false,
      notice: null,
    });
  });
});
