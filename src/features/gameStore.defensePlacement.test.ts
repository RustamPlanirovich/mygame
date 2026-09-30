/**
 * Оборона ставится только туда, где её считает бой (bigplan 52).
 *
 * Раньше «Защитную турель» платформы можно было поставить на базу: она стояла, тянула
 * энергию и не стреляла ни разу — бой базы считает только turret_mk1 и shield_mk1. Здесь —
 * сценарий на настоящем сторе: выбрать такое здание на базе нельзя, игроку объясняют почему,
 * а постройка в обход выбора тоже не проходит.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from './gameStore';
import { D } from '../core/math/format';
import type { ResourceType } from '../core/gameTypes';

const S = () => useGameStore.getState();
const TILE = { x: 0, y: 0 };
const key = `${TILE.x},${TILE.y}`;

function fundBase() {
  useGameStore.setState((s) => {
    const buffers = { ...s.grid.buffers, base: { ...(s.grid.buffers.base ?? {}) } };
    const resources = { ...s.resources };
    // Не по вместимости, а с запасом: у бронепластин во входах хром и титан, которых на
    // свежей базе нет, — без этого «не ставится» проверялось бы нехваткой ресурсов.
    for (const res of Object.keys(resources) as ResourceType[]) {
      buffers.base[res] = '1e12';
      resources[res] = { ...resources[res], amount: D('1e12') };
    }
    return {
      grid: { ...s.grid, buffers },
      resources,
      currency: { ...s.currency, credits: D('1000000000') },
    };
  });
}

beforeEach(() => {
  S().resetGame();
  fundBase();
});

describe('оборона платформы на базе', () => {
  it('не выбирается, а игроку говорят почему', () => {
    const before = S().galaxies.notifications.length;
    S().selectBuild('defense_turret_mk1');
    expect(S().grid.selectedBuildId).toBeNull();
    expect(S().galaxies.notifications.length).toBe(before + 1);
    expect(S().galaxies.notifications[0].title).toBe('Здесь не работает');
  });

  it('не ставится и в обход выбора', () => {
    useGameStore.setState((s) => ({ grid: { ...s.grid, selectedBuildId: 'armor_plating_mk1' } }));
    S().placeSelectedBuildAt(TILE);
    expect(S().grid.tiles[key]).toBeUndefined();
  });

  it('обычное здание с теми же входами ставится — отказ выше не из-за склада', () => {
    useGameStore.setState((s) => ({ grid: { ...s.grid, selectedBuildId: 'radar_station_mk1' } }));
    S().placeSelectedBuildAt(TILE);
    expect(S().grid.tiles[key]).toBe('radar_station_mk1');
  });

  it('базовая турель на базу по-прежнему ставится', () => {
    S().selectBuild('turret_mk1');
    expect(S().grid.selectedBuildId).toBe('turret_mk1');
    S().placeSelectedBuildAt(TILE);
    expect(S().grid.tiles[key]).toBe('turret_mk1');
  });
});
