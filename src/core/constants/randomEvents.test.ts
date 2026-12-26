import { describe, expect, it } from 'vitest';
import { EVENT_CONFIGS } from './randomEvents';

/**
 * Подстановки, которые умеет заполнять formatEventDescription (gameStore), и событие получает
 * значение из своих эффектов. «Метеоритный дождь» нёс {damageCount}, которого не заполняет
 * никто, — игрок видел фигурные скобки (аудит 12.2026, п. 189).
 */
const FILLED: Partial<Record<keyof typeof EVENT_CONFIGS, string[]>> = {
  meteor_shower: ['oreGain', 'carbonGain'],
  scientific_breakthrough: ['rpGain'],
  pirate_raid: ['resourcesLost', 'defense'],
  // Чем заполняется, проверяет randomEventEffects.test.ts: исходов четыре.
  cosmic_anomaly: ['outcome'],
  chain_reaction: ['energyLoss'],
  power_surge: ['resources'],
  power_outage: ['energyLoss'],
  resource_cache: ['resources'],
  solar_flare: ['resourcesLost'],
};

describe('описания случайных событий', () => {
  it.each(Object.values(EVENT_CONFIGS))('$type: все подстановки заполняются', (config) => {
    const used = [...config.descriptionTemplate.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    expect(used.filter((name) => !(FILLED[config.type] ?? []).includes(name))).toEqual([]);
  });

  it('метеоритный дождь не обещает повреждений, которых не наносит', () => {
    expect(EVENT_CONFIGS.meteor_shower.descriptionTemplate).not.toMatch(/поврежд/i);
  });
});
