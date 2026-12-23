import { afterEach, describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { setTuningOverrides } from '../tuning/tuning';
import { describeGrantedReward, describeOverflow, settleResourceReward } from './rewardGrant';

afterEach(() => setTuningOverrides({}));

const stock = (held: number, cap: number) => () => ({ held: D(held), cap: D(cap) });

describe('награда ресурсами и склад (аудит 12.2026, п. 138)', () => {
  it('место есть — вся награда на складе, кредитов взамен нет', () => {
    const s = settleResourceReward({ ore: D(500) }, stock(100, 1000));
    expect(s.lines[0].granted.toNumber()).toBe(500);
    expect(s.overflowCredits.toNumber()).toBe(0);
    expect(describeOverflow(s)).toBe('');
  });

  it('склад полон — остаток приходит кредитами по доле базовой цены', () => {
    // Руда стоит 2 ₡: 9 400 не поместилось × 2 × 0,5.
    const s = settleResourceReward({ ore: D(10000) }, stock(400, 1000));
    expect(s.lines[0].granted.toNumber()).toBe(600);
    expect(s.lines[0].overflow.toNumber()).toBe(9400);
    expect(s.overflowCredits.toNumber()).toBe(9400);
  });

  it('долю обмена меняет редактор игры', () => {
    setTuningOverrides({ 'rewards.overflow_credit_share': 1 });
    expect(settleResourceReward({ ore: D(100) }, stock(1000, 1000)).overflowCredits.toNumber()).toBe(200);
  });

  it('сообщение называет зачисленное, остаток и кредиты, а не обещанное', () => {
    const s = settleResourceReward({ ore: D(700) }, stock(400, 1000));
    const text = describeGrantedReward({ credits: D(300) }, s);
    expect(text).toContain('300 ₡');
    expect(text).toContain('Руда 600');
    expect(text).toMatch(/не поместилось: Руда 100 .*100 ₡/);
    expect(text).not.toContain('700');
  });

  it('у энергии цены нет — потеря названа прямо', () => {
    const s = settleResourceReward({ energy: D(500) }, stock(500, 500));
    expect(s.overflowCredits.toNumber()).toBe(0);
    expect(describeOverflow(s)).toMatch(/пропало: Энергия 500/);
    expect(describeOverflow(s, true)).toMatch(/пропадёт: Энергия 500/);
  });
});
