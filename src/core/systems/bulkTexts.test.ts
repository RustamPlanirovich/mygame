import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { isBuildingDisableable } from '../constants/buildingCategories';
import { D } from '../math/format';
import { bulkSkipNote, bulkUpgradeLabel, cannotStopNote } from './bulkTexts';
import { planBulkUpgrade } from './upgradePlan';

const plan = (keys: string[], credits: number, jobs: Record<string, never> = {}, tiles: Record<string, string> = {}) =>
  planBulkUpgrade(
    { tiles: { ...Object.fromEntries(keys.map((k) => [k, 'steel_smelter_mk1'])), ...tiles }, tileLevels: {}, tileJobs: jobs, depositReserves: {} },
    BUILDINGS_WITH_PROXIMITY,
    [...keys, ...Object.keys(tiles)],
    () => D(1e12),
    D(credits),
    1,
  );
const KEYS = ['1,1', '2,1', '3,1'];
const one = plan(['1,1'], 1e12).price.credits!.toNumber();

describe('слова полосы выделения', () => {
  it('хватает на всех, на часть и ни на одно', () => {
    expect(bulkUpgradeLabel(plan(KEYS, one * 3), 1)).toBe('Улучшить все +1');
    expect(bulkUpgradeLabel(plan(KEYS, one * 2.5), 1)).toBe('Улучшить 2 из 3 +1');
    expect(bulkUpgradeLabel(plan(KEYS, 0), 1)).toBe('Улучшить все +1');
  });

  it('«все» не говорит, если часть улучшать нельзя, и называет почему', () => {
    const mixed = plan(KEYS, one * 9, { '1,1': {} as never }, { '5,5': 'turret_mk1' });
    expect(bulkUpgradeLabel(mixed, 1)).toBe('Улучшить 2 +1');
    expect(bulkSkipNote(mixed)).toBe('Не улучшаются: 1 — уже в работе, 1 — уровень ничего не даёт');
    expect(bulkSkipNote(plan(KEYS, one * 9))).toBe('');
  });

  it('кого нельзя выключить, назван по имени и один раз', () => {
    const name = (id: string) => BUILDINGS_WITH_PROXIMITY.find((b) => b.id === id)!.name;
    const note = (...ids: string[]) => cannotStopNote(ids, BUILDINGS_WITH_PROXIMITY, isBuildingDisableable);
    expect(note('steel_smelter_mk1')).toBe('');
    expect(note('generator_mk1', 'generator_mk1', 'steel_smelter_mk1')).toBe(`Не выключаются: ${name('generator_mk1')}`);
    expect(note('generator_mk1', 'warehouse_mk1', 'turret_mk1')).toContain('и ещё 1 вид');
  });
});
