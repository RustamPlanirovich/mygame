/** Кому нужна кнопка улучшения (аудит 12.2026, п. 151). */
import { describe, expect, it } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import { isUpgradeUseful } from './upgradeUse';

const useful = (id: string) => isUpgradeUseful(useGameStore.getState().buildings.find((b) => b.id === id)!);

describe('isUpgradeUseful', () => {
  it('выпуск, склад и валюта от уровня растут', () => {
    for (const id of ['steel_smelter_mk1', 'research_center_mk1', 'political_center_mk1', 'bitcoin_farm_mk1']) {
      expect(useful(id), id).toBe(true);
    }
    const storage = useGameStore.getState().buildings.find((b) => Object.keys(b.productionMultipliers ?? {}).length > 0)!;
    expect(isUpgradeUseful(storage)).toBe(true);
  });

  it('обороне, броне и инфраструктуре уровень ничего не даёт', () => {
    for (const id of [
      'turret_mk1', 'shield_mk1', 'defense_turret_mk1', 'shield_generator_mk1', 'radar_station_mk1',
      'armor_plating_mk1', 'power_substation_mk1', 'cooling_system_mk1', 'logistics_hub_mk1',
    ]) {
      expect(useful(id), id).toBe(false);
    }
  });
});
