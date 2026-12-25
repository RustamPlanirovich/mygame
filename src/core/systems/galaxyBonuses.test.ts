/**
 * Бонусы процедурных галактик: убывающая отдача, предел, подписи (bigplan 73).
 *
 * Генератор и таблица действий проверяются друг о друга: новый вид бонуса без множителя уронит этот файл.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { ProceduralGalaxy, SpecialGalaxyFeature } from '../gameTypes';
import { generateGalaxy, getDiscoveryCost } from '../../utils/galaxyGenerator';
import { setTuningOverrides } from '../tuning/tuning';
import {
  GALAXY_BONUS_KINDS,
  galaxyBonusKind,
  galaxyBonusReport,
  galaxyEffectsOf,
  specialFeatureText,
  withCap,
  type GalaxyEffects,
} from './galaxyBonuses';

const galaxy = (galaxyNumber: number, over: {
  bonus?: string;
  resources?: ProceduralGalaxy['generated']['resourceModifiers'];
  feature?: SpecialGalaxyFeature;
  discovered?: boolean;
} = {}): ProceduralGalaxy => ({
  seed: 1,
  galaxyNumber,
  generated: { name: 'Узел Сигма', resourceModifiers: over.resources ?? {}, difficulty: 2, specialFeature: over.feature ?? null },
  discovered: over.discovered ?? true,
  completed: false,
  rewards: { uniqueBonus: over.bonus },
});
const many = (count: number, over: Parameters<typeof galaxy>[1]) => Array.from({ length: count }, (_, i) => galaxy(8 + i, over));
const NEUTRAL = galaxyEffectsOf([]);

afterEach(() => setTuningOverrides({}));

describe('что даёт галактика', () => {
  const FIELD: Record<(typeof GALAXY_BONUS_KINDS)[number], Exclude<keyof GalaxyEffects, 'byResource'>> = {
    production: 'production',
    research: 'research',
    energy_saving: 'energyConsumption',
    fleet: 'fleet',
    platforms: 'platforms',
    quantum_points: 'quantumPoints',
    upgrade_cost: 'upgradeCost',
    storage: 'storage',
  };

  it.each(GALAXY_BONUS_KINDS)('%s меняет ровно один множитель', (kind) => {
    const effects = galaxyEffectsOf([galaxy(8, { bonus: kind })]);
    const changed = Object.keys(FIELD).filter((k) => effects[FIELD[k as keyof typeof FIELD]] !== NEUTRAL[FIELD[k as keyof typeof FIELD]]);
    expect(changed).toEqual([kind]);
    expect(effects.byResource).toEqual({});
    // Удешевляющий бонус — множитель меньше единицы, остальные — больше.
    const lowers = kind === 'energy_saving' || kind === 'upgrade_cost';
    expect(effects[FIELD[kind]] < 1).toBe(lowers);
  });

  it('всё, что выдаёт генератор, действует: ни штрафов, ни бонусов без дела', () => {
    for (let seed = 1; seed <= 40; seed++) {
      for (const number of [8, 20, 60, 200]) {
        const made = { ...generateGalaxy(seed, number), discovered: true };
        expect(galaxyBonusKind(made.rewards.uniqueBonus), `${seed}/${number}`).not.toBeNull();
        const mods = Object.values(made.generated.resourceModifiers);
        expect(mods.length).toBeGreaterThan(0);
        expect(Math.min(...mods), `${seed}/${number}`).toBeGreaterThan(1);
      }
    }
  });

  it('неисследованная не даёт ничего', () => {
    const closed = [galaxy(8, { bonus: 'production', resources: { steel: 1.5 }, feature: 'quasar', discovered: false })];
    expect(galaxyEffectsOf(closed)).toEqual(NEUTRAL);
    expect(galaxyBonusReport(closed).contributions.size).toBe(0);
  });

  it('особенность делает то, что о ней написано', () => {
    const gives = (feature: SpecialGalaxyFeature) => Object.keys(galaxyEffectsOf([galaxy(8, { feature })]).byResource).sort();
    expect(gives('black_hole')).toEqual(['dark_matter']);
    expect(gives('nebula')).toEqual(['energy', 'natural_gas']);
    expect(gives('quasar')).toEqual(['energy']);
    expect(gives('ruins')).toEqual([]);
    expect(specialFeatureText('nebula')).toContain('Энергия');
    expect(specialFeatureText('ruins')).toContain('артефакт');
    // Выключенное в редакторе не обещается.
    setTuningOverrides({ 'galaxies.procedural.feature.quasar_energy': 0 });
    expect(specialFeatureText('quasar')).not.toContain('Энергия');
  });
});

describe('галактики, открытые до правки', () => {
  it.each([
    ['Общее производство +5%', 'production'],
    ['Global Production +5%', 'production'],
    ['Скорость исследований +10%', 'research'],
    ['Energy Efficiency +8%', 'energy_saving'],
    ['Боевая мощь кораблей +15%', 'fleet'],
    ['Platform Defense +12%', 'platforms'],
    ['Прирост квантовых очков +20%', 'quantum_points'],
    ['Building Upgrade Cost -10%', 'upgrade_cost'],
    ['Ёмкость складов +25%', 'storage'],
  ])('«%s» узнаётся', (saved, kind) => {
    expect(galaxyBonusKind(saved)).toBe(kind);
    expect(galaxyEffectsOf([galaxy(8, { bonus: saved })])).toEqual(galaxyEffectsOf([galaxy(8, { bonus: kind })]));
  });

  it('штраф прежнего генератора не действует и не показывается', () => {
    const report = galaxyBonusReport([galaxy(8, { resources: { steel: 1.4, carbon: 0.75 } })]);
    expect(Object.keys(report.effects.byResource)).toEqual(['steel']);
    expect(report.contributions.get(8)!.map((l) => l.key)).toEqual(['resource:steel']);
  });

  it('незнакомая строка и битые числа ничего не ломают', () => {
    expect(galaxyBonusKind('bonus')).toBeNull();
    expect(galaxyEffectsOf([galaxy(8, { bonus: 'toString', resources: { steel: NaN, ore: Infinity } })])).toEqual(NEUTRAL);
  });
});

describe('убывающая отдача и предел', () => {
  it('каждая следующая прибавляет больше нуля и меньше предыдущей, предел не превышен', () => {
    const list = many(300, { bonus: 'production', resources: { steel: 1.5 } });
    const { contributions, totals, effects } = galaxyBonusReport(list);
    for (const key of ['production', 'resource:steel']) {
      const gains = list.map((g) => contributions.get(g.galaxyNumber)!.find((l) => l.key === key)!.share);
      for (let i = 1; i < gains.length; i++) {
        expect(gains[i]).toBeGreaterThan(0);
        expect(gains[i]).toBeLessThan(gains[i - 1]);
      }
      const total = totals.find((t) => t.key === key)!;
      // Вклады на карточках складываются ровно в итог.
      expect(gains.reduce((a, b) => a + b, 0)).toBeCloseTo(total.share, 9);
      expect(total.share).toBeLessThan(total.cap);
    }
    expect(effects.production).toBeLessThan(1.5);
    expect(effects.byResource.steel).toBeLessThan(2);
  });

  it('новая галактика не меняет чисел на карточках открытых раньше', () => {
    const five = many(5, { bonus: 'research' });
    const six = many(6, { bonus: 'research' });
    const before = galaxyBonusReport(five).contributions;
    const after = galaxyBonusReport(six).contributions;
    for (const g of five) expect(after.get(g.galaxyNumber)).toEqual(before.get(g.galaxyNumber));
  });

  it('первая даёт почти паспортное число, предел правится в редакторе и выключает бонус нулём', () => {
    const one = [galaxy(8, { bonus: 'storage' })];
    expect(galaxyEffectsOf(one).storage).toBeCloseTo(1.2, 9); // 25% из 100%: 0,25 / 1,25
    setTuningOverrides({ 'galaxies.procedural.cap.storage': 0.25 });
    expect(galaxyEffectsOf(one).storage).toBeCloseTo(1.125, 9);
    setTuningOverrides({ 'galaxies.procedural.cap.storage': 0 });
    expect(galaxyBonusReport(one).effects).toEqual(NEUTRAL);
    expect(galaxyBonusReport(one).totals).toEqual([]);
  });

  it('withCap не выходит за предел ни при каких числах', () => {
    expect(withCap(1e30, 0.5)).toBeLessThanOrEqual(0.5);
    expect(withCap(Infinity, 0.5)).toBe(0.5);
    expect(withCap(-1, 0.5)).toBe(0);
    expect(withCap(1, 0)).toBe(0);
  });

  it('скидка на улучшения не дотягивает до доли возврата: продать уровень дороже покупки нельзя', () => {
    setTuningOverrides({ 'galaxies.procedural.cap.upgrade_cost': 0.9, 'galaxies.procedural.value.upgrade_cost': 1 });
    expect(galaxyEffectsOf(many(500, { bonus: 'upgrade_cost' })).upgradeCost).toBeGreaterThan(0.5);
  });
});

describe('что видит игрок', () => {
  it('вклад и итог с пределом — по-русски, со знаком', () => {
    const { contributions, totals } = galaxyBonusReport([
      galaxy(8, { bonus: 'energy_saving', resources: { steel: 1.5 } }),
      galaxy(9, { bonus: 'production', resources: { steel: 1.5 } }),
    ]);
    expect(contributions.get(8)!.map((l) => l.text)).toEqual(['Расход энергии: −6,9%', 'Сталь: +33,3%']);
    expect(totals.map((t) => `${t.label} ${t.progress}`)).toEqual([
      'Производство базы +4,5% (предел 50%)',
      'Расход энергии −6,9% (предел 50%)',
      'Сталь +50% (предел 100%)',
    ]);
  });

  it('малая прибавка не выглядит нулём', () => {
    const list = many(400, { bonus: 'production' });
    expect(galaxyBonusReport(list).contributions.get(407)![0].text).toBe('Производство базы: меньше 0,1%');
  });
});

describe('цена против пользы', () => {
  it('десять первых — несколько часов дохода третьего вознесения, двадцать пятая — уже дни', () => {
    const hours = (n: number) => getDiscoveryCost(n) / 5_000 / 3600;
    const firstTen = Array.from({ length: 10 }, (_, i) => hours(8 + i)).reduce((a, b) => a + b, 0);
    expect(firstTen).toBeGreaterThan(2);
    expect(firstTen).toBeLessThan(12);
    expect(hours(8 + 24)).toBeGreaterThan(48);
  });

  it('цена и её рост — в редакторе', () => {
    setTuningOverrides({ 'galaxies.procedural.cost_base': 2e6, 'galaxies.procedural.cost_growth': 2 });
    expect(getDiscoveryCost(10)).toBe(8e6);
    expect(getDiscoveryCost(10, 0.5)).toBe(4e6);
  });
});
