/**
 * Наложение правок администратора на каталог зданий (core/tuning/buildingTuning.ts).
 *
 * Что закреплено и почему это важно:
 *  - цена, выработка, потребление и текст здания меняются правкой по ключу — это и есть весь
 *    смысл редактора каталога;
 *  - ресурс в карте можно ДОБАВИТЬ правкой и УБРАТЬ нулём: нулевое потребление иначе
 *    считалось бы входом, и полоса эффективности краснела бы без причины;
 *  - здание без правок возвращается ТЕМ ЖЕ объектом: стор сверяет здания по ссылке
 *    (gameStore.retuneBuildings), и пересоздание всех 125 на каждый сдвиг ползунка
 *    перерисовывало бы всё подряд;
 *  - исходный каталог не мутируется: он общий — из него редактор берёт значения по
 *    умолчанию, и испорченный «код» уже не отличить от правки.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import Decimal from 'break_eternity.js';
import type { Building } from '../gameTypes';
import {
  applyBuildingTuning,
  buildingTuningKey,
  describeBuildingTuningKey,
  parseBuildingTuningKey,
  setBaseBuildingCatalog,
} from './buildingTuning';

const D = (v: number) => new Decimal(v);

function catalog(): Building[] {
  return [
    {
      id: 'miner_mk1',
      name: 'Авто-Майнер',
      description: 'Добывает руду',
      baseCost: { energy: D(20) },
      creditCost: D(50),
      costFactor: 1.15,
      production: { ore: D(0.6) },
      consumption: { energy: D(0.5) },
      count: 3,
    },
    {
      id: 'steel_smelter_mk1',
      name: 'Плавильня: Сталь',
      description: 'Плавит руду в сталь',
      baseCost: { energy: D(400), ore: D(60) },
      costFactor: 1.2,
      production: { steel: D(0.2) },
      consumption: { ore: D(1), carbon: D(0.5) },
      count: 1,
    },
  ];
}

let base: Building[];

beforeEach(() => {
  base = catalog();
  setBaseBuildingCatalog(base);
});

const byId = (list: Building[], id: string) => list.find((b) => b.id === id)!;

describe('ключ правки', () => {
  it('разбирает скаляр, текст, карту ресурсов и вложенный бой', () => {
    expect(parseBuildingTuningKey('building.miner_mk1.creditCost')).toEqual({
      buildingId: 'miner_mk1',
      field: 'creditCost',
      kind: 'scalar',
    });
    expect(parseBuildingTuningKey('building.miner_mk1.name')?.kind).toBe('text');
    expect(parseBuildingTuningKey('building.miner_mk1.production.ice')).toEqual({
      buildingId: 'miner_mk1',
      field: 'production',
      resource: 'ice',
      kind: 'map',
    });
    expect(parseBuildingTuningKey('building.miner_mk1.combat.dps')?.kind).toBe('nested');
    expect(parseBuildingTuningKey('building.shield_mk1.defense.shieldMaxHp')?.kind).toBe('nested');
  });

  it('чужие и испорченные ключи не разбираются', () => {
    expect(parseBuildingTuningKey('combat.wave_interval_seconds')).toBeNull();
    expect(parseBuildingTuningKey('building.miner_mk1.unknownField')).toBeNull();
    expect(parseBuildingTuningKey('building.miner_mk1.combat.nonsense')).toBeNull();
    expect(parseBuildingTuningKey('building.Miner.name')).toBeNull();
  });

  it('значение по умолчанию для редактора берётся из каталога', () => {
    const p = describeBuildingTuningKey(buildingTuningKey('miner_mk1', 'baseCost', 'energy'));
    expect(p?.default).toBe(20);
    // Ресурса в карте нет — по умолчанию ноль: это «добавить ресурс», а не ошибка.
    expect(describeBuildingTuningKey('building.miner_mk1.production.ice')?.default).toBe(0);
    expect(describeBuildingTuningKey('building.no_such_building.creditCost')).toBeNull();
  });
});

describe('applyBuildingTuning', () => {
  it('правка цены меняет цену, счётчик остаётся', () => {
    const tuned = applyBuildingTuning(base, {
      'building.miner_mk1.creditCost': 75,
      'building.miner_mk1.baseCost.energy': 35,
    });
    const miner = byId(tuned, 'miner_mk1');
    expect(miner.creditCost?.toNumber()).toBe(75);
    expect(miner.baseCost.energy?.toNumber()).toBe(35);
    expect(miner.count).toBe(3);
  });

  it('правка ресурса, которого в карте нет, добавляет его', () => {
    const tuned = applyBuildingTuning(base, { 'building.miner_mk1.production.ice': 0.25 });
    const miner = byId(tuned, 'miner_mk1');
    expect(miner.production.ice?.toNumber()).toBe(0.25);
    // Остальная выработка на месте.
    expect(miner.production.ore?.toNumber()).toBe(0.6);
  });

  it('ноль убирает ресурс из карты, а не оставляет нулевую запись', () => {
    const tuned = applyBuildingTuning(base, { 'building.steel_smelter_mk1.consumption.carbon': 0 });
    const smelter = byId(tuned, 'steel_smelter_mk1');
    expect(smelter.consumption && 'carbon' in smelter.consumption).toBe(false);
    expect(smelter.consumption?.ore?.toNumber()).toBe(1);
  });

  it('текст меняется, пустая строка правкой не считается', () => {
    const tuned = applyBuildingTuning(base, {
      'building.miner_mk1.name': 'Шахта',
      'building.miner_mk1.description': '   ',
    });
    const miner = byId(tuned, 'miner_mk1');
    expect(miner.name).toBe('Шахта');
    expect(miner.description).toBe('Добывает руду');
  });

  it('бой у здания без боя заводится целиком, недостающие поля — нулями', () => {
    const tuned = applyBuildingTuning(base, { 'building.miner_mk1.combat.dps': 4 });
    const combat = byId(tuned, 'miner_mk1').combat!;
    expect(combat.dps.toNumber()).toBe(4);
    expect(combat.energyPerSecond.toNumber()).toBe(0);
  });

  it('значение вне границ поля прижимается к ним', () => {
    const tuned = applyBuildingTuning(base, { 'building.miner_mk1.costFactor': 100 });
    expect(byId(tuned, 'miner_mk1').costFactor).toBe(10);
  });

  it('здание без правок — тот же объект', () => {
    const tuned = applyBuildingTuning(base, { 'building.miner_mk1.creditCost': 75 });
    expect(byId(tuned, 'steel_smelter_mk1')).toBe(byId(base, 'steel_smelter_mk1'));
    expect(byId(tuned, 'miner_mk1')).not.toBe(byId(base, 'miner_mk1'));
  });

  it('без правок — копия массива с теми же зданиями', () => {
    const tuned = applyBuildingTuning(base, {});
    expect(tuned).not.toBe(base);
    tuned.forEach((b, i) => expect(b).toBe(base[i]));
    // Чужие ключи зданий не касаются.
    const other = applyBuildingTuning(base, { 'combat.wave_interval_seconds': 5 });
    other.forEach((b, i) => expect(b).toBe(base[i]));
  });

  it('исходный каталог не мутируется', () => {
    const minerBefore = byId(base, 'miner_mk1');
    const smelterBefore = byId(base, 'steel_smelter_mk1');
    applyBuildingTuning(base, {
      'building.miner_mk1.creditCost': 75,
      'building.miner_mk1.baseCost.energy': 35,
      'building.miner_mk1.production.ice': 0.25,
      'building.miner_mk1.combat.dps': 4,
      'building.miner_mk1.name': 'Шахта',
      'building.steel_smelter_mk1.consumption.carbon': 0,
    });
    expect(minerBefore.creditCost?.toNumber()).toBe(50);
    expect(minerBefore.baseCost.energy?.toNumber()).toBe(20);
    expect('ice' in minerBefore.production).toBe(false);
    expect(minerBefore.combat).toBeUndefined();
    expect(minerBefore.name).toBe('Авто-Майнер');
    expect(smelterBefore.consumption?.carbon?.toNumber()).toBe(0.5);
  });
});
