import { describe, expect, it } from 'vitest';
import { upgradableStorages } from './storageModules';
import { MAX_BUILDING_LEVEL } from './upgradePlan';

describe('склады, которые можно улучшить (bigplan 77)', () => {
  it('только склады, не на пределе и не занятые стройкой', () => {
    const tiles = { '1,1': 'warehouse_mk1', '2,1': 'advanced_warehouse_mk1', '3,1': 'miner_mk1', '4,1': 'warehouse_mk1', '5,1': 'warehouse_mk1' };
    const tileLevels = { '4,1': MAX_BUILDING_LEVEL };
    const tileJobs = { '5,1': { type: 'upgrade' } } as never;
    expect(upgradableStorages({ tiles, tileLevels, tileJobs })).toEqual(['1,1', '2,1']);
  });
});
