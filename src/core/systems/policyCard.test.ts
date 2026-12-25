/** Карточка политики называет цену и переспрашивает, когда политика погаснет почти сразу (bigplan 71). */
import { afterEach, describe, expect, it } from 'vitest';
import { POLICIES } from '../constants/policies';
import { setTuningOverrides } from '../tuning/tuning';
import { derivePolicySpecials } from '../production/policyEffects';
import { policyEffectLines, policyOffHint, policyPriceText, policyStartQuestion, policySwapQuestion } from './policyCard';

afterEach(() => setTuningOverrides({}));

const texts = (id: keyof typeof POLICIES) => policyEffectLines(POLICIES[id]).map((l) => l.text);

describe('строки эффектов', () => {
  it('множитель производства назван и для электростанций', () => {
    expect(texts('overtime')).toEqual(['Производство: +30 %, электростанций тоже', 'Расход энергии: +50 %']);
    expect(texts('energy_saving')).toEqual(['Производство: −20 %, электростанций тоже', 'Расход энергии: −30 %']);
  });

  it('своя прибавка к выработке второй раз не приписывается', () => {
    expect(texts('divine_machine').slice(0, 2)).toEqual(['Производство: +10 %', 'Выработка энергии: +10 %']);
  });

  it('у расхода и цены постройки хорошо — меньше', () => {
    expect(policyEffectLines(POLICIES.energy_saving).map((l) => l.good)).toEqual([false, true]);
    expect(policyEffectLines(POLICIES.tax_benefits)[0].good).toBe(true);
  });

  it('у каждой политики есть хотя бы одна строка, и ни в одной нет сырого id', () => {
    for (const policy of Object.values(POLICIES)) {
      const lines = policyEffectLines(policy);
      expect(lines.length, policy.name).toBeGreaterThan(0);
      for (const line of lines) expect(line.text).not.toMatch(/[a-z]_[a-z]/);
    }
  });
});

describe('цена', () => {
  it('включение, содержание и то, что повторное включение стоит столько же', () => {
    expect(policyPriceText(POLICIES.overtime)).toBe('100 влияния сразу и 0.2/с, пока работает');
    expect(policyPriceText(POLICIES.production_efficiency)).toContain('0.15/с');
    expect(policyOffHint(POLICIES.overtime)).toContain('ещё раз 100');
  });
});

describe('вопрос перед включением', () => {
  const ask = (secondsLeft: number | null, activeCount = 0) =>
    policyStartQuestion({ policy: POLICIES.tax_benefits, influence: 293, secondsLeft, activeCount });

  it('хватит на минуту и больше или приход покрывает содержание — не спрашиваем', () => {
    expect(ask(null)).toBeNull();
    expect(ask(60)).toBeNull();
  });

  it('меньше минуты — называет срок, цену и что отключатся остальные', () => {
    const q = ask(13, 2)!;
    expect(q.title).toContain('Налоговые льготы');
    expect(q.message).toContain('13с');
    expect(q.message).toContain('200 влияния из 293');
    expect(q.message).toContain('все политики');
    expect(ask(13, 0)!.message).not.toContain('все политики');
    expect(ask(0.4)!.message).toContain('меньше секунды');
  });

  it('порог правит владелец, ноль выключает вопрос', () => {
    setTuningOverrides({ 'policy.confirm_below_seconds': 0 });
    expect(ask(1)).toBeNull();
  });
});

describe('«в среднем раз в N минут» — то, что бросает шаг', () => {
  it.each([
    ['innovations', 'freeTechChancePerSecond'],
    ['academic_freedom', 'researchBonusChancePerSecond'],
  ] as const)('%s', (id, field) => {
    const policy = POLICIES[id];
    const minutes = 1 / derivePolicySpecials(new Set([policy.effects.specialEffect!]))[field] / 60;
    expect(policy.description).toContain(`в среднем раз в ${Math.round(minutes)} минут`);
    expect(policy.description.toLowerCase()).not.toContain('шанс');
    expect(texts(id).join(' ')).toContain(`раз в ${Math.round(minutes)} минут`);
  });
});

describe('замена политики (bigplan 77)', () => {
  it('говорит, что отключится, что спишется и надолго ли хватит', () => {
    const [out, into] = [POLICIES.overtime, POLICIES.solar_grid];
    const { title, message } = policySwapQuestion(out, into, 90);
    expect(title).toBe(`Включить «${into.name}» вместо «${out.name}»?`);
    expect(message).toContain('влияние за неё не вернётся');
    expect(message).toContain(String(into.influenceCost));
    expect(message).toContain('хватит на');
    expect(policySwapQuestion(out, into, null).message).not.toContain('хватит на');
  });
});
