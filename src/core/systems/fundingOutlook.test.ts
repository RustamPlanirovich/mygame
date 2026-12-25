import { beforeEach, describe, expect, it } from 'vitest';
import type Decimal from 'break_eternity.js';
import { useGameStore } from '../../features/gameStore';
import type { GameState, MegastructureFundKey, ResourceType } from '../gameTypes';
import { D } from '../math/format';
import { MEGASTRUCTURES } from '../constants/megastructures';
import { fundingLines } from './megastructureFunding';
import { linesOf, type Funds } from './funding';
import { fundingOutlook, slowestText } from './fundingOutlook';
import { REPEATABLE_RESEARCHES } from '../constants/repeatableResearch';

const initial = useGameStore.getState();
const get = () => useGameStore.getState();
const set = (patch: Partial<GameState>) => useGameStore.setState(patch);

/** Запас базы, приход и вместимость ресурса. */
const flow = (key: ResourceType, stock: number, perSecond: number, max = 1e12) =>
  set({
    resources: { ...get().resources, [key]: { ...get().resources[key], amount: D(stock), max: D(max), production: D(perSecond) } },
    grid: { ...get().grid, buffers: { ...get().grid.buffers, base: { ...get().grid.buffers.base, [key]: String(stock) } } },
  });

const outlook = (price: Funds<string>, paid: Funds<string> = {}) => fundingOutlook(linesOf(price, paid), get());
const one = (key: string, price: number, paid = 0) => outlook({ [key]: D(price) }, { [key]: D(paid) })[0];

beforeEach(() => useGameStore.setState(initial, true));

describe('когда закроется взнос', () => {
  it('срок — от остатка сверх запаса и прихода', () => {
    flow('steel', 100, 2);
    // Осталось 900, на складе 100 → копить 800 по две в секунду.
    expect(one('steel', 1000, 100)).toMatchObject({ seconds: 400, source: null, full: false });
    flow('steel', 900, 2);
    expect(one('steel', 1000, 100).seconds).toBe(0);
  });

  it('склад полон — сказано: дальше без взноса не копится', () => {
    flow('steel', 500, 2, 500);
    expect(one('steel', 1000).full).toBe(true);
    flow('steel', 499, 2, 500);
    expect(one('steel', 1000).full).toBe(false);
  });

  const station = initial.buildings.find((b) => b.production?.energy?.gt(0))!;
  /** Плавильня на поле, сырья вдоволь, место для стали — сколько скажут. */
  const smelter = (stock: number, max: number) => {
    const maker = get().buildings.find((b) => b.production?.steel)!;
    set({
      buildings: get().buildings.map((b) => (b.id === maker.id ? { ...b, count: 1 } : b)),
      grid: { ...get().grid, tiles: { '5,5': maker.id, '5,6': station.id } },
      energyEfficiency: 1,
    });
    for (const input of Object.keys(maker.consumption ?? {}) as ResourceType[]) flow(input, 1e6, 0);
    flow('steel', stock, 0, max);
    return maker;
  };

  it('склад полон, а плавильня стоит: срок — по её выпуску, а не по нулю на складе (bigplan 77)', () => {
    const maker = smelter(500, 500);
    const { perSecond, seconds, source, waits, full } = one('steel', 1000);
    expect(perSecond.toNumber()).toBeCloseTo(maker.production!.steel!.toNumber(), 5);
    expect(seconds).toBeCloseTo(500 / perSecond.toNumber(), 3);
    expect([source, waits, full]).toEqual([null, false, true]);
    expect(slowestText([one('steel', 1000)])).toContain('дольше всего — Сталь');
  });

  it('дрожь полного склада приходом не считается: ни «ещё ≈ годы», ни упрёка плавильне', () => {
    smelter(499.9, 500);
    flow('steel', 499.9, 0.00001, 500);
    const line = one('steel', 1000);
    expect(line.seconds).toBeLessThan(3600 * 24);
    expect(slowestText([line])).not.toContain('не прибывает');
  });

  it('всё, что делают, тут же съедают: срока нет, но и «не прибывает» — неправда', () => {
    const maker = smelter(500, 500);
    const eater = get().buildings.find((b) => b.consumption?.steel && !b.production?.steel)!;
    set({
      buildings: get().buildings.map((b) => (b.id === eater.id ? { ...b, count: 1, consumption: { steel: D(100) } } : b)),
      grid: { ...get().grid, tiles: { '5,5': maker.id, '5,6': station.id, '6,6': eater.id } },
    });
    const line = one('steel', 1000);
    expect(line).toMatchObject({ waits: true, seconds: null, source: null });
    expect(slowestText([line])).toBe('ждёт взноса: Сталь, склад полон');
  });

  it('не производится — называет, чем делают: открытое здание ссылкой в каталог', () => {
    flow('steel', 0, 0);
    set({ research: { ...get().research, technologies: { ...get().research.technologies, basic_processing: true } }, scenario: { ...get().scenario, unlockedAll: true } });
    const { seconds, source } = one('steel', 1000);
    expect(seconds).toBeNull();
    expect(source!.link!.target).toMatchObject({ to: 'building' });
    expect(source!.text).toContain('делает');
  });

  it('закрытое технологией — ссылка в дерево, а не в каталог, где его не поставить', () => {
    flow('computer', 0, 0);
    set({ prestige: { ...get().prestige, prestigeCount: 5 }, scenario: { ...get().scenario, unlockedAll: true } });
    const { source } = one('computer', 10);
    expect(source!.link!.target).toMatchObject({ to: 'technology' });
  });

  it('здание стоит, а прихода нет — ведёт к нему, а не строить второе', () => {
    flow('steel', 0, -1);
    set({ buildings: get().buildings.map((b) => (b.production?.steel ? { ...b, count: 1 } : b)) });
    expect(one('steel', 1000).source!.link!.target).toMatchObject({ to: 'placed' });
  });

  it('у каждой позиции каждой цены есть ответ: срок или место', () => {
    const prices: Funds<string>[] = [
      ...Object.values(MEGASTRUCTURES).map(({ id }) => Object.fromEntries(fundingLines(id).map((l) => [l.key, l.price]))),
      ...Object.values(REPEATABLE_RESEARCHES).map(({ baseCost }) =>
        Object.fromEntries(Object.entries(baseCost).map(([key, n]) => [key, D(n as number)])),
      ),
    ];
    for (const price of prices) {
      for (const line of outlook(price)) {
        if (line.seconds === null) expect(line.source?.text, line.key).toBeTruthy();
      }
    }
  });
});

describe('дольше всего', () => {
  const lines = (list: Array<[MegastructureFundKey, number]>) => outlook(Object.fromEntries(list.map(([key, n]) => [key, D(n) as Decimal])));

  it('самая долгая из тех, что прибывают', () => {
    flow('steel', 0, 1);
    flow('glass', 0, 1);
    expect(slowestText(lines([['steel', 3600 * 13], ['glass', 60]]))).toBe('дольше всего — Сталь, ≈ 13 ч');
  });

  it('то, что не прибывает вовсе, важнее любого срока', () => {
    flow('steel', 0, 1);
    flow('glass', 0, 0);
    expect(slowestText(lines([['steel', 3600 * 13], ['glass', 60]]))).toBe('не прибывает: Стекло');
  });

  it('кредиты — с продаж, базу за них не упрекают; всё есть — сказать нечего', () => {
    set({ currency: { ...get().currency, credits: D(0) } });
    expect(slowestText(lines([['credits', 100]]))).toBe('');
    flow('steel', 100, 0);
    expect(slowestText(lines([['steel', 100]]))).toBe('');
  });
});
