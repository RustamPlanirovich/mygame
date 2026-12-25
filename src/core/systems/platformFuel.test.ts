/**
 * Топливо станций словами (bigplan 73): игрок обязан узнать, какая платформа встала, без чего и что
 * делать, — и совет не должен вести в тупик, где добыча ждёт энергию, а станция — добычу.
 */
import { describe, expect, it } from 'vitest';
import type { GameState, PlatformFuel, SpacePlatform } from '../gameTypes';
import { ICARUS_LINES } from '../icarus/lines';
import { D } from '../math/format';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { fuelAdvice, outOfFuelLine, platformFuelLine, platformOutOfFuel, stationFuelOffer } from './platformFuel';

const fuel = (over: Partial<PlatformFuel> = {}): PlatformFuel => ({ resource: 'gasoline', share: 1, left: 3600, grace: false, ...over });
const platform = (name: string, ...tanks: PlatformFuel[]) => ({ id: name, name, status: { fuel: tanks } }) as unknown as SpacePlatform;

describe('станция в каталоге платформы (bigplan 77)', () => {
  const offer = (id: string, cap = 300) => stationFuelOffer(BUILDINGS_WITH_PROXIMITY.find((b) => b.id === id)!, () => D(cap));

  it('бензиновая: сколько жжёт и надолго ли бака; солнечной топливо не нужно; не станция — молчим', () => {
    expect(offer('fuel_power_plant_mk1')).toBe('Жжёт: Бензин 0.50/с · полного бака хватит на 10м 00с');
    expect(offer('fuel_power_plant_mk1', 600)).toContain('20м 00с');
    expect(offer('solar_panel_mk1')).toBe('Топливо не нужно');
    expect(offer('steel_smelter_mk1')).toBeNull();
  });
});

describe('строка топлива', () => {
  it('говорит, на сколько хватит, и желтеет, пока ещё есть время снарядить караван', () => {
    expect(platformFuelLine(fuel())).toMatchObject({ tone: 'ok', text: expect.stringContaining('хватит на 1ч') });
    expect(platformFuelLine(fuel({ left: 300 })).tone).toBe('warning');
    expect(platformFuelLine(fuel({ left: null })).text).toContain('не убывает');
  });

  it('полный бак — не «мало топлива», даже если его хватает на девять минут (bigplan 77)', () => {
    expect(platformFuelLine(fuel({ left: 580, fill: 0.97 }))).toMatchObject({ tone: 'ok', text: expect.stringContaining('хватит на 9м') });
    expect(platformFuelLine(fuel({ left: 180, fill: 0.3 })).tone).toBe('warning');
    // Большой бак опустел на две трети, но до пустого ещё час — рано звать караван.
    expect(platformFuelLine(fuel({ left: 3600, fill: 0.2 })).tone).toBe('ok');
  });

  it('пустой бак и отсрочка — тревога, нехватка — доля мощности', () => {
    expect(platformFuelLine(fuel({ share: 0, left: 0 }))).toMatchObject({ tone: 'danger', text: expect.stringContaining('стоят') });
    expect(platformFuelLine(fuel({ grace: true, left: 120 }))).toMatchObject({ tone: 'danger', text: expect.stringContaining('встанут') });
    expect(platformFuelLine(fuel({ share: 0.5, left: 0 })).text).toContain('50%');
  });
});

describe('предупреждение ИКАРа', () => {
  const line = ICARUS_LINES.find((l) => l.id === 'platform_out_of_fuel')!;
  const stateWith = (...platforms: SpacePlatform[]) => ({
    galaxies: { platforms },
    prestige: { prestigeCount: 1 },
    scenario: { completedIds: [], unlockedAll: true },
    research: { technologies: {}, levels: {} },
  }) as unknown as GameState;

  it('называет платформу, топливо и оба выхода: караван и солнечную панель', () => {
    const text = outOfFuelLine([platform('Альфа', fuel()), platform('Бета', fuel({ share: 0, left: 0 }))])!;
    expect(text).toContain('«Бета»');
    expect(text).toContain('Привезите бензин');
    expect(text).toContain('солнечную панель');
    expect(text).not.toContain('Альфа');
    expect(fuelAdvice([fuel(), fuel({ resource: 'natural_gas' })])).toMatch(/бензин и .*газ/);
  });

  it('первой — та, что уже стоит, а не та, что доживает на отсрочке', () => {
    const grace = platform('Альфа', fuel({ grace: true, left: 600, share: 1 }));
    expect(platformOutOfFuel([grace, platform('Бета', fuel({ share: 0, left: 0 }))])!.platform.name).toBe('Бета');
    expect(platformOutOfFuel([grace])!.platform.name).toBe('Альфа');
  });

  it('звучит, когда бак пуст, и гаснет, когда топливо привезли', () => {
    const dry = stateWith(platform('Бета', fuel({ share: 0, left: 0 })));
    const fed = stateWith(platform('Бета', fuel()));
    expect(line.when!(dry)).toBe(true);
    expect(line.when!(fed)).toBe(false);
    expect(line.settled!(dry)).toBe(false);
    expect(line.settled!(fed)).toBe(true);
    // Платформа, которую шаг ещё не посчитал, — не повод для тревоги.
    expect(line.when!(stateWith({ id: 'x', name: 'x' } as unknown as SpacePlatform))).toBe(false);
  });
});
