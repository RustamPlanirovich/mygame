/** Цена мегаструктуры и взносы (аудит 12.2026, п. 44). */
import { afterEach, describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { MEGASTRUCTURES, getMegastructureRewards, megastructureEffects } from '../constants/megastructures';
import { setTuningOverrides } from '../tuning/tuning';
import { useGameStore } from '../../features/gameStore';
import { withdrawQuestion } from './confirmTexts';
import type { MegastructureFundKey, MegastructureId } from '../gameTypes';
import {
  addFunds,
  currentMegastructure,
  fundingLines,
  fundingProgress,
  isFullyFunded,
  megastructurePrice,
  planContribution,
  splitWithdrawal,
} from './megastructureFunding';

const IDS = Object.keys(MEGASTRUCTURES) as MegastructureId[];
const plenty = () => D(1e30);
const all = (id: MegastructureId) => megastructurePrice(id);

afterEach(() => setTuningOverrides({}));

describe('цена', () => {
  it('ресурсы ÷1 000, кредиты ÷100 000, влияние ÷50, очки исследований — как были', () => {
    const price = megastructurePrice('dyson_sphere');
    expect(price.steel!.toNumber()).toBe(1_000_000);
    expect(price.space_station!.toNumber()).toBe(10);
    expect(price.credits!.toNumber()).toBe(10_000_000);
    expect(price.influence!.toNumber()).toBe(2_000);
    expect(price.researchPoints!.toNumber()).toBe(5_000_000);
  });

  it('делители правит администратор', () => {
    setTuningOverrides({ 'megastructures.price_divisor.resources': 10_000 });
    expect(megastructurePrice('dyson_sphere').steel!.toNumber()).toBe(100_000);
  });

  it('награда за постройку не больше её цены ни по одной валюте', () => {
    for (const id of IDS) {
      const price = megastructurePrice(id);
      const reward = getMegastructureRewards(id);
      for (const key of ['credits', 'researchPoints', 'influence'] as const) {
        expect(reward[key].lte(price[key]!), `${id}: ${key}`).toBe(true);
      }
    }
  });
});

describe('взнос', () => {
  it('не больше имеющегося, желаемого и недостающего', () => {
    const stock = (key: MegastructureFundKey) => (key === 'steel' ? D(300) : D(0));
    expect(planContribution('dyson_sphere', {}, stock, { steel: D(1_000), credits: D(5) })).toEqual({ steel: D(300) });
    expect(planContribution('dyson_sphere', {}, plenty, { steel: D(70) })).toEqual({ steel: D(70) });
    const nearly = { steel: D(999_990) };
    expect(planContribution('dyson_sphere', nearly, plenty, { steel: D(1_000) }).steel!.toNumber()).toBe(10);
  });

  it('отрицательный взнос не забирает внесённое', () => {
    expect(planContribution('dyson_sphere', { steel: D(100) }, plenty, { steel: D(-50) })).toEqual({});
  });

  it('частями набирается вся цена, даже дробными', () => {
    let funds = {};
    for (let i = 0; i < 1_000 && !isFullyFunded('dyson_sphere', funds); i++) {
      const want = Object.fromEntries(
        Object.entries(all('dyson_sphere')).map(([key, amount]) => [key, amount.div(7.3)]),
      );
      funds = addFunds(funds, planContribution('dyson_sphere', funds, plenty, want));
    }
    expect(isFullyFunded('dyson_sphere', funds)).toBe(true);
    expect(fundingProgress('dyson_sphere', { built: {}, constructionQueue: [], funds: { dyson_sphere: funds } })).toBe(1);
  });

  it('цену снизили — внесённое засчитано целиком и не меняется; подняли — просит разницу', () => {
    const funds = { steel: D(400_000) };
    const steel = () => fundingLines('dyson_sphere', funds).find((line) => line.key === 'steel')!;
    expect(steel().left.toNumber()).toBe(600_000);
    setTuningOverrides({ 'megastructures.price_divisor.resources': 10_000 });
    expect(steel()).toMatchObject({ share: 1 });
    expect(steel().left.toNumber()).toBe(0);
    expect(steel().paid.toNumber()).toBe(400_000);
    setTuningOverrides({ 'megastructures.price_divisor.resources': 500 });
    expect(steel().left.toNumber()).toBe(1_600_000);
  });
});

describe('возврат', () => {
  it('влезшее возвращается, остальное ждёт во взносах — в сумме ровно внесённое', () => {
    const funds = { steel: D(1_000), glass: D(50), credits: D(7) };
    const room = (key: MegastructureFundKey) => (key === 'credits' ? null : key === 'steel' ? D(400) : D(-20));
    const { back, stay } = splitWithdrawal(funds, room);
    expect(back).toEqual({ steel: D(400), credits: D(7) });
    expect(stay).toEqual({ steel: D(600), glass: D(50) });
  });

  it('вопрос называет, что вернётся, что останется и каким станет прогресс', () => {
    const state = useGameStore.getState();
    const price = all('dyson_sphere');
    const facts = {
      ...state,
      megastructures: { ...state.megastructures, funds: { dyson_sphere: { credits: price.credits!, steel: price.steel! } } },
      resources: { ...state.resources, steel: { ...state.resources.steel, max: D(400) } },
      grid: { ...state.grid, buffers: { base: {} } },
    };
    const { message, blocks } = withdrawQuestion('dyson_sphere', facts);
    expect(blocks.map((block) => block.items)).toEqual([['Кредиты 10.00M', 'Сталь 400'], ['Сталь 999.60K']]);
    const lines = fundingLines('dyson_sphere').length;
    expect(message).toContain(`вместо ${Math.floor((2 / lines) * 100)} %`);
  });
});

describe('какая мегаструктура раскрыта', () => {
  const empty = useGameStore.getState().megastructures;
  const know = (id: MegastructureId) => ({ [MEGASTRUCTURES[id].requiredTechnology]: true });

  it('из доступных — та, куда внесено больше; без взносов — первая; доступных нет — никакая', () => {
    expect(currentMegastructure(empty, () => ({}))).toBeNull();
    expect(currentMegastructure(empty, know)).toBe('dyson_sphere');
    const funds = { ring_world: { steel: D(1_000) } };
    expect(currentMegastructure({ ...empty, funds }, know)).toBe('ring_world');
    // Построенную не выбирает, даже если взносов у прочих нет.
    const built = { dyson_sphere: { completedAt: 1, buildProgress: 100, active: true } };
    expect(currentMegastructure({ ...empty, built }, know)).toBe('ring_world');
  });
});

describe('действующие эффекты (п. 69)', () => {
  const on = { completedAt: 1, buildProgress: 100, active: true };

  it('прибавки складываются: четыре мегаструктуры — ×4,3 производства и ×14 исследований', () => {
    const e = megastructureEffects(Object.fromEntries(IDS.map((id) => [id, on])));
    expect(e.production).toBeCloseTo(4.3, 9);
    expect(e.research).toBeCloseTo(14, 9);
    expect(e.energyConsumption).toBeCloseTo(0.1, 9);
    expect(e.influencePerSecond).toBe(6_000);
    expect(e.instantCaravans).toBe(true);
  });

  it('выключенная ничего не даёт', () => {
    expect(megastructureEffects({ dyson_sphere: { ...on, active: false } })).toEqual(megastructureEffects({}));
  });
});
