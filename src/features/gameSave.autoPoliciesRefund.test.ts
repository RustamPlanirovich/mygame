/**
 * Миграция v5: возврат QP за «Квантовую Оптимизацию» (bigplan 59).
 *
 * Улучшение продавалось за 30 QP и ничего не делало: автоподбора политик в игре нет. Теперь
 * оно закрыто, и купившим нужно вернуть ровно то, что они заплатили, — не больше и не меньше.
 */
import { describe, it, expect } from 'vitest';
import { loadSavePayload, migrateSave, SAVE_VERSION } from './gameSave';
import { prestigeUpgradeCost } from '../core/constants/prestige';

const save = (prestige: Record<string, unknown>) => ({ saveVersion: 4, prestige });

describe('миграция сейва v4 -> v5: «Квантовая Оптимизация»', () => {
  it('купленная — снимается, цена возвращается в доступные QP', () => {
    const out = migrateSave(
      save({ availableQuantumPoints: 12, upgrades: { quantum_auto_policies: 1, quantum_production: 3 } }),
    );
    expect(out.prestige.upgrades).toEqual({ quantum_production: 3 });
    expect(out.prestige.availableQuantumPoints).toBe(12 + prestigeUpgradeCost('quantum_auto_policies', 0));
    expect(out.saveVersion).toBe(SAVE_VERSION);
  });

  it('не купленная — ничего не меняется', () => {
    const out = migrateSave(save({ availableQuantumPoints: 12, upgrades: { quantum_production: 3 } }));
    expect(out.prestige.upgrades).toEqual({ quantum_production: 3 });
    expect(out.prestige.availableQuantumPoints).toBe(12);
  });

  it('сейв уже v5 — повторного возврата нет', () => {
    const out = migrateSave({
      saveVersion: 5,
      prestige: { availableQuantumPoints: 12, upgrades: { quantum_auto_policies: 1 } },
    });
    expect(out.prestige.availableQuantumPoints).toBe(12);
  });

  it('сейв без раздела престижа загружается', () => {
    expect(() => loadSavePayload({ saveVersion: 4 })).not.toThrow();
  });
});
