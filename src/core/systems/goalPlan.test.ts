/**
 * С чего начать, чтобы закрыть цель (bigplan 77): сначала то, без чего остальное не сдвинется, и ждать — только то, что
 * правда копится.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import type { DepositType, GameState, ResourceType, TechnologyId } from '../gameTypes';
import { D } from '../math/format';
import { TECHNOLOGIES } from '../constants/technologies';
import {
  blockersOf,
  buildingPlan,
  energyStep,
  firstTarget,
  pricePlan,
  productionPlan,
  storageStep,
  withFirstStep,
  type PlanStep,
} from './goalPlan';

const S = () => useGameStore.getState();
const set = (patch: (s: GameState) => Partial<GameState>) => useGameStore.setState(patch(S()));
const plain = (text: string) => text.replace(/\s/g, ' ');
const texts = (steps: readonly PlanStep[]) => steps.map((step) => plain(step.text));

type Stock = Partial<Record<ResourceType, { amount?: number; rate?: number; max?: number }>>;
const stock = (rows: Stock) =>
  set((s) => ({
    resources: {
      ...s.resources,
      ...Object.fromEntries(
        Object.entries(rows).map(([id, { amount = 0, rate = 0, max }]) => {
          const was = s.resources[id as ResourceType];
          return [id, { ...was, amount: D(amount), production: D(rate), max: max === undefined ? was.max : D(max) }];
        }),
      ),
    },
  }));
const credits = (n: number, influence = 0) => set((s) => ({ currency: { ...s.currency, credits: D(n), influence: D(influence) } }));
const learn = (...ids: TechnologyId[]) =>
  set((s) => ({ research: { ...s.research, technologies: { ...s.research.technologies, ...Object.fromEntries(ids.map((id) => [id, true])) } } }));
const tiles = (map: Record<string, string>, extra: Partial<GameState['grid']> = {}) => set((s) => ({ grid: { ...s.grid, tiles: map, ...extra } }));
const veins = (deposits: Record<string, DepositType>) => set((s) => ({ grid: { ...s.grid, deposits, depositReserves: {} } }));
/** Все разделы открыты: каталог и поручения не прячут подсказку. */
const openAll = () => set((s) => ({ scenario: { ...s.scenario, unlockedAll: true } }));

beforeEach(() => {
  S().resetGame();
  openAll();
  veins({ '1,1': 'ore', '2,1': 'carbon' });
});

describe('энергия', () => {
  it('убывает — сначала генератор, а не «подождите»', () => {
    stock({ energy: { amount: 73, rate: -0.65 } });
    expect(texts([energyStep(S())!])).toEqual(['Поставьте «Аварийный Генератор»: энергия убывает, 0.65/с']);
    expect(energyStep(S())!.target).toEqual({ to: 'building', buildingId: 'generator_mk1' });
  });

  it('считает, сколько генераторов закроют убыль, а большую — отдаёт станции', () => {
    stock({ energy: { rate: -1.5 } });
    expect(energyStep(S())!.text).toContain('Поставьте 2 × «Аварийный Генератор»');
    stock({ energy: { rate: -40 } });
    expect(energyStep(S())!.target).toEqual({ to: 'catalog', category: 'energy' });
  });

  it('генератор уже строится — ждём его, а не просим второй; копится — делать нечего', () => {
    stock({ energy: { rate: -0.65 } });
    tiles({ '0,0': 'generator_mk1' }, { tileJobs: { '0,0': { kind: 'build', buildingId: 'generator_mk1', startedAt: Date.now(), duration: 9000 } } });
    expect(energyStep(S())).toMatchObject({ kind: 'wait', target: { to: 'tile', key: '0,0' } });
    stock({ energy: { rate: 0.1 } });
    expect(energyStep(S())).toBeNull();
  });
});

describe('энергия копится еле-еле', () => {
  const plan = () => pricePlan(S(), { energy: D(200) }).map(({ kind, text, target }) => ({ kind, text: plain(text), target }));

  it('ждать девять минут не зовёт — просит генератор; развитой базе — станцию', () => {
    stock({ energy: { amount: 70, rate: 0.24, max: 1000 } });
    expect(plan()).toEqual([
      { kind: 'do', text: 'Поставьте «Аварийный Генератор»: энергии нужно ещё 130, ждать 9м 2с', target: { to: 'building', buildingId: 'generator_mk1' } },
    ]);
    stock({ energy: { amount: 0, rate: 5, max: 1e5 } });
    expect(pricePlan(S(), { energy: D(5000) })[0].target).toEqual({ to: 'catalog', category: 'energy' });
  });

  it('пара минут — просто подождать', () => {
    stock({ energy: { amount: 70, rate: 1.2, max: 1000 } });
    expect(pricePlan(S(), { energy: D(200) })).toMatchObject([{ kind: 'wait' }]);
  });
});

describe('место под запас', () => {
  it('говорит, сколько конденсаторов не хватает, и вычитает строящиеся', () => {
    stock({ energy: { amount: 500, max: 500 } });
    expect(plain(storageStep(S(), 'energy', D(640))!.text)).toBe(
      'Поставьте 3 × «Малый Конденсатор»: накопитель вмещает 500, а нужно 640',
    );
    const job = { kind: 'build' as const, buildingId: 'battery_mk1', startedAt: Date.now(), duration: 9000 };
    tiles({ '0,0': 'battery_mk1', '0,1': 'battery_mk1' }, { tileJobs: { '0,0': job, '0,1': job } });
    expect(storageStep(S(), 'energy', D(640))!.text).toMatch(/^Поставьте «Малый Конденсатор»/);
    expect(storageStep(S(), 'energy', D(600))!.kind).toBe('wait');
    expect(storageStep(S(), 'energy', D(500))).toBeNull();
  });
});

describe('цена по порядку', () => {
  it('плавильня в первой главе: генератор, сборщик углерода и только потом ожидание', () => {
    learn('basic_processing');
    credits(5000);
    stock({ energy: { amount: 73, rate: -0.65 }, ore: { amount: 100, rate: 0.5 }, carbon: {} });
    const plan = buildingPlan(S(), 'steel_smelter_mk1');
    expect(texts(plan)).toEqual([
      'Поставьте «Аварийный Генератор»: энергия убывает, 0.65/с',
      'Поставьте «Сборщик Углерода v1» на жилу «Углерод»: нужно ещё 60',
      'Подождите: Руда 20 — через 40с',
    ]);
    expect(firstTarget(plan)).toEqual({ to: 'building', buildingId: 'generator_mk1' });
    expect(firstTarget(plan.slice(1))).toEqual({ to: 'deposit', deposit: 'carbon', buildingId: 'carbon_harvester_mk1' });
  });

  it('всего хватает — плана нет; технология закрыта — сначала она', () => {
    credits(5000);
    stock({ energy: { amount: 450 }, ore: { amount: 200 }, carbon: { amount: 200 } });
    expect(buildingPlan(S(), 'steel_smelter_mk1')).toMatchObject([{ target: { to: 'technology', technologyId: 'basic_processing' } }]);
    learn('basic_processing');
    expect(buildingPlan(S(), 'steel_smelter_mk1')).toEqual([]);
  });

  it('не поместится — ждать не зовёт', () => {
    stock({ energy: { amount: 400, rate: 5, max: 500 } });
    expect(pricePlan(S(), { energy: D(531) }).map((step) => step.kind)).toEqual(['do']);
  });

  it('кредиты: готовая награда раньше рынка, рынка нет — поручения', () => {
    credits(100);
    const steps = () => pricePlan(S(), { credits: D(600) });
    expect(steps()[0]).toMatchObject({ text: expect.stringMatching(/^Выполните поручение: не хватает 500/), target: { section: 'quests' } });
    set((s) => ({ quests: { ...s.quests, activeQuests: s.quests.activeQuests.map((q, i) => ({ ...q, isActive: true, isCompleted: i === 0 })) } }));
    expect(steps()[0].text).toMatch(/^Заберите награды в «Поручениях»/);
  });

  it('товар продаёт рынок, и кредитов хватает — готовая покупка вместо завода', () => {
    set((s) => ({ prestige: { ...s.prestige, prestigeCount: 1 } }));
    learn('basic_processing');
    credits(1e6);
    stock({ steel: { amount: 2, max: 300 } });
    const [step] = pricePlan(S(), { steel: D(12) });
    expect(step).toMatchObject({ text: 'Купите недостающее: Сталь 10', target: null });
    expect(firstTarget([step])).toMatchObject({ to: 'market', tab: 'spot', good: 'steel', amount: '10' });
    credits(0);
    expect(pricePlan(S(), { steel: D(12) })[0].target).toEqual({ to: 'building', buildingId: 'steel_smelter_mk1' });
  });
});

describe('здание стоит, а не работает', () => {
  const smelter = (extra: Partial<GameState['grid']> = {}) => tiles({ '5,5': 'steel_smelter_mk1' }, extra);

  it('выключено, строится, без сырья — у каждого своё дело', () => {
    smelter({ tileDisabled: { '5,5': true } });
    expect(blockersOf(S(), 'steel_smelter_mk1')).toMatchObject([{ text: 'Включите «Плавильня: Сталь»', target: { to: 'tile', key: '5,5' } }]);
    smelter({ tileDisabled: {}, tileJobs: { '5,5': { kind: 'build', buildingId: 'steel_smelter_mk1', startedAt: Date.now(), duration: 9000 } } });
    expect(blockersOf(S(), 'steel_smelter_mk1')).toMatchObject([{ kind: 'wait' }]);
  });

  it('без углерода ведёт к его жиле, а не к плавильне', () => {
    tiles({ '5,5': 'steel_smelter_mk1', '5,6': 'generator_mk1' }, { tileJobs: {} });
    stock({ ore: { amount: 50 }, carbon: { amount: 0 } });
    expect(texts(blockersOf(S(), 'steel_smelter_mk1'))).toEqual(['Поставьте «Сборщик Углерода v1» на жилу «Углерод»']);
    stock({ ore: { amount: 50 }, carbon: { amount: 50 } });
    expect(blockersOf(S(), 'steel_smelter_mk1')).toEqual([]);
  });

  it('вне энергосети — генератор рядом', () => {
    tiles({ '5,5': 'steel_smelter_mk1' }, { tileJobs: {} });
    stock({ ore: { amount: 50 }, carbon: { amount: 50 } });
    expect(blockersOf(S(), 'steel_smelter_mk1')[0].text).toContain('стоит вне энергосети');
  });
});

describe('работающая станция с нуля', () => {
  it('перечисляет по порядку и вычёркивает сделанное', () => {
    credits(1e5);
    stock({ energy: { amount: 500 } });
    expect(texts(productionPlan(S()))).toEqual([
      'Поставьте «Аварийный Генератор»',
      'Поставьте «Авто-Майнер v1» на жилу «Руда»',
      'Поставьте «Сборщик Углерода v1» на жилу «Углерод»',
      expect.stringMatching(new RegExp(`^Изучите «${TECHNOLOGIES.basic_processing.name}»`)),
    ]);
    learn('basic_processing');
    tiles({ '1,1': 'miner_mk1', '1,2': 'generator_mk1' });
    expect(texts(productionPlan(S()))).toEqual([
      'Поставьте «Сборщик Углерода v1» на жилу «Углерод»',
      'Поставьте «Плавильня: Сталь»',
    ]);
  });
});

it('одной строкой — задание и первое дело; ожидание — своим предложением', () => {
  const act: PlanStep = { kind: 'do', text: 'Поставьте «Аварийный Генератор»', target: null };
  const wait: PlanStep = { kind: 'wait', text: 'Подождите: Руда 20 — через 40с', target: null };
  expect(withFirstStep('Поставьте плавильню', [])).toBe('Поставьте плавильню');
  expect(withFirstStep('Поставьте плавильню', [wait, act])).toBe('Поставьте плавильню. Сначала поставьте «Аварийный Генератор»');
  expect(withFirstStep('Поставьте плавильню', [wait])).toBe('Поставьте плавильню. Подождите: Руда 20 — через 40с');
  expect(firstTarget([wait])).toBeNull();
});
