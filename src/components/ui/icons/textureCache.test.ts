import { describe, expect, it } from 'vitest';
import { takeLiveTexture } from './textureCache';

describe('takeLiveTexture', () => {
  it('живую текстуру отдаёт и загрузку не трогает', () => {
    const texture = { destroyed: false };
    const textures = new Map([['drill', texture]]);
    const inFlight = new Map<string, unknown>([['drill', 1]]);
    expect(takeLiveTexture(textures, inFlight, 'drill')).toBe(texture);
    expect(inFlight.has('drill')).toBe(true);
  });

  it('уничтоженную выбрасывает вместе с отметкой загрузки — иначе иконка не вернулась бы никогда', () => {
    const textures = new Map([['drill', { destroyed: true }]]);
    const inFlight = new Map<string, unknown>([['drill', 1]]);
    expect(takeLiveTexture(textures, inFlight, 'drill')).toBeUndefined();
    expect(textures.has('drill')).toBe(false);
    expect(inFlight.has('drill')).toBe(false);
  });
});
