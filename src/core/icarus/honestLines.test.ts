/**
 * Реплики ИКАРа не расходятся с игрой (аудит 12.2026, п. 196).
 *
 * Каждый случай игрок видел живьём: «корпус цел» при 70 из 100, «между ними и корпусом ничего
 * нет» при стреляющей турели, «сам он не наполнится» при +5/с, совет открыть раздел, которого в
 * меню ещё нет, и реплика о полном складе, которая не звучала никогда.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { GameState } from '../gameTypes';
import { D } from '../math/format';
import { ICARUS_LINES } from './lines';
import { obsoleteLines } from './icarus';
import { buildingCategory } from '../constants/buildCategories';
import { isBuildCategoryOpen, isSectionOpen } from '../constants/chapters';
import { availableScenarioSteps } from '../constants/scenario';
import { icarusLineLink } from '../../features/icarusLinks';
import { useGameStore } from '../../features/gameStore';

const line = (id: string) => ICARUS_LINES.find((l) => l.id === id)!;
const say = (id: string, state: GameState) => line(id).dynamicText?.(state) ?? line(id).text;
const S = () => useGameStore.getState();
const patch = (p: Partial<GameState>) => useGameStore.setState(p);

beforeEach(() => S().resetGame());

const fill = (res: keyof GameState['resources']) =>
  patch({ resources: { ...S().resources, [res]: { ...S().resources[res], amount: S().resources[res].max } } });

/** Все шаги первого забега до указанного выполнены — он текущий. */
const reach = (id: string) => {
  const ids = availableScenarioSteps(0).map((s) => s.id);
  patch({ scenario: { ...S().scenario, completedIds: ids.slice(0, ids.indexOf(id)) } });
};

describe('реплики боя', () => {
  it('«корпус цел» — только при целом корпусе; числа волн не обещаются', () => {
    patch({ combat: { ...S().combat, baseHp: D(100), baseMaxHp: D(100) } });
    expect(say('first_wave_repelled', S())).toContain('Корпус цел');
    patch({ combat: { ...S().combat, baseHp: D(70) } });
    expect(say('first_wave_repelled', S())).not.toContain('Корпус цел');
    expect(say('first_wave_repelled', S())).toContain('70 %');
    expect(say('first_wave_repelled', S())).not.toContain('каждой волной');
  });

  it('прочность на нуле — это «корпус разбит», а не «осталось 0 %» (bigplan 71)', () => {
    for (const hp of [0, 0.4]) {
      patch({ combat: { ...S().combat, baseHp: D(hp), baseMaxHp: D(100) } });
      expect(say('first_wave_repelled', S())).toContain('Корпус разбит');
      expect(say('first_wave_repelled', S())).not.toContain('0 %');
    }
  });

  it('с работающей турелью «ничего нет» не говорится', () => {
    expect(say('base_under_fire', S())).toContain('ничего нет');
    patch({ grid: { ...S().grid, tiles: { '1,1': 'turret_mk1' } } });
    expect(say('base_under_fire', S())).not.toContain('ничего нет');
  });

  it('о слишком сильной волне говорит, только когда оборона её не выдержит (bigplan 72)', () => {
    const warns = (turrets: number, threat: number) => {
      const tiles = Object.fromEntries(Array.from({ length: turrets }, (_, i) => [`${i},1`, 'turret_mk1']));
      patch({
        grid: { ...S().grid, tiles },
        stats: { ...S().stats, attacksDefended: 50 },
        scenario: { ...S().scenario, unlockedAll: true },
        combat: { ...S().combat, threat, nextWaveAt: Date.now() + 60_000, waveEndsAt: 1 },
      });
      return line('wave_outmatched').when(S());
    };
    expect(warns(4, 0)).toBe(false);
    expect(warns(4, 400)).toBe(true);
    expect(say('wave_outmatched', S())).toContain('Обороны не хватит');
    // Без единой турели совет другой, и его уже дают реплики первой волны.
    expect(warns(0, 400)).toBe(false);
    expect(warns(4, 400)).toBe(true);
    patch({ combat: { ...S().combat, nextWaveAt: Date.now() + 110_000 } });
    expect(line('wave_outmatched').when(S())).toBe(false);
  });

  it('идёт бой, который база держит, — реплика о слабой обороне не спорит с шапкой (bigplan 77)', () => {
    const at = (enemies: boolean, power: number) => {
      patch({
        grid: { ...S().grid, tiles: Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`${i},0`, 'turret_mk1'])), tileJobs: {} },
        resources: { ...S().resources, energy: { ...S().resources.energy, amount: D(1e6), max: D(1e6) } },
        stats: { ...S().stats, attacksDefended: 50 },
        scenario: { ...S().scenario, unlockedAll: true },
        combat: {
          ...S().combat,
          threat: 400,
          nextWaveAt: Date.now() + 110_000,
          waveEndsAt: enemies ? Date.now() + 8_000 : 1,
          nextSpawnAt: Date.now() + 500,
          wave: enemies ? { power, hullLost: 0, soft: false } : null,
        },
      });
      return { settled: line('wave_outmatched').settled!(S()), alarm: line('wave_outmatched').alarm!(S()) };
    };
    expect(at(false, 1)).toEqual({ settled: false, alarm: true });
    expect(at(true, 1)).toEqual({ settled: true, alarm: false });
    expect(at(true, 1e4)).toEqual({ settled: false, alarm: true });
  });

  it('строящаяся турель уже гасит предупреждение о первой волне', () => {
    patch({
      grid: { ...S().grid, tiles: { '1,1': 'turret_mk1' }, tileJobs: { '1,1': { kind: 'build' } as never } },
    });
    const gone = obsoleteLines(S(), {}).map((l) => l.id);
    expect(gone).toContain('first_wave_incoming');
    expect(gone).toContain('wave_in_three_minutes');
  });
});

describe('реплики запасов', () => {
  it('пустой, но растущий накопитель тревоги не поднимает', () => {
    const energy = (production: number) =>
      patch({
        grid: { ...S().grid, tiles: { '1,1': 'generator_mk1' } },
        resources: { ...S().resources, energy: { ...S().resources.energy, amount: D(0), production: D(production) } },
      });
    energy(5);
    expect(line('energy_starving').when(S())).toBe(false);
    energy(0);
    expect(line('energy_starving').when(S())).toBe(true);
  });

  it('полный склад своего ресурса — реплика звучит, чужого или пустого — нет', () => {
    reach('storage');
    patch({ grid: { ...S().grid, tiles: { '1,1': 'miner_mk1' } } });
    expect(line('storage_caps').when(S())).toBe(false);
    fill('ice');
    expect(line('storage_caps').when(S())).toBe(false);
    fill('ore');
    // Прирост полного склада — ноль: на нём прежнее условие и молчало.
    expect(S().resources.ore.production.toNumber()).toBe(0);
    expect(line('storage_caps').when(S())).toBe(true);
  });
});

describe('«Тихо» — только когда правда тихо (bigplan 71)', () => {
  const quiet = () => line('flavor_quiet').when(S());
  beforeEach(() => {
    patch({ grid: { ...S().grid, tiles: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`${i},0`, 'miner_mk1'])) } });
    fill('energy');
  });

  it('полный склад или минус по энергии — не говорит «склады не полны, энергия в плюсе»', () => {
    expect(quiet()).toBe(true); // полный накопитель — норма, складом он не считается
    fill('ice');
    expect(quiet()).toBe(false);
  });

  it('энергия убывает — тоже', () => {
    patch({ resources: { ...S().resources, energy: { ...S().resources.energy, production: D(-3) } } });
    expect(quiet()).toBe(false);
  });
});

describe('реплика не зовёт туда, чего ещё нет', () => {
  it('на каждом шаге первого забега место, куда ведёт звучащая реплика, открыто', () => {
    // Богатая база: условия «по запасам и зданиям» выполнены все сразу, решает только замок шага.
    const tiles = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`${i},0`, 'miner_mk1']));
    patch({
      grid: { ...S().grid, tiles },
      currency: { credits: D(1e6), researchPoints: D(100), influence: D(1000) },
    });
    fill('ore');
    fill('energy');
    const spoken = new Set<string>();
    for (const step of availableScenarioSteps(0)) {
      reach(step.id);
      for (const l of ICARUS_LINES) {
        const target = icarusLineLink(l.id)?.target;
        if (!target || target.kind === 'tile' || !l.when(S())) continue;
        spoken.add(l.id);
        const section = target.kind === 'icarus' ? 'demons' : target.section;
        expect(isSectionOpen(section, 0, S().scenario), `${step.id}: ${l.id} → ${section}`).toBe(true);
        const building = target.kind === 'section' ? S().buildings.find((b) => b.id === target.buildingId) : undefined;
        if (building) {
          expect(isBuildCategoryOpen(buildingCategory(building), 0, S().scenario), `${step.id}: ${l.id}`).toBe(true);
        }
      }
    }
    // Замок не должен глушить реплики навсегда: к концу цепочки они прозвучали.
    for (const id of ['research_points', 'storage_caps', 'archivist_hint', 'prestige_offer']) {
      expect(spoken.has(id), id).toBe(true);
    }
  });
});

describe('экология ниже половины (bigplan 73)', () => {
  const dirty = (efficiencyMultiplier: number) => patch({ pollution: { ...S().pollution, efficiencyMultiplier } });

  it('говорит процент и чем убрать мусор, ведёт в «Энергию и экологию», замолкает после уборки', () => {
    patch({ prestige: { ...S().prestige, prestigeCount: 4 }, stats: { ...S().stats, mastery: { ...S().stats.mastery, manualDemolitions: 3 } } });
    dirty(0.55);
    expect(line('ecology_low').when(S())).toBe(false);
    dirty(0.1);
    expect(line('ecology_low').when(S())).toBe(true);
    expect(say('ecology_low', S())).toContain('10%');
    expect(say('ecology_low', S())).toContain('Включите «Санитар»');
    expect(icarusLineLink('ecology_low')?.target).toMatchObject({ section: 'power' });
    dirty(0.55);
    expect(line('ecology_low').settled!(S())).toBe(true);
    // Качание вокруг порога — не новость.
    expect(line('ecology_low').rearm!(S())).toBe(false);
  });
});
