/**
 * Подсказка цепочки для списка производства (bigplan.md, пункт 37).
 *
 * Главное, что проверяем — завершаемость и порядок. Цикл в данных настоящий: сталь нужна на
 * постройку зданий, которые сами стоят в цепочке стали, и обход без пометки посещённых не
 * закончился бы никогда. Порядок «от сырья к цели» — это и есть смысл подсказки: чек-лист
 * выполняют сверху вниз.
 */

import { describe, expect, it } from 'vitest';
import Decimal from 'break_eternity.js';
import type { Building } from '../gameTypes';
import {
  buildingInputs,
  explainRequirements,
  pickProducer,
  producersOf,
  rankProducers,
  suggestChain,
} from './planChain';

const D = (n: number) => new Decimal(n);

/** Минимальное здание: в тестах важны только производство, вход, стоимость и count. */
function building(partial: Partial<Building> & { id: string }): Building {
  return {
    name: partial.id,
    description: '',
    baseCost: {},
    costFactor: 1.15,
    production: {},
    count: 0,
    ...partial,
  } as Building;
}

/** Каталог-игрушка: руда и углерод → сталь → микросхема. Плюс генератор и второй тир майнера. */
const CATALOG: Building[] = [
  building({ id: 'generator_mk1', name: 'Генератор', production: { energy: D(1) }, baseCost: { energy: D(5) }, creditCost: D(50) }),
  building({ id: 'miner_mk1', name: 'Майнер v1', production: { ore: D(0.6) }, baseCost: { energy: D(100) }, creditCost: D(250) }),
  building({ id: 'miner_mk2', name: 'Майнер v2', production: { ore: D(2) }, baseCost: { energy: D(400), steel: D(20) }, creditCost: D(2500) }),
  building({ id: 'carbon_mk1', name: 'Сборщик углерода', production: { carbon: D(0.3) }, baseCost: { energy: D(140) }, creditCost: D(320) }),
  building({
    id: 'smelter_mk1',
    name: 'Плавильня',
    production: { steel: D(0.4) },
    consumption: { energy: D(1.2), ore: D(0.8), carbon: D(0.4) },
    baseCost: { energy: D(400), ore: D(120), carbon: D(60) },
    creditCost: D(800),
  }),
  building({
    id: 'chip_fab_mk1',
    name: 'Фабрика микросхем',
    production: { integrated_circuit: D(0.1) },
    consumption: { steel: D(0.5), semiconductors: D(0.2) },
    baseCost: { steel: D(80) },
    creditCost: D(4000),
  }),
];

describe('buildingInputs', () => {
  it('собирает и постоянный вход, и материалы на постройку, без дублей', () => {
    const smelter = CATALOG.find((b) => b.id === 'smelter_mk1')!;
    expect(buildingInputs(smelter)).toEqual(['ore', 'carbon']);
  });

  it('энергию не считает входом: иначе генератор приписывался бы к каждому уровню', () => {
    const miner = CATALOG.find((b) => b.id === 'miner_mk1')!;
    expect(buildingInputs(miner)).toEqual([]);
  });
});

describe('producersOf', () => {
  it('находит все тиры производителя', () => {
    expect(producersOf('ore', CATALOG).map((b) => b.id)).toEqual(['miner_mk1', 'miner_mk2']);
  });

  it('для сырья без производителя возвращает пусто — выдумывать здание нельзя', () => {
    expect(producersOf('semiconductors', CATALOG)).toEqual([]);
  });
});

describe('pickProducer', () => {
  it('при прочих равных берёт более дешёвый тир', () => {
    expect(pickProducer('ore', CATALOG)?.id).toBe('miner_mk1');
  });

  it('уже построенный тир предпочитает дешёвому: игрок пользуется именно им', () => {
    const withBuiltMk2 = CATALOG.map((b) => (b.id === 'miner_mk2' ? { ...b, count: 4 } : b));
    expect(pickProducer('ore', withBuiltMk2)?.id).toBe('miner_mk2');
  });

  it('заблокированный технологией уступает доступному, даже если тот дороже', () => {
    /*
     * Идентификаторы здесь настоящие: `miner_mk1` открывает стартовая технология basic_mining,
     * а `miner_mk2` в дереве технологий не упомянут вовсе — значит доступен всегда
     * (isBuildingUnlocked считает негейченные здания открытыми). С пустым набором технологий
     * подсказка обязана предложить mk2, хотя он в десять раз дороже: пункт «построй то, что
     * нельзя построить» бесполезен.
     */
    const noTech = {} as Record<string, boolean>;
    expect(pickProducer('ore', CATALOG, noTech)?.id).toBe('miner_mk2');

    // Технология исследована — снова выигрывает дешёвый тир.
    expect(pickProducer('ore', CATALOG, { basic_mining: true } as Record<string, boolean>)?.id).toBe(
      'miner_mk1',
    );
  });
});

describe('suggestChain', () => {
  it('разворачивает ресурс в цепочку от сырья к цели', () => {
    const chain = suggestChain({ kind: 'resource', refId: 'steel' }, CATALOG);
    expect(chain.map((s) => s.refId)).toEqual(['miner_mk1', 'carbon_mk1', 'smelter_mk1']);
    // Плавильня — цель, поэтому глубина 0, а добыча под неё лежит глубже.
    expect(chain.at(-1)).toMatchObject({ refId: 'smelter_mk1', depth: 0, producesFor: 'steel' });
    expect(chain[0].depth).toBe(1);
  });

  it('для цели-здания первым пунктом идёт само здание, а его вход — глубже', () => {
    const chain = suggestChain({ kind: 'building', refId: 'chip_fab_mk1' }, CATALOG);
    expect(chain.at(-1)).toMatchObject({ refId: 'chip_fab_mk1', depth: 0, producesFor: null });
    expect(chain.map((s) => s.refId)).toContain('smelter_mk1');
    // Полупроводники в этом каталоге никто не производит — пункта для них нет и быть не должно.
    expect(chain.map((s) => s.refId)).not.toContain('semiconductors');
  });

  it('не зацикливается на взаимной зависимости сталь ↔ майнер v2', () => {
    // miner_mk2 стоит сталь, а сталь делают из руды, которую даёт miner_mk2.
    const onlyMk2 = CATALOG.filter((b) => b.id !== 'miner_mk1');
    const chain = suggestChain({ kind: 'resource', refId: 'steel' }, onlyMk2);
    const ids = chain.map((s) => s.refId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('smelter_mk1');
    expect(ids).toContain('miner_mk2');
  });

  it('показывает, сколько таких зданий уже стоит', () => {
    const withBuilt = CATALOG.map((b) => (b.id === 'miner_mk1' ? { ...b, count: 3 } : b));
    const chain = suggestChain({ kind: 'resource', refId: 'steel' }, withBuilt);
    expect(chain.find((s) => s.refId === 'miner_mk1')?.built).toBe(3);
    expect(chain.find((s) => s.refId === 'smelter_mk1')?.built).toBe(0);
  });

  it('уважает потолок глубины и размера', () => {
    const shallow = suggestChain({ kind: 'resource', refId: 'integrated_circuit' }, CATALOG, { maxDepth: 1 });
    expect(shallow.every((s) => s.depth <= 1)).toBe(true);

    const limited = suggestChain({ kind: 'resource', refId: 'integrated_circuit' }, CATALOG, { maxItems: 2 });
    expect(limited).toHaveLength(2);
  });

  it('пустой результат на неизвестную цель и на энергию', () => {
    expect(suggestChain({ kind: 'building', refId: 'нет_такого' }, CATALOG)).toEqual([]);
    expect(suggestChain({ kind: 'resource', refId: 'нет_такого' }, CATALOG)).toEqual([]);
    // Энергия исключена сознательно: её потребляет всё, и подсказка вырождалась бы в генератор.
    expect(suggestChain({ kind: 'resource', refId: 'energy' }, CATALOG)).toEqual([]);
  });
});

/*
 * Расшифровка пункта «что нужно» — ответ на жалобу «Пластик 0/100 — и что с этим делать?».
 * Каталог повторяет настоящую цепочку пластика; id зданий настоящие, потому что от них зависят
 * технология (advanced_processing, oil_drilling, automation) и жила (oil_well_mk1 → нефть).
 */
const PLASTIC_CATALOG: Building[] = [
  building({
    id: 'oil_well_mk1',
    name: 'Нефтяная вышка',
    production: { oil: D(0.4) },
    consumption: { energy: D(1) },
    baseCost: { energy: D(300), steel: D(40) },
    creditCost: D(900),
  }),
  building({
    id: 'oil_refinery_mk1',
    name: 'Нефтезавод',
    production: { gasoline: D(0.35), plastic: D(0.2) },
    consumption: { energy: D(2), oil: D(0.5) },
    baseCost: { energy: D(600), steel: D(50), glass: D(30) },
    creditCost: D(1800),
  }),
  building({
    id: 'recycler_mk1',
    name: 'Переработчик мусора',
    production: { ore: D(2), plastic: D(0.5) },
    baseCost: { steel: D(300), computer: D(80) },
    energyConsumption: D(15),
    creditCost: D(12000),
  }),
  building({ id: 'plastic_press_a', name: 'Пресс А', production: { plastic: D(1) }, creditCost: D(20000) }),
  building({ id: 'plastic_press_b', name: 'Пресс Б', production: { plastic: D(1) }, creditCost: D(30000) }),
  building({ id: 'smelter_mk1', name: 'Плавильня', production: { steel: D(0.4) }, creditCost: D(800) }),
];

describe('rankProducers', () => {
  it('ставит лучший тир первым, а pickProducer берёт именно его', () => {
    const ranked = rankProducers('plastic', PLASTIC_CATALOG).map((b) => b.id);
    expect(ranked).toEqual(['oil_refinery_mk1', 'recycler_mk1', 'plastic_press_a', 'plastic_press_b']);
    expect(pickProducer('plastic', PLASTIC_CATALOG)?.id).toBe(ranked[0]);
  });

  it('не переставляет каталог игры на месте', () => {
    const before = PLASTIC_CATALOG.map((b) => b.id);
    rankProducers('plastic', PLASTIC_CATALOG);
    expect(PLASTIC_CATALOG.map((b) => b.id)).toEqual(before);
  });
});

describe('explainRequirements', () => {
  it('пластик: какие здания его делают и что нужно лучшему из них', () => {
    const req = explainRequirements({ kind: 'resource', refId: 'plastic' }, PLASTIC_CATALOG, { maxProducers: 2 });
    expect(req?.build.map((b) => b.label)).toEqual(['Нефтезавод', 'Переработчик мусора']);
    // Четыре производителя, показано два — остальные числом, строкой «и ещё 2».
    expect(req?.moreProducers).toBe(2);
    expect(req?.inputsFor?.refId).toBe('oil_refinery_mk1');

    // Нефть — вход в работе, сталь и стекло — на постройку. Энергии среди них нет.
    expect(req?.inputs.map((i) => i.resource)).toEqual(['oil', 'steel', 'glass']);
    const oil = req!.inputs[0];
    expect(oil.perSecond?.toNumber()).toBe(0.5);
    expect(oil.toBuild).toBeNull();
    const steel = req!.inputs[1];
    expect(steel.perSecond).toBeNull();
    expect(steel.toBuild?.toNumber()).toBe(50);
  });

  it('энергию выносит отдельной строкой: и в работе, и на постройку', () => {
    const req = explainRequirements({ kind: 'resource', refId: 'plastic' }, PLASTIC_CATALOG);
    expect(req?.energy?.perSecond?.toNumber()).toBe(2);
    expect(req?.energy?.toBuild?.toNumber()).toBe(600);
  });

  it('пассивное потребление энергии тоже считается «энергией в работе»', () => {
    const req = explainRequirements({ kind: 'building', refId: 'recycler_mk1' }, PLASTIC_CATALOG);
    expect(req?.energy?.perSecond?.toNumber()).toBe(15);
    expect(req?.energy?.toBuild).toBeNull();
  });

  it('показывает, сколько уже стоит, и цену следующего здания, а не первого', () => {
    const built = PLASTIC_CATALOG.map((b) => (b.id === 'oil_refinery_mk1' ? { ...b, count: 2 } : b));
    const req = explainRequirements({ kind: 'resource', refId: 'plastic' }, built);
    expect(req?.build[0]).toMatchObject({ refId: 'oil_refinery_mk1', built: 2 });
    // baseCost × costFactor^count: 50 × 1,15² — цена третьего, а не первого нефтезавода.
    expect(req?.inputs.find((i) => i.resource === 'steel')?.toBuild?.toNumber()).toBeCloseTo(50 * 1.15 ** 2, 6);
  });

  it('цену берёт у вызывающего, если он её передал — показанная и списанная цены совпадают', () => {
    const req = explainRequirements({ kind: 'resource', refId: 'plastic' }, PLASTIC_CATALOG, {
      costOf: () => ({ steel: D(7) }),
    });
    expect(req?.inputs.find((i) => i.resource === 'steel')?.toBuild?.toNumber()).toBe(7);
    // Стекла в «цене» вызывающего нет — значит, на постройку его не нужно.
    expect(req?.inputs.find((i) => i.resource === 'glass')?.toBuild).toBeNull();
  });

  it('называет технологию, которой не хватает, и молчит, когда она есть', () => {
    const refinery = { kind: 'building', refId: 'oil_refinery_mk1' } as const;
    const noTech = {} as Record<string, boolean>;
    const locked = explainRequirements(refinery, PLASTIC_CATALOG, { unlockedTech: noTech });
    expect(locked?.build[0]).toMatchObject({ refId: 'oil_refinery_mk1', lockedBy: 'advanced_processing' });

    const open = explainRequirements(refinery, PLASTIC_CATALOG, {
      unlockedTech: { advanced_processing: true } as Record<string, boolean>,
    });
    expect(open?.build[0].lockedBy).toBeNull();

    // Для ресурса закрытый производитель уступает первое место открытому (как в pickProducer):
    // вход расписывается для того, что игрок может построить прямо сейчас.
    const plastic = explainRequirements({ kind: 'resource', refId: 'plastic' }, PLASTIC_CATALOG, { unlockedTech: noTech });
    expect(plastic?.inputsFor).toMatchObject({ refId: 'plastic_press_a', lockedBy: null });
  });

  it('добытчику называет жилу и говорит, если её нет на этой карте', () => {
    const req = explainRequirements({ kind: 'resource', refId: 'oil' }, PLASTIC_CATALOG);
    expect(req?.build[0]).toMatchObject({ refId: 'oil_well_mk1', deposit: 'oil', depositAbsent: false });

    const absent = explainRequirements({ kind: 'resource', refId: 'oil' }, PLASTIC_CATALOG, { absentDeposits: ['oil'] });
    expect(absent?.build[0].depositAbsent).toBe(true);

    // У перерабатывающего здания жилы нет, и «нет на карте» к нему не относится.
    const refinery = explainRequirements({ kind: 'building', refId: 'oil_refinery_mk1' }, PLASTIC_CATALOG, {
      absentDeposits: ['oil'],
    });
    expect(refinery?.build[0]).toMatchObject({ deposit: null, depositAbsent: false });
  });

  it('помечает вход, который не делает ни одно здание, — подплан по нему ответит «только биржа»', () => {
    const req = explainRequirements({ kind: 'building', refId: 'recycler_mk1' }, PLASTIC_CATALOG);
    expect(req?.inputs.map((i) => [i.resource, i.producible])).toEqual([
      ['steel', true],
      ['computer', false],
    ]);
  });

  it('для пункта-здания «построить» — оно само, без «и ещё»', () => {
    const req = explainRequirements({ kind: 'building', refId: 'oil_well_mk1' }, PLASTIC_CATALOG);
    expect(req?.build.map((b) => b.refId)).toEqual(['oil_well_mk1']);
    expect(req?.moreProducers).toBe(0);
    expect(req?.inputs.map((i) => i.resource)).toEqual(['steel']);
  });

  it('ресурс без производителя: пустое «построить», а не выдуманное здание', () => {
    const req = explainRequirements({ kind: 'resource', refId: 'computer' }, PLASTIC_CATALOG);
    expect(req).toEqual({ build: [], moreProducers: 0, inputsFor: null, inputs: [], energy: null, credits: null });
  });

  it('неизвестная цель и энергия — null', () => {
    expect(explainRequirements({ kind: 'building', refId: 'нет_такого' }, PLASTIC_CATALOG)).toBeNull();
    expect(explainRequirements({ kind: 'resource', refId: 'energy' }, PLASTIC_CATALOG)).toBeNull();
  });
});
