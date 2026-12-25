/**
 * ПРИГОВОР ПЛАТФОРМЫ ПРОТИВ НАСТОЯЩЕГО БОЯ (bigplan 77).
 *
 * «Под защитой» стояло над платформой с одной турелью, и сильная волна сносила её целиком. Прогноз считает бой теми же
 * функциями, что и шаг, — здесь это проверено на самом шаге: одна и та же волна раз за разом, и карточка обязана
 * угадать, на какой по счёту платформа погибнет и погибнет ли.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { GalaxyId, PlatformEnemy, SpacePlatform } from '../core/gameTypes';
import { GALAXIES } from '../core/constants/galaxies';
import { D } from '../core/math/format';
import { platformBattle, platformBattleContext, platformVerdict } from '../core/systems/platformSafety';
import { PLATFORM_WAVE_INTERVAL_SECONDS, strongestPlatformWaves } from '../core/systems/platformWaves';
import { useGameStore } from './gameStore';

const FAR = 1e15;
const STEP = 0.2;

const platform = (): SpacePlatform | undefined => useGameStore.getState().galaxies.platforms[0];
const patch = (change: (p: SpacePlatform) => Partial<SpacePlatform>) =>
  useGameStore.setState((s) => ({ galaxies: { ...s.galaxies, platforms: s.galaxies.platforms.map((p) => ({ ...p, ...change(p) })) } }));

/** Платформа с турелями и солнечными панелями; `battery` — запас энергии. */
function build(galaxyId: GalaxyId, turrets: number, panels: number, battery = 0) {
  useGameStore.setState((s) => ({
    currency: { ...s.currency, credits: D(1_000_000), influence: D(10_000) },
    research: { ...s.research, technologies: { ...s.research.technologies, defense_systems: true } },
    galaxies: { ...s.galaxies, currentGalaxyId: galaxyId, unlockedGalaxies: [galaxyId] },
  }));
  useGameStore.getState().createPlatform(galaxyId, 'Платформа 1');
  const tiles: Record<string, string> = {};
  for (let i = 0; i < turrets; i++) tiles[`${i % 10},${Math.floor(i / 10)}`] = 'defense_turret_mk1';
  for (let i = 0; i < panels; i++) tiles[`${i % 10},${5 + Math.floor(i / 10)}`] = 'solar_panel_mk1';
  patch((p) => ({ grid: { ...p.grid, tiles }, combat: { ...p.combat, enemies: [], nextWaveAt: FAR } }));
  useGameStore.getState().tick(STEP);
  patch((p) => ({ resources: { ...p.resources, energy: { ...p.resources.energy, amount: D(battery) } } }));
}

const battleNow = () => {
  const s = useGameStore.getState();
  const ctx = platformBattleContext(s.buildings, s.fleet, s.politics.activePolicies, s.proceduralGalaxies.galaxies);
  return platformBattle({ ...platform()!, combat: { ...platform()!.combat, nextWaveAt: 0 } }, ctx, 0);
};

/** Сколько таких волн платформа отбила настоящим шагом игры. */
function survive(wave: readonly PlatformEnemy[], waves: number): number {
  const interval = PLATFORM_WAVE_INTERVAL_SECONDS.get();
  for (let n = 0; n < waves; n++) {
    patch((p) => ({ combat: { ...p.combat, enemies: [...p.combat.enemies, ...wave], underAttack: true } }));
    for (let time = 0; time < interval - 1e-6; ) {
      const dt = platform()!.combat.enemies.length > 0 ? STEP : Math.min(1, interval - time);
      useGameStore.getState().tick(dt);
      if (!platform()) return n;
      time += dt;
    }
  }
  return waves;
}

/** Худшая из самых тяжёлых волн галактики, прогнанная шагом. */
function worst(galaxyId: GalaxyId, waves: number, setup: () => void): number {
  return Math.min(
    ...strongestPlatformWaves(GALAXIES[galaxyId]).usual.map((wave) => {
      useGameStore.getState().resetGame();
      setup();
      return survive(wave, waves);
    }),
  );
}

beforeEach(() => useGameStore.getState().resetGame());

/** Приговор и то, что вышло на самом деле, — рядом. */
function compare(galaxyId: GalaxyId, turrets: number, panels: number, waves: number, battery = 0) {
  const setup = () => build(galaxyId, turrets, panels, battery);
  setup();
  const battle = battleNow();
  return { verdict: platformVerdict(battle), forecast: battle.forecast!.waves, real: worst(galaxyId, waves, setup) };
}

describe('приговор платформы совпадает с боем', () => {
  it('«Под защитой» — и шесть самых сильных волн подряд не оставляют на корпусе ни царапины', () => {
    const { verdict, forecast, real } = compare('galaxy_2_gas_giants', 8, 50, 6);
    expect(verdict).toMatchObject({ tone: 'ok', text: expect.stringContaining('Под защитой') });
    expect(forecast).toBe(Infinity);
    expect(real).toBe(6);
    expect(platform()!.hp.eq(platform()!.maxHp)).toBe(true);
  });

  it('одна турель у газовых гигантов сильную волну не держит — и карточка это говорит', () => {
    const { verdict, forecast, real } = compare('galaxy_2_gas_giants', 1, 10, 1);
    expect(verdict.tone).toBe('warning');
    expect(verdict.text).toContain('Сильную волну не выдержит: нужно ещё 7 турелей');
    expect(forecast).toBe(0);
    expect(real).toBe(0);
  });

  it('названное число турелей — ровно то, которого хватает', () => {
    build('galaxy_2_gas_giants', 1, 10);
    const need = battleNow().forecast!.turretsNeeded!;
    useGameStore.getState().resetGame();
    build('galaxy_2_gas_giants', 1 + need, 50);
    expect(platformVerdict(battleNow()).tone).toBe('ok');
    useGameStore.getState().resetGame();
    build('galaxy_2_gas_giants', need, 50);
    expect(platformVerdict(battleNow()).tone).toBe('warning');
  });

  it('нехватка энергии в бою: считает волны, которые платформа ещё выдержит', () => {
    // Днём энергии хватает на всё, а в бою турели просят вдвое больше.
    const { verdict, forecast, real } = compare('galaxy_1_nebula_beginning', 1, 2, 6);
    expect(verdict.text).toContain('Выдержит ещё 4 сильные волны, чтобы держать всегда, нужно ещё 13.0 ⚡/с на время боя');
    expect(forecast).toBe(4);
    expect(real).toBe(4);
  });

  it('запас в накопителе идёт в счёт — ровно на столько, на сколько его хватает', () => {
    const { forecast, real } = compare('galaxy_2_gas_giants', 5, 15, 8, 500);
    expect(forecast).toBeGreaterThan(0);
    expect(forecast).toBeLessThan(8);
    expect(real).toBe(forecast);
  });

  it('бак опустеет раньше волны — «Под защитой» не обещают', () => {
    const fuelled = (gasoline: number, untilWave: number) => {
      useGameStore.getState().resetGame();
      build('galaxy_1_nebula_beginning', 1, 0);
      patch((p) => ({
        grid: { ...p.grid, tiles: { ...p.grid.tiles, '9,9': 'fuel_power_plant_mk1' } },
        resources: { ...p.resources, gasoline: { ...p.resources.gasoline, amount: D(gasoline) } },
      }));
      useGameStore.getState().tick(STEP);
      patch((p) => ({ combat: { ...p.combat, nextWaveAt: untilWave * 1000 } }));
      const s = useGameStore.getState();
      return platformVerdict(
        platformBattle(platform()!, platformBattleContext(s.buildings, s.fleet, s.politics.activePolicies, s.proceduralGalaxies.galaxies), 0),
      );
    };
    expect(fuelled(5_000, 100).text).toContain('Под защитой');
    expect(fuelled(10, 100).text).toContain('привезите топливо станциям');
  });

  it('идущий бой: сказанное «держится» или «погибнет через» сбывается секунда в секунду', () => {
    for (const [turrets, survives] of [[5, true], [1, false]] as const) {
      useGameStore.getState().resetGame();
      build('galaxy_2_gas_giants', turrets, 40);
      const wave = strongestPlatformWaves(GALAXIES.galaxy_2_gas_giants).usual[0];
      patch((p) => ({ combat: { ...p.combat, enemies: [...wave], underAttack: true } }));
      const { threat } = battleNow();
      expect(threat.level).toBe(survives ? 'holding' : 'losing');
      let time = 0;
      while (platform() && platform()!.combat.enemies.length > 0) {
        useGameStore.getState().tick(STEP);
        time += STEP;
      }
      expect(Boolean(platform())).toBe(survives);
      expect(Math.abs((survives ? threat.secondsToClear! : threat.secondsToDestruction!) - time)).toBeLessThan(1);
    }
  });
});
