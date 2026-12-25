/** «Чем поднять» в «Культуре»: совет обязан вести к зданию, которое действительно можно поставить (bigplan 73). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import { calculateHappiness, type HappinessInputs } from '../../utils/happinessCalculator';
import { CULTURE_BUILDINGS } from '../constants/cultureBuildings';
import { CULTURE_LEVELS } from '../constants/cultureLevels';
import type { GameState } from '../gameTypes';
import { D } from '../math/format';
import { setTuningOverrides } from '../tuning/tuning';
import { buildingGateOf, isBuildingOpen } from './buildingAccess';
import { CULTURE_BUILDINGS_HAPPINESS_CAP, cultureSteps, happinessChances, happinessReason, happinessTarget, nextCultureLevel, sunMissing } from './cultureAdvice';

const S = () => useGameStore.getState();
const set = (patch: (s: GameState) => Partial<GameState>) => useGameStore.setState(patch(S()));
/** Третья глава: раздел «Культура» открыт. */
const chapterThree = () => set((s) => ({ prestige: { ...s.prestige, prestigeCount: 2 } }));

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  S().resetGame();
});

describe('следующий уровень культуры', () => {
  it('прибавка — разница с нынешним уровнем, а не весь бонус', () => {
    const next = nextCultureLevel(D(1000), 2, D(10))!;
    expect(next).toMatchObject({ level: 3, happiness: CULTURE_LEVELS[2].happinessBonus - CULTURE_LEVELS[1].happinessBonus, seconds: 900 });
    expect(next.opens).toContain(CULTURE_BUILDINGS.museum_mk1.name);
  });

  it('культура не растёт — срока нет, а на последнем уровне нет и следующего', () => {
    expect(nextCultureLevel(D(0), 1, D(0))!.seconds).toBeNull();
    expect(nextCultureLevel(D(0), CULTURE_LEVELS.length, D(1))).toBeNull();
  });
});

describe('чем поднять', () => {
  it('советует только то, что есть в каталоге без замков, и оба ответа разные', () => {
    chapterThree();
    const steps = cultureSteps(S());
    expect(steps.map((s) => s.gives)).toEqual(['culture', 'happiness']);
    expect(steps[0].culturePerSecond.gt(0)).toBe(true);
    expect(steps[0].buildingId).not.toBe(steps[1].buildingId);
    const gate = buildingGateOf(S());
    for (const { buildingId } of steps) {
      expect(isBuildingOpen(S().buildings.find((b) => b.id === buildingId)!, gate), buildingId).toBe(true);
    }
  });

  it('предел счастья от зданий выбран — ставить ради счастья больше не зовёт', () => {
    chapterThree();
    const parks = CULTURE_BUILDINGS_HAPPINESS_CAP / CULTURE_BUILDINGS.park_mk1.happinessBonus;
    set((s) => ({ buildings: s.buildings.map((b) => (b.id === 'park_mk1' ? { ...b, count: parks } : b)) }));
    expect(cultureSteps(S()).map((s) => s.gives)).toEqual(['culture']);
  });
});

describe('слова к факторам счастья', () => {
  const inputs = (over: Partial<HappinessInputs>): HappinessInputs => ({
    buildings: [], cultureLevel: 1, pollutionLevel: 0, cleanEnergyShare: 0, credits: D(5000), baseValuePerSecond: D(0), isInDebt: false,
    isUnderAttack: false, recentDamage: false, enemyCount: 0, workModes: { overclock: 0, economy: 0 }, ...over,
  });

  it('предел культурных зданий в подписи — тот, что считает калькулятор', () => {
    const parks = [{ ...S().buildings.find((b) => b.id === 'park_mk1')!, count: 1000 }];
    const factor = calculateHappiness(inputs({ buildings: parks })).factors.find((f) => f.id === 'culture_buildings')!;
    expect(factor.value).toBe(CULTURE_BUILDINGS_HAPPINESS_CAP);
  });

  it('у боя, мусора и бедности — своё объяснение, у боя и мусора — ещё и куда идти', () => {
    const { factors, current } = calculateHappiness(inputs({ pollutionLevel: 50, credits: D(10), isUnderAttack: true, enemyCount: 3 }));
    const reasons = factors.map((factor) => happinessReason(factor));
    expect(reasons.map((r) => r.name)).toEqual(['Экология', 'Экономика', 'Бой у базы']);
    expect(reasons.every((r) => r.why !== '')).toBe(true);
    expect(reasons.map((r) => r.target)).toEqual([{ to: 'ecology' }, undefined, { to: 'section', section: 'combat' }]);
    expect(happinessTarget(factors)).toBe(current);
  });

  it('достаток: кредиты при работающей базе — плюс, со стоящей базой — нет (bigplan 75)', () => {
    const economy = (credits: number, value: number, isInDebt = false) =>
      calculateHappiness(inputs({ credits: D(credits), baseValuePerSecond: D(value), isInDebt })).factors.map((f) => [f.id, f.value]);
    expect(economy(99_999, 1)).toEqual([]);
    expect(economy(100_000, 1)).toEqual([['economy_stable', 5]]);
    expect(economy(1_000_000, 0.01)).toEqual([['economy_prosperity', 10]]);
    expect(economy(1e12, 0)).toEqual([]);
    expect(economy(10, 0)).toEqual([['economy_poor', -5]]);
    expect(economy(10, 1)).toEqual([]);
    expect(economy(1e6, 1, true)).toEqual([['economy_debt', -10]]);

    const { factors } = calculateHappiness(inputs({ credits: D(2e6), baseValuePerSecond: D(1) }));
    expect(happinessReason(factors[0]).why).toBe('база работает, и на счету больше 1.00M ₡');
    const stable = calculateHappiness(inputs({ credits: D(2e5), baseValuePerSecond: D(1) })).factors[0];
    expect(happinessReason(stable).why).toMatch(/больше 100.000 ₡; от 1.00M ₡ — \+10$/);
    // Выключенная ступень не подменяется пустым «+0», а уступает место предыдущей.
    setTuningOverrides({ 'culture.economy_rich_bonus': 0 });
    expect(economy(1e6, 1)).toEqual([['economy_stable', 5]]);
    setTuningOverrides({});
  });

  it('разгон и экономия идут за долей: одно здание из ста не стоит пяти очков (bigplan 76)', () => {
    const work = (overclock: number, economy: number) =>
      calculateHappiness(inputs({ workModes: { overclock, economy } })).factors.map((f) => [f.id, f.value]);
    expect(work(0, 0)).toEqual([]);
    expect(work(0.01, 0)).toEqual([['work_overclock', -0.2]]);
    expect(work(0.5, 0)).toEqual([['work_overclock', -10]]);
    expect(work(1, 0)).toEqual([['work_overclock', -20]]);
    expect(work(0, 0.01)).toEqual([['work_economy', 0.1]]);
    expect(work(0.25, 0.4)).toEqual([['work_overclock', -5], ['work_economy', 2]]);
    const { factors } = calculateHappiness(inputs({ workModes: { overclock: 0.25, economy: 0 } }));
    // Нажимается: кто именно в форсаже, видно только в «Зданиях» с отбором (bigplan 77).
    expect(happinessReason(factors[0])).toMatchObject({
      name: 'Здания в форсаже', why: '25 % шахт и заводов; если все — −20', target: { to: 'buildings', filter: 'overclock' },
    });
    // Уже все — хвост повторил бы число рядом (bigplan 77).
    const all = calculateHappiness(inputs({ workModes: { overclock: 1, economy: 0 } })).factors[0];
    expect(happinessReason(all).why).toBe('100 % шахт и заводов');
    setTuningOverrides({ 'culture.overclock_penalty': 0, 'culture.economy_mode_bonus': 0 });
    expect(work(1, 1)).toEqual([]);
    setTuningOverrides({});
  });

  it('чистая энергия — своей строкой рядом с мусором: +2 от половины, +5 от четырёх пятых', () => {
    const clean = (share: number, pollutionLevel = 0) =>
      calculateHappiness(inputs({ cleanEnergyShare: share, pollutionLevel })).factors.map((f) => [f.id, f.value]);
    expect(clean(0.5)).toEqual([]);
    expect(clean(0.57)).toEqual([['clean_energy', 2]]);
    expect(clean(0.86)).toEqual([['clean_energy', 5]]);
    expect(clean(1, 100)).toEqual([['ecology', -20], ['clean_energy', 5]]);
    const why = (share: number) => happinessReason(calculateHappiness(inputs({ cleanEnergyShare: share })).factors[0]).why;
    expect(why(0.57)).toBe('57 % энергии от солнца; больше 80 % — +5');
    expect(why(0.9)).toBe('90 % энергии от солнца');
    // Не «80 %» рядом с «больше 80 %»: доля округляется вниз (bigplan 77).
    expect(why(0.796)).toMatch(/^79 % /);
    // Зная выработку, говорим дело. Ровно 1 дал бы четыре пятых, а нужно больше них.
    const sunny = calculateHappiness(inputs({ cleanEnergyShare: 0.796 })).factors[0];
    expect(happinessReason(sunny, { output: 50, share: 0.796 }).why).toBe('79 % энергии от солнца; ещё +1.10 ⚡/с от панелей — и будет +5');
    setTuningOverrides({ 'culture.clean_energy_most_bonus': 0 });
    expect(clean(0.86)).toEqual([['clean_energy', 2]]);
    setTuningOverrides({});
  });

  it('незнакомый фактор говорит своим описанием, а не молчит', () => {
    expect(happinessReason({ id: 'festival', source: 'Праздник', category: 'events', value: 5, description: 'ещё час' }).why).toBe('ещё час');
  });
});

describe('что ещё подняло бы счастье (bigplan 77)', () => {
  const chances = (factors: ReturnType<typeof calculateHappiness>['factors'], share = 0) =>
    happinessChances(S(), factors, { output: 100, share });

  it('называет то, что ещё не работает, — с нынешним числом и порогом; работающее молчит', () => {
    set((s) => ({
      grid: { ...s.grid, tiles: { '1,1': 'miner_mk1' } },
      currency: { ...s.currency, credits: D(27_000) },
      scenario: { ...s.scenario, unlockedAll: true },
    }));
    const all = chances([]);
    expect(all.map((c) => c.id)).toEqual(['clean_energy', 'economy', 'work_economy']);
    expect(all[0].text).toBe('сейчас 0 % от солнца; ещё +100 ⚡/с от панелей — и будет +2');
    expect(all[1].text).toMatch(/^на счету 27.00K ₡, от 100.000 ₡ при работающей базе — \+5$/);
    expect(all[2].target).toEqual({ to: 'placed', buildingId: 'miner_mk1' });
    const active = ['clean_energy', 'economy_stable', 'work_economy'].map((id) => ({ id, source: '', category: 'economy' as const, value: 1, description: '' }));
    expect(chances(active)).toEqual([]);
  });

  it('добавленного ровно хватает, чтобы перейти порог', () => {
    for (const [output, share, from] of [[100, 0.2, 0.5], [50, 0.796, 0.8]]) {
      const more = sunMissing({ output, share }, from)!;
      expect((output * share + more) / (output + more)).toBeCloseTo(from, 10);
    }
    expect(sunMissing({ output: 100, share: 0.9 }, 0.5)).toBe(0);
    expect(sunMissing({ output: 100, share: 0.9 }, 1)).toBeNull();
  });
});
