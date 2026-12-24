/**
 * Плата зданий без выпуска: кто платит, сколько, как растёт доля и когда об этом говорят
 * (аудит 12.2026, п. 55).
 */

import { afterEach, describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { setTuningOverrides } from '../tuning/tuning';
import { TECHNOLOGIES } from '../constants/technologies';
import type { Building, TechnologyId } from '../gameTypes';
import { baseResearchPointsPerSecond, poweredMultipliers } from '../production/currencyRates';
import { getTunedBuildingCatalog } from '../constants/buildings';
import {
  advanceSupportShare,
  computeSupportWork,
  createSupportNoticeMemo,
  newRunSupportShare,
  nextRunSupportShare,
  stationsFor,
  supplySupport,
  supportLevel,
  supportNotice,
  supportRole,
  supportShortage,
  type SupportNoticeInput,
} from './supportUpkeep';

const catalog = getTunedBuildingCatalog();
const byId = (id: string) => catalog.find((b) => b.id === id)!;

afterEach(() => setTuningOverrides({}));

describe('роли', () => {
  it('добыча и станции — обычные, склад и лаборатория — поддержка, ферма и культура гаснут первыми', () => {
    expect(supportRole(byId('miner_mk1'))).toBe('main');
    expect(supportRole(byId('generator_mk1'))).toBe('main');
    expect(supportRole(byId('research_center_mk1'))).toBe('support');
    expect(supportRole(byId('political_center_mk1'))).toBe('support');
    expect(supportRole(byId('bitcoin_farm_mk1'))).toBe('shed');
    expect(supportRole(byId('library_mk1'))).toBe('shed');
  });

  it('боевые здания платят только в бою — на поддержку они не переводятся', () => {
    const fighting = catalog.filter((b) => b.combat || b.defense);
    expect(fighting.length).toBeGreaterThan(1);
    for (const b of fighting) expect(supportRole(b)).toBe('combat');
  });

  it('оплачивается уровень, который что-то даёт: вместимость или выпуск (п. 54)', () => {
    const warehouse = catalog.find((b) => b.productionMultipliers && Object.keys(b.productionMultipliers).length > 0)!;
    expect(supportLevel(warehouse, 5)).toBe(5);
    for (const id of ['research_center_mk1', 'quantum_lab_mk1', 'political_center_mk1', 'bitcoin_farm_mk1']) {
      expect(supportLevel(byId(id), 5)).toBe(5);
    }
    // Культуре, охлаждению и подстанции уровень не даёт ничего.
    for (const id of ['library_mk1', 'cooling_system_mk1', 'power_substation_mk1']) {
      expect(supportLevel(byId(id), 5)).toBe(1);
    }
  });
});

describe('доля', () => {
  it('старая база прибавляет 10 % за час и не зависит от длины шага', () => {
    const hour = (dt: number) => {
      let share = 0;
      for (let t = 0; t < 3600; t += dt) share = advanceSupportShare(share, dt);
      return share;
    };
    expect(hour(1)).toBeCloseTo(0.1, 6);
    expect(hour(0.5)).toBeCloseTo(hour(1), 6);
  });

  it('по умолчанию доля останавливается на половине, предел в редакторе поднимает её дальше', () => {
    expect(advanceSupportShare(0.499, 3600)).toBe(0.5);
    expect(advanceSupportShare(0.5, 3600)).toBe(0.5);
    setTuningOverrides({ 'energy.support_max_share': 1 });
    expect(advanceSupportShare(0.5, 3600)).toBeCloseTo(0.6, 9);
    expect(advanceSupportShare(0.999, 3600)).toBe(1);
  });

  it('предел 0 — аварийный рычаг: доля сразу ноль, и после возврата растёт заново', () => {
    setTuningOverrides({ 'energy.support_max_share': 0 });
    expect(advanceSupportShare(1, 0.1)).toBe(0);
    expect(newRunSupportShare()).toBe(0);
    setTuningOverrides({});
    expect(advanceSupportShare(0, 3600)).toBeCloseTo(0.1, 9);
  });

  it('новая партия начинает с нуля, перезапуск долю не сбрасывает и не поднимает', () => {
    expect(newRunSupportShare()).toBe(0);
    expect(nextRunSupportShare(0.4)).toBe(0.4);
    setTuningOverrides({ 'energy.support_start_share': 0.5 });
    expect(newRunSupportShare()).toBe(0.5);
    expect(nextRunSupportShare(0.4)).toBe(0.5);
    setTuningOverrides({ 'energy.support_max_share': 0 });
    expect(nextRunSupportShare(0.4)).toBe(0);
  });
});

describe('работа', () => {
  const work = (share: number, efficiency: number, shedEfficiency: number, disabled: Record<string, boolean> = {}) =>
    computeSupportWork({
      buildings: catalog,
      tilesByBuildingId: new Map([
        ['research_center_mk1', ['0,0', '1,0']],
        ['library_mk1', ['2,0']],
      ]),
      tileDisabled: disabled,
      tileStopped: {},
      share,
      efficiency,
      shedEfficiency,
      workOf: () => 1,
    });

  it('при нулевой доле всё как раньше: очки режет общая доля, культуру — ничего', () => {
    const r = work(0, 0.6, 0);
    expect(r.work.research_center_mk1).toBeCloseTo(0.6, 9);
    expect(r.cultureWork.library_mk1).toBe(1);
  });

  it('подключённые полностью отдают ровно оплаченное', () => {
    const r = work(1, 0.6, 0);
    expect(r.work.research_center_mk1).toBeCloseTo(0.6, 9);
    expect(r.cultureWork.library_mk1).toBe(0);
    expect(work(0.3, 1, 0).cultureWork.library_mk1).toBeCloseTo(0.7, 9);
  });

  it('лаборатория вне сети теряет выпуск по мере подключения, и таких считают', () => {
    const r = work(0.5, 1, 1, { '1,0': true });
    expect(r.offGrid).toBe(1);
    expect(r.work.research_center_mk1).toBeCloseTo(0.5 + 0.5 * 0.5, 9);
  });

  /*
   * bigplan 71: вторая библиотека ещё строилась, а культуры капало почти вдвое больше: при малой доле
   * сети стройка отнимала только эту долю. Счёт культуры идёт по числу зданий, поэтому остановленные
   * обязана убирать доля работы.
   */
  it('строящаяся и выключенная библиотека не даёт ничего при любой доле', () => {
    for (const share of [0, 0.08, 1]) {
      const r = computeSupportWork({
        buildings: catalog,
        tilesByBuildingId: new Map([['library_mk1', ['0,0', '1,0']]]),
        tileDisabled: { '1,0': true }, tileStopped: { '1,0': true },
        share, efficiency: 1, shedEfficiency: 1, workOf: () => 1,
      });
      expect(r.cultureWork.library_mk1, `доля ${share}`).toBeCloseTo(0.5, 9);
      expect(r.work.library_mk1, `доля ${share}`).toBeCloseTo(0.5, 9);
      expect(r.offGrid).toBe(0);
    }
  });

  /**
   * Доля работы и сумма ставок обязаны считать одни и те же клетки: очки — это их произведение.
   * Лаборатории 1-го и 4-го уровня; эталон — сложить клетки по одной.
   */
  it('доля × ставка = сумма по клеткам с их уровнями (п. 54)', () => {
    const tiles = { '0,0': 'research_center_mk1', '1,0': 'research_center_mk1' };
    const levels = { '0,0': 1, '1,0': 4 };
    const rp = (share: number, disabled: Record<string, boolean>, stopped: Record<string, boolean>) => {
      const { work: parts } = computeSupportWork({
        buildings: catalog,
        tilesByBuildingId: new Map([['research_center_mk1', ['0,0', '1,0']]]),
        tileDisabled: disabled,
        tileStopped: stopped,
        tileLevels: levels,
        share,
        efficiency: 1,
        shedEfficiency: 1,
        workOf: () => 1,
      });
      const mult = poweredMultipliers(undefined, parts, 1);
      return baseResearchPointsPerSecond(tiles, mult, { levels, stopped }).toNumber();
    };
    expect(rp(1, {}, {})).toBeCloseTo(0.5 * 5, 9);
    // Старшая вне сети: при полной плате остаётся младшая, при половинной — ещё половина старшей.
    expect(rp(1, { '1,0': true }, {})).toBeCloseTo(0.5, 9);
    expect(rp(0.5, { '1,0': true }, {})).toBeCloseTo(0.5 + 0.5 * 4 * 0.5, 9);
    // Старшая выключена: не печатает и не убавляет выпуск младшей.
    expect(rp(0.5, { '1,0': true }, { '1,0': true })).toBeCloseTo(0.5, 9);
    expect(rp(0, { '1,0': true }, { '1,0': true })).toBeCloseTo(0.5, 9);
    expect(rp(0.5, { '0,0': true, '1,0': true }, { '0,0': true, '1,0': true })).toBe(0);
  });
});

describe('сырьё', () => {
  const uranium = (share: number, stock: number, level = 1) => {
    let left = D(stock);
    const notes: number[] = [];
    supplySupport({
      buildings: [{ ...byId('quantum_lab_mk1'), count: 1 }],
      tilesByBuildingId: new Map([['quantum_lab_mk1', ['0,0']]]),
      tileDisabled: {},
      tileLevels: { '0,0': level },
      share,
      dtFacilities: 10,
      take: (_res, need) => {
        const taken = left.min(need);
        left = left.sub(taken);
        return taken.div(need).toNumber();
      },
      note: (_key, _id, ratio) => void notes.push(ratio),
    });
    return { used: stock - left.toNumber(), notes };
  };

  it('квантовая лаборатория берёт 0,02 урана в секунду, а не 0,5', () => {
    expect(uranium(1, 100).used).toBeCloseTo(0.2, 9);
    expect(uranium(0.5, 100).used).toBeCloseTo(0.1, 9);
    expect(uranium(0, 100).used).toBe(0);
    // Пятый уровень даёт пятикратные очки и берёт пятикратный уран (п. 54).
    expect(uranium(1, 100, 5).used).toBeCloseTo(1, 9);
  });

  it('сырья хватило на половину — работает вполсилы', () => {
    expect(uranium(1, 0.1).notes).toEqual([0.5]);
  });
});

describe('предупреждение', () => {
  const tech = {} as Record<TechnologyId, boolean>;
  const stations: Building[] = [{ ...byId('generator_mk1'), count: 1 }];
  const input = (over: Partial<SupportNoticeInput> = {}): SupportNoticeInput => ({
    dt: 20, net: D(4), supportFull: 100, share: 0, offGrid: 0, buildings: stations, technologies: tech, outputBoost: 1, ...over,
  });

  it('называет нехватку и число станций', () => {
    expect(supportShortage(D(4), 100, 0)).toBeCloseTo(46, 9);
    // Уже подключённая часть сидит в балансе и второй раз не считается.
    expect(supportShortage(D(-16), 100, 0.2)).toBeCloseTo(46, 9);
    expect(stationsFor(96, stations, tech, 2)).toEqual({ id: 'generator_mk1', name: stations[0].name, count: 48 });

    const notice = supportNotice(createSupportNoticeMemo(), input())!;
    expect(notice.message).toContain('предел 50 %');
    expect(notice.message).toContain(`46 × «${stations[0].name}»`);
  });

  it('станция на топливе советуется, только если такая уже есть', () => {
    const fuel = catalog.find((b) => b.production?.energy?.gt(5) && b.powerGridRadius && Object.keys(b.consumption ?? {}).length > 0)!;
    const all = Object.fromEntries(Object.keys(TECHNOLOGIES).map((id) => [id, true])) as Record<TechnologyId, boolean>;
    expect(stationsFor(1000, [...stations, { ...fuel, count: 0 }], all, 1)!.id).toBe('generator_mk1');
    expect(stationsFor(1000, [...stations, { ...fuel, count: 1 }], all, 1)!.id).toBe(fuel.id);
    expect(stationsFor(1000, [...stations, { ...fuel, count: 1 }], tech, 1)!.id).toBe('generator_mk1');
  });

  /*
   * bigplan 71: склад полон газа, газовая станция открыта, а панель звала ставить 29 солнечных панелей —
   * потому что газовой на базе ещё не было.
   */
  it('топливо на складе есть — советует и ещё не построенную станцию; нет топлива — не советует и построенную', () => {
    const gas = byId('gas_power_plant_mk1');
    const all = Object.fromEntries(Object.keys(TECHNOLOGIES).map((id) => [id, true])) as Record<TechnologyId, boolean>;
    const hint = (count: number, amount: number, production = 0) =>
      stationsFor(96, [...stations, { ...gas, count }], all, 1, {}, {
        natural_gas: { amount: D(amount), production: D(production) },
      })!;
    expect(hint(0, 40_000)).toMatchObject({ id: gas.id, count: 4 });
    // Четырём станциям нужно 4 газа в секунду: на полчаса — 7200.
    expect(hint(0, 5000).id).toBe('generator_mk1');
    expect(hint(0, 0, 4).id).toBe(gas.id);
    expect(hint(1, 0, -1).id).toBe('generator_mk1');
    expect(hint(1, 100).id).toBe(gas.id);
  });

  it('говорит не сразу, один раз на ступень и молчит, когда энергии хватает', () => {
    const memo = createSupportNoticeMemo();
    expect(supportNotice(memo, input({ dt: 1 }))).toBeNull();
    expect(supportNotice(memo, input())).not.toBeNull();
    for (let i = 0; i < 100; i++) expect(supportNotice(memo, input({ share: 0.05 }))).toBeNull();
    expect(supportNotice(memo, input({ share: 0.1 }))).not.toBeNull();
    expect(supportNotice(memo, input({ share: 0.11 }))).toBeNull();
    expect(supportNotice(createSupportNoticeMemo(), input({ net: D(1000) }))).toBeNull();
  });

  it('здания вне сети — тоже повод сказать, даже если энергии хватает', () => {
    const notice = supportNotice(createSupportNoticeMemo(), input({ net: D(1000), offGrid: 3 }))!;
    expect(notice.message).toContain('вне зоны энергосети: 3');
    // При пределе в половину здание без сети не останавливается — обещать остановку нельзя.
    expect(notice.message).toContain('потеряют до 50 % выпуска');
    setTuningOverrides({ 'energy.support_max_share': 1 });
    expect(supportNotice(createSupportNoticeMemo(), input({ net: D(1000), offGrid: 3 }))!.message).toContain('остановятся');
  });

  it('подключённой до предела базе после входа ничего не говорит', () => {
    const memo = createSupportNoticeMemo();
    expect(supportNotice(memo, input({ share: 0.5, net: D(-50) }))).toBeNull();
    expect(supportNotice(memo, input({ share: 0.5, net: D(-50) }))).toBeNull();
  });

  it('последняя ступень при живой игре — итог', () => {
    const memo = createSupportNoticeMemo();
    supportNotice(memo, input({ share: 0.45 }));
    const last = supportNotice(memo, input({ share: 0.5, net: D(-50) }))!;
    expect(last.title).toBe('Энергии не хватает');
    expect(last.message).toContain('платят 50 % своего расхода');
    expect(supportNotice(memo, input({ share: 0.5, net: D(-50) }))).toBeNull();
  });
});
