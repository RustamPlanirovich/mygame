/** Карточка платформы отвечает «что я с неё имею» и «чего ей не хватает» (bigplan 77). */
import { describe, expect, it } from 'vitest';
import type { Building, PlatformStatus, ResourceState, ResourceType, SpacePlatform } from '../gameTypes';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { D } from '../math/format';
import { platformAlarm, platformEnergyLines, platformYield, type YieldContext } from './platformCard';
import type { PlatformView } from './platformSafety';

const buildingsById = new Map<string, Building>(BUILDINGS_WITH_PROXIMITY.map((b) => [b.id, b]));
const stock = (amount: number, max: number, production = 0): ResourceState => ({ amount: D(amount), max: D(max), production: D(production) });

function platform(ids: string[], made: Partial<Record<ResourceType, number>>, resources: Partial<Record<ResourceType, ResourceState>> = {}) {
  return {
    galaxyId: 'galaxy_2_gas_giants',
    grid: { tiles: Object.fromEntries(ids.map((id, i) => [`${i},0`, id])) },
    resources,
    status: { made },
  } as unknown as SpacePlatform;
}

const ctx = (over: Partial<YieldContext> = {}): YieldContext => ({
  buildingsById,
  base: { natural_gas: stock(10, 1000) },
  autoTransport: true,
  transportFuel: D(50),
  ...over,
});
const texts = (p: SpacePlatform, over?: Partial<YieldContext>) => platformYield(p, ctx(over)).lines.map((l) => l.text).join('\n');

describe('что платформа даёт', () => {
  const well = platform(['gas_well_mk1'], { natural_gas: 1.5 }, { natural_gas: stock(100, 1000, 1.5) });

  it('выпуск и сколько уезжает на базу', () => {
    expect(texts(well)).toContain('Даёт: Природный газ +1.50/с');
    expect(texts(well)).toContain('На базу уезжает: +1.50/с');
  });

  it('не уезжает — названа причина', () => {
    expect(texts(well, { autoTransport: false })).toContain('автовывоз выключен');
    expect(texts(well, { transportFuel: D(0) })).toContain('нет топлива для перевозок');
    const full = texts(well, { base: { natural_gas: stock(1000, 1000) } });
    expect(full).toContain('там полон склад: Природный газ');
    expect(full).not.toContain('уезжает');
  });

  it('нужное своим станциям сначала копится, а в «даёт» стоит выпуск, а не остаток', () => {
    const own = platform(['gas_well_mk1', 'gas_power_plant_mk1'], { natural_gas: 1.5 }, { natural_gas: stock(100, 1000, 0.5) });
    expect(texts(own)).toContain('Даёт: Природный газ +1.50/с');
    expect(texts(own)).toContain('Копится для своих зданий');
    own.resources.natural_gas = stock(700, 1000, 0.5);
    expect(texts(own)).toContain('На базу уезжает: +0.50/с');
  });

  it('добытчиков нет — сказано, какие здесь жилы', () => {
    const guard = platformYield(platform(['defense_turret_mk1'], {}), ctx());
    expect(guard.idle).toBe(true);
    expect(guard.lines[0].text).toMatch(/здесь жилы — .*газ/);
  });
});

describe('энергия платформы', () => {
  const status = (energyProduction: number, energyConsumption: number, energyEfficiency = 1) =>
    ({ energyProduction, energyConsumption, energyEfficiency }) as PlatformStatus;
  const battle = (fire: number) => ({ energy: { battle: 20 }, forecast: { fire } }) as unknown as PlatformView['battle'];

  it('хватает — одна спокойная строка: сначала «даёт», потом «нужно»', () => {
    const { lines, short } = platformEnergyLines(status(32.4, 16), D(0), battle(1));
    expect(lines).toEqual([{ tone: 'muted', text: 'Энергия: даёт 32.4, нужно 16.0 ⚡/с' }]);
    expect(short).toBe(false);
  });

  it('не хватает сейчас, тает запас, не хватит в бою — разными словами', () => {
    const last = (...args: Parameters<typeof platformEnergyLines>) => platformEnergyLines(...args).lines.at(-1)!.text;
    expect(last(status(8.4, 12, 0.7), D(0), battle(1))).toBe('Не хватает 3.60 ⚡/с: здания и турели работают на 70%');
    expect(last(status(8, 12), D(240), battle(1))).toContain('запаса хватит на 1м 00с');
    expect(last(status(16, 12), D(0), battle(0.67))).toBe('В бою нужно 20.0 ⚡/с: турели будут бить на 67%');
  });
});

describe('тревога в шапке', () => {
  const view = (name: string, tone: 'ok' | 'danger', seconds: number | null, dry = false) =>
    ({
      platform: { id: name, name },
      verdict: { tone, text: '' },
      battle: { threat: { secondsToDestruction: seconds }, fuelOut: dry ? [{}] : [] },
    }) as unknown as PlatformView;

  it('всё спокойно — молчит', () => {
    expect(platformAlarm([])).toBeNull();
    expect(platformAlarm([view('А', 'ok', null)])).toBeNull();
  });

  it('первой — та, что погибнет раньше; без топлива — после гибнущих', () => {
    const dry = view('Сухая', 'ok', null, true);
    expect(platformAlarm([dry, view('А', 'danger', 90), view('Б', 'danger', 38)])).toMatchObject({ id: 'Б', text: 'гибнет через 38с' });
    expect(platformAlarm([dry, view('А', 'ok', null)])).toMatchObject({ id: 'Сухая', text: 'нет топлива' });
  });
});
