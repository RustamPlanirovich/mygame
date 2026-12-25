/**
 * РАСТУЩИЕ ВОЛНЫ НА НАСТОЯЩЕМ ШАГЕ ИГРЫ (bigplan 72).
 *
 * Правила угрозы проверены рядом с ними (waveThreat.test.ts); здесь — что бой их слушается, что расчёт
 * раздела «Бой» не расходится с боем и что исход не зависит от длины шага.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentWave, facedWave, heldPower, nextWave, type CurrentWave } from '../core/systems/waveForecast';
import { wavePower } from '../core/systems/waveThreat';
import { calculateShipStats } from '../core/constants/ships';
import { BASE_POST } from '../core/systems/fleetBattle';
import { __resetTuningForTests, setTuningOverrides } from '../core/tuning/tuning';
import { D } from '../core/math/format';
import type { GameState, Ship } from '../core/gameTypes';
import { deserializeGame, serializeGame } from './gameSave';
import { resetTickSchedule, useGameStore } from './gameStore';

const S = () => useGameStore.getState();
const set = (patch: (s: GameState) => Partial<GameState>) => useGameStore.setState(patch as never);
const START = 1_800_000_000_000;
let now = START;

/** Один и тот же «случай» в каждом прогоне: исход боя сверяется с числом, а не с удачей. */
const seedRandom = (seed: number) =>
  vi.spyOn(Math, 'random').mockImplementation(() => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });

interface Setup {
  chapter: number;
  turrets: number;
  shields?: number;
  threat?: number;
  ships?: Ship[];
  /** Забег не первый или волны уже полные. */
  veteran?: boolean;
}

function base({ chapter, turrets, shields = 0, threat = 0, ships = [], veteran = true }: Setup): void {
  S().resetGame();
  resetTickSchedule();
  const ids = [
    ...Array(6).fill('solar_panel_mk1'),
    ...Array(10).fill('battery_mk1'),
    ...Array(turrets).fill('turret_mk1'),
    ...Array(shields).fill('shield_mk1'),
  ];
  const tiles = Object.fromEntries(ids.map((id, i) => [`${i % 8},${Math.floor(i / 8)}`, id]));
  const counts: Record<string, number> = {};
  for (const id of ids) counts[id] = (counts[id] ?? 0) + 1;
  set((s) => ({
    grid: { ...s.grid, tiles, tileJobs: {}, deposits: {}, buffers: { base: { energy: '500' } } },
    buildings: s.buildings.map((b) => ({ ...b, count: counts[b.id] ?? 0 })),
    prestige: { ...s.prestige, prestigeCount: chapter - 1, runPeakValuePerSec: D(100) },
    combat: { ...s.combat, threat, nextWaveAt: now + 1000 },
    fleet: { ...s.fleet, ships, autoDefend: false, autoRetreat: true },
    market: { ...s.market, nextUpdateAt: now + 1e12 },
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
    stats: { ...s.stats, attacksDefended: veteran ? 100 : 0 },
  }));
  // Один шаг тишины: склад и соседство турелей раздел «Бой» читает такими, какими их посчитал шаг.
  step(0.1);
}

function step(dt: number): void {
  now += dt * 1000;
  S().tick(dt);
}

/** Прожить `count` волн: бой — мелким шагом, тишину — крупным. Возвращает отчёты и среднюю потерю выпуска. */
function waves(count: number, dt = 0.2) {
  const reports: NonNullable<GameState['combat']['lastWave']>[] = [];
  let hull = 0;
  let time = 0;
  while (reports.length < count) {
    const { combat } = S();
    const long = combat.wave || combat.nextWaveAt - now < 2000 ? dt : 2;
    step(long);
    time += long;
    hull += S().combat.baseHp.div(S().combat.baseMaxHp).toNumber() * long;
    const last = S().combat.lastWave;
    if (last && last !== reports.at(-1)) reports.push(last);
  }
  return { reports, hull: hull / time };
}

const threatFor = (chapter: number, power: number): number => {
  let threat = -10;
  while (wavePower(chapter, threat) < power) threat++;
  return threat;
};

let shipNo = 0;
const ship = (type: Ship['type']): Ship => {
  const stats = calculateShipStats(type, 1);
  return { id: `w${++shipNo}`, type, name: 'К', level: 1, experience: 0, upgradeLevel: 0, hp: stats.maxHp, ...stats, status: 'defending', assignedTo: BASE_POST } as Ship;
};

beforeEach(() => {
  now = START;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  seedRandom(72);
});
afterEach(() => {
  __resetTuningForTests();
  vi.restoreAllMocks();
});

describe('волны находят уровень обороны', () => {
  it('четыре турели четвёртой главы: каждая победа поднимает угрозу, враги прочнее, награда больше', () => {
    base({ chapter: 4, turrets: 5 });
    const { reports } = waves(8);
    expect(reports[0]).toMatchObject({ power: 1, threatBefore: 0, threatAfter: 1 });
    expect(reports.map((r) => r.threatAfter)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(reports[7].power).toBeCloseTo(wavePower(4, 7));
    expect(reports[7].credits.gt(reports[3].credits)).toBe(true);
  }, 30_000);

  it('награда приходит на счёт и называет ту же сумму, что раздел «Бой»', () => {
    // Второй забег — тот же, но без награды: разница и есть она, а не поручения и достижения.
    const earned = (share: number) => {
      now = START;
      seedRandom(72);
      setTuningOverrides({ 'combat.wave_reward_share': share });
      base({ chapter: 4, turrets: 5, threat: 20 });
      const { reports } = waves(3);
      return { credits: S().currency.credits, named: reports.reduce((sum, r) => sum.add(r.credits), D(0)) };
    };
    const paid = earned(0.02);
    const free = earned(0);
    expect(free.named.toNumber()).toBe(0);
    expect(paid.named.toNumber()).toBeGreaterThan(300);
    expect(paid.credits.sub(free.credits).toNumber()).toBeCloseTo(paid.named.toNumber(), 3);
  }, 30_000);

  it('одна турель новичка: база не живёт с разбитым корпусом', () => {
    base({ chapter: 1, turrets: 1, veteran: false });
    const { reports, hull } = waves(25);
    // Без угрозы здесь 56 пробоин из 60 и средняя прочность 30 %.
    expect(reports.filter((r) => r.lostShare >= 1).length).toBeLessThanOrEqual(2);
    expect(hull).toBeGreaterThan(0.85);
    // Учебные волны: счёт угрозы на них не растёт.
    expect(reports[0].threatAfter).toBeLessThanOrEqual(0);
  }, 60_000);

  it('ночь со слабой обороной и чужой угрозой: через десяток волн корпус снова цел', () => {
    base({ chapter: 4, turrets: 2, threat: 300 });
    const { reports } = waves(12);
    expect(reports[0].lostShare).toBe(1);
    const after = waves(12);
    expect(after.reports.filter((r) => r.lostShare >= 1)).toEqual([]);
    expect(after.hull).toBeGreaterThan(0.85);
  }, 60_000);

  it('корабли у базы держат волну, которая без них проходит', () => {
    const force = () => [ship('dreadnought'), ship('dreadnought'), ship('cruiser')];
    base({ chapter: 7, turrets: 8 });
    const alone = heldPower(S());
    base({ chapter: 7, turrets: 8, ships: force() });
    const together = heldPower(S());
    expect(together).toBeGreaterThan(alone * 1.4);
    // Волна, которую турели одни не держат, а с флотом — держат.
    const threat = threatFor(7, together * 0.9);
    base({ chapter: 7, turrets: 8, threat });
    const bare = waves(3).reports.reduce((sum, r) => sum + r.lostShare, 0);
    base({ chapter: 7, turrets: 8, threat, ships: force() });
    const guarded = waves(3).reports.reduce((sum, r) => sum + r.lostShare, 0);
    expect(bare).toBeGreaterThan(0.5);
    expect(guarded).toBeLessThan(bare / 2);
  }, 30_000);
});

describe('сила волны и флот', () => {
  /*
   * Два флагмана за восемью турелями получали за волну от нуля до четырёх попаданий: проверка держалась на
   * удачном зерне и упала, когда шаг стал брать на одно случайное число меньше (bigplan 73). Крейсеры за
   * четырьмя турелями дают втрое и больше на любом зерне.
   */
  it.each([1, 2, 72])('враг сильной волны бьёт по кораблям больнее (зерно %i)', (seed) => {
    const wear = (power: number) => {
      now = START;
      seedRandom(seed);
      const ships = [ship('cruiser'), ship('cruiser')];
      base({ chapter: 7, turrets: 4, threat: threatFor(7, power), ships });
      waves(1);
      // Прочность растёт и с уровнем корабля, поэтому сравниваем долю.
      return S().fleet.ships.reduce((sum, x) => sum + 1 - x.hp.div(x.maxHp).toNumber(), 0);
    };
    const plain = wear(1);
    expect(plain).toBeGreaterThan(0);
    expect(wear(4)).toBeGreaterThan(plain * 2);
  }, 30_000);
});

describe('расчёт раздела «Бой» и настоящий бой', () => {
  it.each([
    ['две турели', { chapter: 1, turrets: 2 }],
    ['шесть турелей и щит', { chapter: 4, turrets: 6, shields: 1 }],
    ['восемь турелей и дредноут', { chapter: 7, turrets: 8, ships: [ship('dreadnought')] }],
  ] as [string, Setup][])('%s: слабее предела — чисто, вдвое сильнее — пробоина', (_name, setup) => {
    base(setup);
    const held = heldPower(S());
    /** Средняя потеря корпуса за волну такой силы: угрозу перед каждой ставим заново. */
    const loss = (power: number): number => {
      let sum = 0;
      for (let i = 0; i < 6; i++) {
        base({ ...setup, threat: threatFor(setup.chapter, power) });
        expect(nextWave(S())!.power).toBe(wavePower(setup.chapter, S().combat.threat));
        sum += waves(1).reports[0].lostShare;
      }
      return sum / 6;
    };
    expect(loss(held * 0.75)).toBeLessThan(0.06);
    expect(loss(held * 2)).toBeGreaterThan(0.4);
  }, 60_000);

  it('слово раздела совпадает с исходом: «хватает» — цел, «не хватит» — нет', () => {
    base({ chapter: 4, turrets: 6, threat: 4 });
    expect(nextWave(S())!.verdict).toBe('holds');
    expect(waves(1).reports[0].lostShare).toBeLessThan(0.03);
    base({ chapter: 4, turrets: 2, threat: 60 });
    expect(nextWave(S())!.verdict).toBe('breaks');
    expect(waves(1).reports[0].lostShare).toBeGreaterThan(0.5);
  }, 30_000);
});

describe('прогноз идущей волны (bigplan 73)', () => {
  /** Сыграть волну, спрашивая прогноз каждые пять секунд, и вернуть его ответы вместе с исходом. */
  const watch = (setup: Setup) => {
    base(setup);
    while (!S().combat.wave) step(0.2);
    const said: CurrentWave[] = [];
    for (let i = 0; S().combat.wave; i++) {
      if (i % 25 === 0) said.push(currentWave(S(), now)!);
      step(0.2);
    }
    return { said, lost: S().combat.lastWave!.lostShare * 100 };
  };

  it('держит — ни разу за волну не пугает, и корпус цел', () => {
    for (let i = 0; i < 4; i++) {
      const { said, lost } = watch({ chapter: 4, turrets: 6, threat: 4 });
      expect(lost).toBeLessThan(3);
      expect(said.length).toBeGreaterThan(3);
      for (const one of said) expect(one.verdict).toBe('holds');
    }
  });

  it('тост об атаке приходит, только когда оборона не держит', () => {
    const alarms = () => S().galaxies.notifications.filter((n) => n.type === 'attack').length;
    base({ chapter: 4, turrets: 6, threat: 4 });
    waves(2);
    expect(alarms()).toBe(0);
    base({ chapter: 1, turrets: 1 });
    waves(1);
    expect(alarms()).toBe(1);
  }, 20_000);

  it('не держит — говорит с первых секунд, а к концу называет потерю точно', () => {
    const { said, lost } = watch({ chapter: 1, turrets: 1 });
    expect(lost).toBeGreaterThan(30);
    for (const one of said) expect(one.verdict).not.toBe('holds');
    expect(Math.abs(said[0].hullLost - lost)).toBeLessThan(35);
    expect(Math.abs(said.at(-1)!.hullLost - lost)).toBeLessThan(8);
  });
});

describe('один ответ на все экраны (bigplan 77)', () => {
  const job = (seconds: number) => ({ kind: 'build' as const, buildingId: 'turret_mk1', startedAt: now, duration: seconds * 1000 });
  /** Стоит `standing` турелей и строятся ещё три, готовые через `seconds`; до волны — тридцать секунд. */
  const building = (standing: number, seconds: number) => {
    base({ chapter: 1, turrets: standing + 3 });
    set((s) => ({
      combat: { ...s.combat, nextWaveAt: now + 30_000 },
      grid: {
        ...s.grid,
        tileJobs: Object.fromEntries(
          Object.keys(s.grid.tiles).filter((k) => s.grid.tiles[k] === 'turret_mk1').slice(0, 3).map((k) => [k, job(seconds)]),
        ),
      },
    }));
  };

  it('турель, которая встанет до волны, в прогнозе уже стоит — и бой это подтверждает', () => {
    building(1, 40);
    expect(nextWave(S())!.verdict).not.toBe('holds');
    building(1, 16);
    const soon = heldPower(S());
    expect(nextWave(S())!.verdict).toBe('holds');
    expect(waves(1).reports[0].lostShare).toBeLessThan(0.03);
    base({ chapter: 1, turrets: 4 });
    expect(heldPower(S())).toBeCloseTo(soon, 6);
  });

  it('стройка посреди боя идущей волне не помогает', () => {
    building(0, 40);
    set((s) => ({ combat: { ...s.combat, nextWaveAt: now + 100 } }));
    step(0.2);
    expect(S().combat.wave).not.toBeNull();
    expect(currentWave(S(), now)).toMatchObject({ armed: false, verdict: 'breaks' });
  });

  it('корпус не теряет больше, чем в нём есть, хоть он и чинится прямо в бою', () => {
    base({ chapter: 1, turrets: 0, threat: 0 });
    set((s) => ({ aegis: { ...s.aegis, levels: { ...s.aegis.levels, auto_repair: 20 } } }));
    expect(nextWave(S())!.hullLost).toBeLessThanOrEqual(100);
    expect(nextWave(S())!.hullLost).toBeGreaterThan(50);
  });

  it('учебную волну сравнивают с учебной: «выдержит» значит, что держит она не меньше, чем придёт', () => {
    base({ chapter: 1, turrets: 1, veteran: false });
    const next = nextWave(S())!;
    expect(next).toMatchObject({ share: 0.25, verdict: 'holds' });
    expect(heldPower(S())).toBeLessThan(next.power);
    expect(heldPower(S(), next.share)).toBeGreaterThanOrEqual(next.power);
  });

  it('идёт бой — речь о нём, тихо — о следующей волне', () => {
    base({ chapter: 1, turrets: 1 });
    expect(facedWave(S(), now)).toEqual(nextWave(S()));
    while (!S().combat.wave) step(0.2);
    step(0.2);
    expect(facedWave(S(), now)).toEqual(currentWave(S(), now));
  });
});

describe('исход не зависит от длины шага', () => {
  it.each([
    ['держит', { chapter: 4, turrets: 6, threat: 10 }],
    ['пропускает', { chapter: 4, turrets: 3, shields: 1, threat: 40 }],
  ] as [string, Setup][])('%s: угроза и потери те же при 20, 10 и 5 шагах в секунду', (_name, setup) => {
    const fight = (perSecond: number) => {
      now = START;
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      base(setup);
      const { reports } = waves(4, 1 / perSecond);
      return { threat: S().combat.threat, lost: reports.reduce((sum, r) => sum + r.lostShare, 0) };
    };
    const twenty = fight(20);
    for (const perSecond of [10, 5]) {
      const other = fight(perSecond);
      expect(Math.abs(other.threat - twenty.threat), `угроза при ${perSecond}/с`).toBeLessThanOrEqual(1);
      expect(Math.abs(other.lost - twenty.lost), `потери при ${perSecond}/с`).toBeLessThan(0.15);
    }
  }, 60_000);
});

describe('забеги и старые партии', () => {
  it('сейв без угрозы открывается с нуля: развитая база получает прежнюю волну', () => {
    base({ chapter: 6, turrets: 3, threat: 50 });
    const save = JSON.parse(JSON.stringify(serializeGame(S())));
    for (const key of ['threat', 'wave', 'lastWave']) delete save.combat[key];
    const { combat } = deserializeGame(save);
    expect(combat).toMatchObject({ threat: 0, wave: null, lastWave: null });
    set(() => ({ combat: { ...combat, nextWaveAt: now + 1000 } }));
    expect(waves(1).reports[0]).toMatchObject({ power: 1, threatBefore: 0 });
  }, 30_000);

  it('новая партия, карта дня и новая планета начинают с нулевой угрозы', () => {
    base({ chapter: 6, turrets: 3, threat: 400 });
    S().startMap('map_crash_site');
    expect(S().combat.threat).toBe(0);
    base({ chapter: 6, turrets: 3, threat: 400 });
    S().startDailyRun('2026-12-24', 1);
    expect(S().combat).toMatchObject({ threat: 0, wave: null, lastWave: null });
    expect(nextWave(S())).toMatchObject({ chapter: 1, power: 1, share: 1 });
  });

  it('рост выключается в редакторе: при нуле волны паспортные', () => {
    setTuningOverrides({ 'combat.threat_growth': 0 });
    base({ chapter: 7, turrets: 6, threat: 500 });
    expect(waves(1).reports[0].power).toBe(1);
  }, 30_000);
});
