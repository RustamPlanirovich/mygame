/** Расчёт волны наперёд (bigplan 72). С настоящим боем его сверяет gameStore.waves.test.ts. */
import { describe, expect, it } from 'vitest';
import { playWave, type WaveDefense } from './waveForecast';

const defense = (over: Partial<WaveDefense> = {}): WaveDefense => ({
  dps: 12, fleetDps: 0, shieldHp: 0, shieldMax: 0, shieldRegen: 0,
  hull: 100, hullMax: 100, hullRepair: 0, smartTargeting: false, ...over,
});

describe('прогон волны', () => {
  it('паспортную волну держат четыре турели, одна — нет', () => {
    expect(playWave(defense(), 1)).toMatchObject({ leaked: 0, hullLost: 0 });
    expect(playWave(defense({ dps: 3 }), 1).hullLost).toBeGreaterThan(50);
  });

  it('сильнее волна — больше прорвётся; пробитый корпус — потерян целиком', () => {
    const losses = [1, 2, 3, 6].map((power) => playWave(defense(), power).hullLost);
    for (let i = 1; i < losses.length; i++) expect(losses[i]).toBeGreaterThanOrEqual(losses[i - 1]);
    expect(losses[3]).toBe(100);
  });

  it('щит и корабли у базы уменьшают потери, но флот один волну не берёт', () => {
    const bare = playWave(defense(), 2).hullLost;
    expect(bare).toBeGreaterThan(0);
    expect(playWave(defense({ shieldHp: 70, shieldMax: 70, shieldRegen: 2.8 }), 2).hullLost).toBeLessThan(bare);
    expect(playWave(defense({ fleetDps: 200 }), 2).hullLost).toBeLessThan(bare);
    expect(playWave(defense({ dps: 0, fleetDps: 1e6 }), 1).leaked).toBeGreaterThan(1);
  });

  it('учебная волна — часть врагов', () => {
    const full = playWave(defense(), 1).total;
    expect(playWave(defense(), 1, 0.25).total).toBeLessThan(full / 2);
  });
});
