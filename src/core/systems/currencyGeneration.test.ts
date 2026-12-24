/**
 * Генерация валют (bigplan.md, пункт 22).
 *
 * Главное свойство, ради которого четыре разрозненных блока собраны в один модуль: почти
 * всё здесь умножается на эффективность энергосети. Обесточенная база не должна печатать
 * ни очки исследований, ни кредиты — а раньше каждый новый источник дохода мог тихо
 * забыть этот множитель, и заметить это было негде.
 */

import { describe, expect, it } from 'vitest';
import { generateCurrencies, type CurrencyGenerationInput } from './currencyGeneration';
import { D } from '../math/format';
import { POLICIES } from '../constants/policies';
import { aggregatePolicyEffects } from '../production/policyEffects';
import { currencyProximityMultipliers } from '../production/currencyRates';

const CURRENCY = { credits: D(0), researchPoints: D(0), influence: D(0) } as never;

function input(over: Partial<CurrencyGenerationInput> = {}): CurrencyGenerationInput {
  return {
    currency: CURRENCY,
    tiles: {},
    dt: 1,
    energyEfficiency: 1,
    autoSellCredits: D(0),
    researchMultipliers: { artifacts: 1, ascension: 1, repeatable: 1, policies: 1 },
    policyCreditsPerSecond: D(0),
    influenceMultiplier: 1,
    activePolicies: [],
    ...over,
  };
}

const farms = (n: number) => {
  const tiles: Record<string, string> = {};
  for (let i = 0; i < n; i++) tiles[`${i},0`] = 'bitcoin_farm_mk1';
  return tiles;
};

describe('кредиты', () => {
  it('биткоин-фермы печатают кредиты пропорционально количеству', () => {
    const one = generateCurrencies(input({ tiles: farms(1) })).currency.credits;
    const three = generateCurrencies(input({ tiles: farms(3) })).currency.credits;
    expect(one.gt(0)).toBe(true);
    expect(three.toString()).toBe(one.mul(3).toString());
  });

  it('обесточенная база не печатает кредиты', () => {
    const r = generateCurrencies(input({ tiles: farms(3), energyEfficiency: 0 }));
    expect(r.currency.credits.toString()).toBe('0');
  });

  it('у каждого вида зданий своя доля работы, и общая доля её не режет второй раз (аудит 12.2026, п. 55)', () => {
    const tiles = { '0,0': 'bitcoin_farm_mk1', '1,0': 'research_center_mk1', '2,0': 'political_center_mk1' };
    const full = generateCurrencies(input({ tiles })).currency;
    const r = generateCurrencies(
      input({
        tiles,
        energyEfficiency: 0.5,
        supportWork: { bitcoin_farm_mk1: 0, research_center_mk1: 0.5 },
        cultureResearchPerSecond: D(1),
      }),
    ).currency;
    expect(r.credits.toNumber()).toBe(0);
    // Очки культуры приходят уже урезанными — вторично их не режут.
    expect(r.researchPoints.toNumber()).toBeCloseTo(full.researchPoints.toNumber() * 0.5 + 1, 9);
    // Вида нет в списке — действует общая доля.
    expect(r.influence.toNumber()).toBeCloseTo(full.influence.toNumber() * 0.5, 9);
  });

  it('выручка автопродавца прибавляется как есть, без множителей', () => {
    const r = generateCurrencies(input({ autoSellCredits: D(777), energyEfficiency: 0 }));
    // Это уже итоговая сумма сделки: домножать её на что-либо было бы двойным учётом.
    expect(r.currency.credits.toString()).toBe('777');
  });

  it('фиксированная выплата от политик не зависит от энергии', () => {
    const r = generateCurrencies(
      input({ policyCreditsPerSecond: D(10), dt: 2, energyEfficiency: 0 }),
    );
    // Это бюджетная строка, а не производство: свет на базе к ней отношения не имеет.
    expect(r.currency.credits.toString()).toBe('20');
  });
});

describe('очки исследований', () => {
  const labs = { '0,0': 'research_center_mk1' };

  it('множители перемножаются, а не складываются', () => {
    const base = generateCurrencies(input({ tiles: labs })).currency.researchPoints;
    if (base.lte(0)) return; // в каталоге нет такой лаборатории — проверять нечего

    const boosted = generateCurrencies(
      input({
        tiles: labs,
        researchMultipliers: { artifacts: 2, ascension: 3, repeatable: 1, policies: 1 },
      }),
    ).currency.researchPoints;

    expect(boosted.toString()).toBe(base.mul(6).toString());
  });

  it('без энергии очки не капают', () => {
    const r = generateCurrencies(input({ tiles: labs, energyEfficiency: 0 }));
    expect(r.currency.researchPoints.toString()).toBe('0');
  });

  it('очки культурных зданий прибавляются и идут через те же множители (bigplan 52)', () => {
    const plain = generateCurrencies(input({ cultureResearchPerSecond: D(2) })).currency.researchPoints;
    expect(plain.toNumber()).toBeCloseTo(2);

    const boosted = generateCurrencies(
      input({
        cultureResearchPerSecond: D(2),
        energyEfficiency: 0.5,
        researchMultipliers: { artifacts: 1, ascension: 1, repeatable: 1, policies: 1, culture: 1.5 },
      }),
    ).currency.researchPoints;
    expect(boosted.toNumber()).toBeCloseTo(1.5);
  });

  it('бонус культуры к исследованиям умножает и выпуск лабораторий', () => {
    const base = generateCurrencies(input({ tiles: labs })).currency.researchPoints;
    const boosted = generateCurrencies(
      input({
        tiles: labs,
        researchMultipliers: { artifacts: 1, ascension: 1, repeatable: 1, policies: 1, culture: 1.2 },
      }),
    ).currency.researchPoints;
    expect(base.gt(0)).toBe(true);
    expect(boosted.toNumber()).toBeCloseTo(base.toNumber() * 1.2);
  });
});

describe('влияние и содержание политик', () => {
  /** Первая политика каталога, у которой вообще есть содержание. */
  const paid = Object.entries(POLICIES).find(([, p]) => (p as { influenceUpkeep?: number }).influenceUpkeep);

  it('содержание списывает влияние', () => {
    if (!paid) return;
    const [id, policy] = paid;
    const upkeep = (policy as { influenceUpkeep: number }).influenceUpkeep;

    const r = generateCurrencies(
      input({
        currency: { credits: D(0), researchPoints: D(0), influence: D(1000) } as never,
        activePolicies: [id],
        dt: 1,
      }),
    );
    expect(r.currency.influence.toString()).toBe(D(1000).sub(D(upkeep)).toString());
    expect(r.influenceUpkeep).toBe(upkeep);
    expect(r.influenceIncome).toBe(0);
  });

  it('влияние не уходит в минус', () => {
    if (!paid) return;
    const [id] = paid;

    const r = generateCurrencies(
      input({
        currency: { credits: D(0), researchPoints: D(0), influence: D(0.0001) } as never,
        activePolicies: [id],
        dt: 10,
      }),
    );
    // Отрицательное влияние — тихая порча состояния, а не «долг».
    expect(r.currency.influence.toString()).toBe('0');
  });

  it('приход называет со всеми множителями: по нему решают, отключать ли политики (п. 165)', () => {
    const tiles = { '0,0': 'political_center_mk1' };
    const r = generateCurrencies(input({ tiles, placed: { levels: { '0,0': 5 } }, influenceMultiplier: 2, energyEfficiency: 0.5 }));
    expect(r.influenceIncome).toBeCloseTo(0.2 * 5 * 2 * 0.5, 9);
    expect(r.currency.influence.toNumber()).toBeCloseTo(r.influenceIncome, 9);
  });

  it('без активных политик содержание не списывается', () => {
    const r = generateCurrencies(
      input({ currency: { credits: D(0), researchPoints: D(0), influence: D(100) } as never }),
    );
    expect(r.currency.influence.toString()).toBe('100');
    expect(r.influenceUpkeep).toBe(0);
  });

  it('неизвестная политика в списке не ломает расчёт', () => {
    const r = generateCurrencies(
      input({
        currency: { credits: D(0), researchPoints: D(0), influence: D(50) } as never,
        activePolicies: ['нет_такой_политики'],
      }),
    );
    expect(r.currency.influence.toString()).toBe('50');
  });
});

describe('политики по зданиям доходят до валют (аудит 12.2026, п. 164)', () => {
  const multipliers = (policy: 'bitcoin_boom' | 'quantum_computing', proximityMultiplier = 1) =>
    currencyProximityMultipliers(
      [
        { id: 'bitcoin_farm_mk1', proximityMultiplier },
        { id: 'quantum_lab_mk1', proximityMultiplier },
        { id: 'research_center_mk1', proximityMultiplier },
      ],
      aggregatePolicyEffects([policy]).buildingTypeMultipliers,
    );

  it('«Биткоин-бум» удваивает фермы', () => {
    const plain = generateCurrencies(input({ tiles: farms(2) })).currency.credits;
    const boom = generateCurrencies(input({ tiles: farms(2), proximityMultipliers: multipliers('bitcoin_boom') }));
    expect(boom.currency.credits.toNumber()).toBeCloseTo(plain.mul(2).toNumber(), 9);
  });

  it('«Квантовые вычисления» удваивают квантовые лаборатории, но не исследовательский центр', () => {
    const points = (id: string, policy: boolean) =>
      generateCurrencies(
        input({ tiles: { '0,0': id }, proximityMultipliers: policy ? multipliers('quantum_computing') : {} }),
      ).currency.researchPoints.toNumber();
    expect(points('quantum_lab_mk1', true)).toBeCloseTo(points('quantum_lab_mk1', false) * 2, 9);
    expect(points('research_center_mk1', true)).toBe(points('research_center_mk1', false));
  });

  it('политика умножается на соседство, а не заменяет его', () => {
    expect(multipliers('bitcoin_boom', 1.5).bitcoin_farm_mk1).toBeCloseTo(3, 9);
  });
});

describe('чистота', () => {
  it('не мутирует переданные валюты', () => {
    const currency = { credits: D(10), researchPoints: D(20), influence: D(30) } as never;
    const r = generateCurrencies(input({ currency, tiles: farms(1) }));

    expect((currency as { credits: ReturnType<typeof D> }).credits.toString()).toBe('10');
    expect(r.currency).not.toBe(currency);
  });

  it('на пустой базе валюты не меняются', () => {
    const currency = { credits: D(5), researchPoints: D(6), influence: D(7) } as never;
    const r = generateCurrencies(input({ currency }));
    expect(r.currency.credits.toString()).toBe('5');
    expect(r.currency.researchPoints.toString()).toBe('6');
    expect(r.currency.influence.toString()).toBe('7');
  });
});
