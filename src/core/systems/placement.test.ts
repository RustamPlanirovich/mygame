/** Причины отказа в постройке (аудит 12.2026, п. 145). */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { depositLabel, resourceLabel } from '../i18n/label';
import { requiredDepositForBuilding } from './deposits';
import { placementRefusal, type PlacementInput } from './placement';

const input = (patch: Partial<PlacementInput> = {}): PlacementInput => ({
  kind: 'base',
  grid: { width: 10, height: 10, tiles: {}, deposits: {} },
  pos: { x: 1, y: 1 },
  basePos: { x: 5, y: 5 },
  building: { id: 'steel_smelter_mk1', name: 'Плавильня' },
  missing: {},
  blueprintOwned: true,
  cultureOpen: true,
  ...patch,
});

describe('placementRefusal', () => {
  it('ничего не мешает — null', () => {
    expect(placementRefusal(input())).toBeNull();
  });

  it('у каждой причины свои слова', () => {
    const reasons = [
      placementRefusal(input({ building: { id: 'turret_mk1', name: 'Турель' }, kind: 'platform' })),
      placementRefusal(input({ building: { id: 'defense_turret_mk1', name: 'Турель платформы' } })),
      placementRefusal(input({ pos: { x: 10, y: 1 } })),
      placementRefusal(input({ pos: { x: 5, y: 5 } })),
      placementRefusal(input({ pos: { x: 5, y: 5 }, kind: 'platform' })),
      placementRefusal(input({ grid: { width: 10, height: 10, tiles: { '1,1': 'x' } } })),
      placementRefusal(input({ blueprintOwned: false })),
      placementRefusal(input({ cultureOpen: false })),
      placementRefusal(input({ missing: { steel: D(5) } })),
    ];
    expect(reasons.every((r) => typeof r === 'string' && r.length > 0)).toBe(true);
    expect(new Set(reasons).size).toBe(reasons.length);
  });

  it('кредиты: называет сумму, складывает с ресурсами и напоминает о незабранной награде (п. 72)', () => {
    expect(placementRefusal(input({ missingCredits: D(0) }))).toBeNull();
    expect(placementRefusal(input({ missingCredits: D(-500), rewardWaiting: true }))).toBeNull();
    expect(placementRefusal(input({ missingCredits: D(700) }))).toBe('Не хватает кредитов: 700 ₡.');

    const both = placementRefusal(input({ missing: { steel: D(5) }, missingCredits: D(700), rewardWaiting: true }))!;
    expect(both).toContain(resourceLabel('steel'));
    expect(both).toContain('700 ₡');
    expect(both).toContain('Заберите награду');
    // Награда не поможет, если не хватает только ресурсов.
    expect(placementRefusal(input({ missing: { steel: D(5) }, rewardWaiting: true }))).not.toContain('награду');
  });

  it('шахте называет нужную жилу, а выработанную жилу отличает от отсутствующей', () => {
    const building = { id: 'miner_mk1', name: 'Шахта' };
    const deposit = requiredDepositForBuilding(building.id)!;
    const grid = { width: 10, height: 10, tiles: {}, deposits: { '1,1': deposit } };
    expect(placementRefusal(input({ building }))).toContain(depositLabel(deposit));
    expect(placementRefusal(input({ building, grid }))).toBeNull();
    expect(
      placementRefusal(input({ building, grid: { ...grid, depositReserves: { '1,1': { left: '0', total: '10' } } } })),
    ).toContain('выработано');
  });

  it('перечисляет недостающее русскими названиями, без сырых id', () => {
    const text = placementRefusal(input({ missing: { steel: D(5), copper: D(1500) } }))!;
    expect(text).toContain(`${resourceLabel('steel')} 5`);
    expect(text).toContain(resourceLabel('copper'));
    expect(text).not.toMatch(/steel|copper/);
  });

  it('о нехватке ресурсов молчит, пока клетка не подходит', () => {
    expect(placementRefusal(input({ missing: { steel: D(5) }, grid: { width: 10, height: 10, tiles: { '1,1': 'x' } } }))).toBe(
      'Клетка уже занята.',
    );
  });
});
