/**
 * Кэш вместимости складов (аудит 12.2026, п. 79).
 *
 * Таблица считалась каждым шагом. Кэшу здесь опасно одно — не заметить перемену: игрок построил
 * склад, а лимит прежний. Поэтому каждый вход проверяется отдельно и сверяется с пересчётом с нуля.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { D } from '../math/format';
import type { Building, ResourceType } from '../gameTypes';
import { setTuningOverrides } from '../tuning/tuning';
import { tuneRecord } from '../tuning/balance';
import { computeStorageCaps, createStorageCaps, type StorageCaps, type StorageCapsInput } from './storageCaps';

const base = { energy: D(500), ore: D(1000), steel: D(300) } as unknown as StorageCaps;
tuneRecord(base, { prefix: 'test.storage_caps', group: 'Тест', label: (r) => r, min: 1 });

const catalog = [
  { id: 'battery_mk1', productionMultipliers: { energy: D(250) } },
  { id: 'warehouse_mk1', productionMultipliers: { ore: D(400) } },
  { id: 'miner_mk1' },
] as unknown as Building[];

const start: StorageCapsInput = {
  buildings: catalog,
  tiles: { '1,1': 'battery_mk1', '1,2': 'warehouse_mk1', '1,3': 'miner_mk1' },
  tileLevels: { '1,2': 3 },
  capsMultiplier: D(1.5),
  energyMultiplier: 1,
};

const num = (caps: Readonly<StorageCaps>, r: string) => caps[r as ResourceType].toNumber();

afterEach(() => setTuningOverrides({}));

describe('таблица лимитов', () => {
  it('база плюс вклад складов по уровням клеток, всё на множитель', () => {
    const caps = computeStorageCaps(base, start);
    expect(num(caps, 'energy')).toBe((500 + 250) * 1.5);
    expect(num(caps, 'ore')).toBe((1000 + 400 * 3) * 1.5);
    // Склад добавляет половину базового лимита и тем ресурсам, которых нет в его паспорте.
    expect(num(caps, 'steel')).toBe((300 + 150 * 3) * 1.5);
  });

  // Клик по складу поднимал лимит сразу, а место появлялось через полминуты (bigplan 71).
  it('строящийся склад места не даёт, улучшаемый — держит прежнее', () => {
    const job = { buildingId: 'warehouse_mk1', startedAt: 0, duration: 1000 };
    const building = computeStorageCaps(base, { ...start, tileJobs: { '1,2': { ...job, kind: 'build' } } });
    expect(num(building, 'ore')).toBe(1000 * 1.5);
    const upgrading = computeStorageCaps(base, { ...start, tileJobs: { '1,2': { ...job, kind: 'upgrade', targetLevel: 4 } } });
    expect(num(upgrading, 'ore')).toBe((1000 + 400 * 3) * 1.5);
  });

  it('множитель политик — только энергии', () => {
    const caps = computeStorageCaps(base, { ...start, energyMultiplier: 2 });
    expect(num(caps, 'energy')).toBe((500 + 250) * 2 * 1.5);
    expect(num(caps, 'ore')).toBe((1000 + 400 * 3) * 1.5);
  });
});

describe('память на последний вопрос', () => {
  it('тот же вопрос на следующем шаге — та же таблица, без пересчёта', () => {
    const caps = createStorageCaps(base);
    const first = caps(start);
    // Множитель шаг считает заново: число то же, объект другой.
    for (let i = 0; i < 20; i++) expect(caps({ ...start, capsMultiplier: D(1.5) })).toBe(first);
  });

  const changes: Array<[string, Partial<StorageCapsInput>]> = [
    ['склад построен', { tiles: { ...start.tiles, '2,2': 'warehouse_mk1' } }],
    ['склад снесён', { tiles: { '1,1': 'battery_mk1' } }],
    ['уровень вырос', { tileLevels: { '1,2': 4 } }],
    ['каталог поправлен в редакторе', { buildings: [{ ...catalog[0], productionMultipliers: { energy: D(9) } }, ...catalog.slice(1)] as Building[] }],
    ['изучено хранилище', { capsMultiplier: D(1.75) }],
    ['включена политика', { energyMultiplier: 2 }],
    ['склад ещё строится', { tileJobs: { '1,2': { kind: 'build', buildingId: 'warehouse_mk1', startedAt: 0, duration: 1 } } }],
  ];
  it.each(changes)('%s — таблица новая и верная', (_name, patch) => {
    const caps = createStorageCaps(base);
    const before = caps(start);
    const next = { ...start, ...patch };
    const after = caps(next);
    expect(after).not.toBe(before);
    expect(after).toEqual(computeStorageCaps(base, next));
    expect(after).not.toEqual(before);
    // И обратно: снятая политика или отменённая правка возвращает прежние числа.
    expect(caps(start)).toEqual(before);
  });

  it('правка базовой вместимости в админке видна со следующего вопроса', () => {
    const caps = createStorageCaps(base);
    expect(num(caps(start), 'ore')).toBe((1000 + 1200) * 1.5);
    setTuningOverrides({ 'test.storage_caps.ore': 5000 });
    expect(num(caps(start), 'ore')).toBe((5000 + 1200) * 1.5);
    setTuningOverrides({});
    expect(num(caps(start), 'ore')).toBe((1000 + 1200) * 1.5);
  });
});
