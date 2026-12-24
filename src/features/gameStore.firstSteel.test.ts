/**
 * Проба пробоя сталью (Scens/19, этап 2.2).
 *
 * Первая волна была на 600-й секунде, турель стоит 12 стали, а сталь — конец цепочки
 * «генератор → майнер → сборщик углерода → переработка (150 🔬) → плавильня». Игрок, который
 * идёт по цепочке без промедления, обязан успеть поставить турель до волны — иначе дедлайн
 * первой главы не «гонка», а гарантированный удар по корпусу. Здесь это проигрывается на
 * настоящем сторе жадным ботом: каждые пять секунд он делает первое доступное из списка и
 * держит излишек энергии не ниже 2,5 ⚡/с — так играет тот, кто смотрит на чип энергобаланса.
 *
 * Что проба нашла (29.09.2026): бот, ставивший генераторы только при дефиците, ждал плавильню
 * (400 ⚡) семь минут при излишке ~1 ⚡/с, а турель за 550 ⚡ не мог купить вообще — стартовый
 * лимит накопителя 500. Турель подешевела до 450 ⚡, а лог ниже печатает, где узко сейчас.
 *
 * Тест характеризационный: он печатает секунды первой стали и турели и краснеет, если турель
 * не успевает до волны. Изменил цены, ставки или награды — увидишь здесь.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { getBasePos } from '../core/systems/baseGrid';
import { FIRST_WAVE_DELAY_SECONDS, SPAWN_INTERVAL_SECONDS, WAVE_DURATION_SECONDS } from '../core/constants/combatParams';
import { isBuildCategoryOpen } from '../core/constants/chapters';
import { D } from '../core/math/format';
import { scenarioGoal } from '../core/systems/scenarioGoal';
import { availableScenarioSteps, isFirstWaveNear } from '../core/constants/scenario';

const FRAME = 0.1;
const S = () => useGameStore.getState();
let clock = 0;
const run = (sec: number) => {
  for (let i = 0; i < sec / FRAME; i++) {
    vi.advanceTimersByTime(FRAME * 1000);
    S().tick(FRAME);
    clock += FRAME;
  }
};
const key = (x: number, y: number) => `${x},${y}`;
const placed = () => Object.keys(S().grid.tiles).length;
const count = (id: string) => Object.values(S().grid.tiles).filter((t) => t === id).length;
const place = (id: string, x: number, y: number) => {
  const n = placed();
  S().selectBuild(null);
  S().selectBuild(id);
  S().placeSelectedBuildAt({ x, y });
  return placed() === n + 1;
};
// Клетка базы не занята в `tiles`, но постановка на неё молча отказывает: без этой проверки
// бот бился в базу до конца пробы (ближайшая к центру жила — рядом с базой).
const isFree = (x: number, y: number) => {
  const g = S().grid;
  const b = getBasePos(g);
  return (
    x >= 0 && y >= 0 && x < g.width && y < g.height &&
    !(x === b.x && y === b.y) && !g.tiles[key(x, y)] && !g.deposits?.[key(x, y)]
  );
};

/** Ближайшие к центру свободные жилы данного типа. */
function depositsOf(type: string) {
  const g = S().grid;
  const bx = g.width >> 1;
  const by = g.height >> 1;
  return Object.entries(g.deposits ?? {})
    .filter(([k, d]) => d === type && !g.tiles[k])
    .map(([k]) => k.split(',').map(Number) as [number, number])
    .sort((a, b) => Math.abs(a[0] - bx) + Math.abs(a[1] - by) - Math.abs(b[0] - bx) - Math.abs(b[1] - by));
}
function freeAround(x: number, y: number, radius = 2): [number, number][] {
  const out: [number, number][] = [];
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dy = -radius; dy <= radius; dy++) {
      if ((dx || dy) && Math.abs(dx) + Math.abs(dy) <= radius && isFree(x + dx, y + dy)) out.push([x + dx, y + dy]);
    }
  }
  return out;
}

/**
 * Из свободных клеток — ближайшая к базе. Плавильня в семи клетках от базы работает, но сталь
 * остаётся в ней: доставка туда не достаёт. Бот брал просто первую клетку ромба, и если жила руды
 * лежала с края, проба краснела от раскладки карты, а не от баланса.
 */
const nearestToBase = (spots: [number, number][]) => {
  const b = getBasePos(S().grid);
  const far = ([x, y]: [number, number]) => Math.hypot(x - b.x, y - b.y);
  return [...spots].sort((p, q) => far(p) - far(q))[0];
};

// Каждой пробе — свой день: редкие подсистемы тика помнят время прошлого запуска в модуле, и с
// часами, отведёнными назад, шаги цепочки не проверялись бы первые минуты.
let day = 0;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-29T12:00:00Z').getTime() + day++ * 86_400_000);
  clock = 0;
  S().resetGame();
});

/** Вкладка «Оборона» открыта цепочкой — иначе живому игроку турель негде взять. */
const defenseOpen = () => isBuildCategoryOpen('defense', 0, { ...S().scenario, waveNear: isFirstWaveNear(S().combat, Date.now()) });

/**
 * Игрок, идущий по цепочке: каждый вызов — одно первое доступное действие из списка.
 * Жадный забирает награды поручений, живой о них не знает.
 */
function makeBot({ claimQuests }: { claimQuests: boolean }) {
  const ore = depositsOf('ore');
  const carbon = depositsOf('carbon');
  expect(ore.length).toBeGreaterThan(0);
  expect(carbon.length).toBeGreaterThan(0);
  const anchor = ore[0];
  const log = { smelterAt: -1, turretAt: -1, secondTurretAt: -1, researchAt: -1, lastTurretFail: '' };

  const step = () => {
    // Награды за поручения игрок забирает кнопкой; с тех пор как постройка списывает кредиты
    // (аудит 12.2026, п. 72), без них на турель не хватает. Раздел открывает шаг «Исследования».
    if (claimQuests) for (const quest of S().quests.activeQuests) if (quest.isCompleted) S().claimQuestReward(quest.id);
    const s = S();
    const energy = s.resources.energy.amount.toNumber();
    const surplus = s.energyProduction.sub(s.energyConsumption).toNumber();
    // 1. Первый генератор — у жилы руды.
    if (count('generator_mk1') === 0) {
      const [x, y] = freeAround(anchor[0], anchor[1])[0];
      return place('generator_mk1', x, y);
    }
    // 2. Излишек энергии меньше 2,5 ⚡/с — ещё генератор (радиус 3 держит соседей).
    if (surplus < 2.5 && count('generator_mk1') < 14) {
      const spot = freeAround(anchor[0], anchor[1], 3)[0];
      if (spot) return place('generator_mk1', spot[0], spot[1]);
    }
    // 3. Два майнера на руде.
    if (count('miner_mk1') < 2 && energy >= 100) {
      const tile = ore.find(([x, y]) => !s.grid.tiles[key(x, y)]);
      if (tile) return place('miner_mk1', tile[0], tile[1]);
    }
    // 4. Переработка за 150 🔬 (награды шагов цепочки).
    if (!s.research.technologies.basic_processing && s.currency.researchPoints.toNumber() >= 150) {
      s.researchTechnology('basic_processing');
      if (S().research.technologies.basic_processing) log.researchAt = clock;
      return true;
    }
    // 5. Сборщик углерода на своей жиле — со своим генератором рядом.
    if (count('carbon_harvester_mk1') === 0 && energy >= 140) {
      const [cx, cy] = carbon[0];
      const near = freeAround(cx, cy);
      const hasPower = Object.entries(s.grid.tiles).some(
        ([k, id]) => id === 'generator_mk1' && Math.abs(Number(k.split(',')[0]) - cx) + Math.abs(Number(k.split(',')[1]) - cy) <= 3,
      );
      if (!hasPower && near[0]) return place('generator_mk1', near[0][0], near[0][1]);
      return place('carbon_harvester_mk1', cx, cy);
    }
    // 6. Плавильня рядом с рудой.
    if (s.research.technologies.basic_processing && count('steel_smelter_mk1') === 0) {
      const spot = nearestToBase(freeAround(anchor[0], anchor[1], 5));
      if (spot && place('steel_smelter_mk1', spot[0], spot[1])) {
        log.smelterAt = clock;
        return true;
      }
    }
    // 7. Турель. Радиус 5, а не 3: ромб радиуса 3 вокруг жилы (24 клетки) генераторы и майнеры
    // иногда заполняют целиком, и «клетка нет» роняло пробу в зависимости от раскладки.
    if (count('turret_mk1') === 0 && defenseOpen() && s.resources.steel.amount.toNumber() >= 12) {
      const spot = freeAround(anchor[0], anchor[1], 5)[0];
      if (spot && place('turret_mk1', spot[0], spot[1])) {
        log.turretAt = clock;
        return true;
      }
      log.lastTurretFail = `t=${clock.toFixed(0)} сталь ${s.resources.steel.amount.toFixed(1)} ⚡${energy.toFixed(0)} клетка ${spot ? spot.join(',') : 'нет'} ₡${s.currency.credits.toFixed(0)}`;
    }
    // 8. Вторая турель, когда её попросит карточка цели (bigplan 73): сперва накопитель, потом она сама.
    if (scenarioGoal(s).stepId === 'second_turret') {
      const spot = freeAround(anchor[0], anchor[1], 6)[0];
      if (!spot) return false;
      if (surplus < 6 && place('generator_mk1', spot[0], spot[1])) return true;
      if (count('battery_mk1') === 0) return place('battery_mk1', spot[0], spot[1]);
      if (place('turret_mk1', spot[0], spot[1])) {
        log.secondTurretAt = clock;
        return true;
      }
    }
    return false;
  };

  return { step, log };
}

const describeRun = () => {
  const r = S().resources;
  return (
    `t=${clock.toFixed(0)} ⚡${r.energy.amount.toFixed(0)}/${r.energy.max.toFixed(0)} излишек ${S().energyProduction.sub(S().energyConsumption).toFixed(1)}/с ` +
    `руда ${r.ore.amount.toFixed(0)} угл ${r.carbon.amount.toFixed(0)} сталь ${r.steel.amount.toFixed(1)} ₡${S().currency.credits.toFixed(0)} ` +
    `ген ${count('generator_mk1')} майн ${count('miner_mk1')} сб ${count('carbon_harvester_mk1')} плав ${count('steel_smelter_mk1')}`
  );
};

/** Самая низкая прочность корпуса и число врагов за волну; возвращается, когда волна отбита. */
const playWave = (act?: () => void) => {
  const from = S().stats.attacksDefended;
  const seen = new Set<string>();
  let hull = S().combat.baseHp.toNumber();
  for (let t = 0; t < 600 && S().stats.attacksDefended === from && hull > 0; t++) {
    if (t % 30 === 0) act?.();
    run(1);
    hull = Math.min(hull, S().combat.baseHp.toNumber());
    for (const enemy of S().combat.enemies) seen.add(enemy.id);
  }
  return { hull, enemies: seen.size };
};

const secondsToWave = () => (S().combat.nextWaveAt - Date.now()) / 1000;

describe('первая волна забега против честной цепочки', () => {
  it('жадный бот по цепочке ставит турель до первой волны', { timeout: 120_000 }, () => {
    const { step, log } = makeBot({ claimQuests: true });
    const waveAt = secondsToWave();
    let firstSteelAt = -1;

    while (clock < 900 && log.turretAt < 0) {
      step();
      run(5);
      if (firstSteelAt < 0 && S().resources.steel.amount.toNumber() > 0) firstSteelAt = clock;
      if (Math.round(clock) % 60 === 0) console.log(describeRun());
    }

    console.log(
      `[проба] волна на ${waveAt.toFixed(0)} с; переработка ${log.researchAt.toFixed(0)} с; плавильня ${log.smelterAt.toFixed(0)} с; ` +
        `первая сталь ${firstSteelAt.toFixed(0)} с; турель ${log.turretAt.toFixed(0)} с; зданий ${placed()}` +
        (log.turretAt < 0 && log.lastTurretFail ? `; последний отказ турели: ${log.lastTurretFail}` : ''),
    );

    expect(firstSteelAt).toBeGreaterThan(0);
    expect(log.turretAt).toBeGreaterThan(0);
    // Прежний порог — десять минут: жадный бот укладывается в него и без новой отсрочки.
    expect(log.turretAt).toBeLessThan(FIRST_WAVE_DELAY_SECONDS.get());
  });

  /*
   * ЖИВОЙ ИГРОК (bigplan 71). Читает подсказки, думает полминуты между действиями и о поручениях
   * не знает. На прежних числах сталь у него появлялась вместе с волной, корпус падал со 100 до 0,
   * и дальше волны каждые две минуты добивали станцию, которая сама уже ничего не выпускала.
   */
  it('живой игрок по целям встречает первую волну с турелью, и пять первых волн корпус держит', { timeout: 240_000 }, () => {
    const { step, log } = makeBot({ claimQuests: false });
    while (clock < 1800 && log.turretAt < 0 && S().combat.waveEndsAt === 0) {
      step();
      run(30);
      if (Math.round(clock) % 120 === 0) console.log(describeRun());
    }
    console.log(`[живой игрок] плавильня ${log.smelterAt.toFixed(0)} с; турель ${log.turretAt.toFixed(0)} с; ${log.lastTurretFail}`);

    expect(log.turretAt, 'турель до первой волны').toBeGreaterThan(0);
    expect(S().combat.waveEndsAt).toBe(0);

    const waves = [playWave(step), playWave(step), playWave(step)];
    console.log('[живой игрок] волны:', waves.map((w) => `врагов ${w.enemies}, корпус ${w.hull.toFixed(0)}`).join('; '));
    expect(waves[0].enemies).toBeLessThan(waves[1].enemies);
    expect(waves[1].enemies).toBeLessThan(waves[2].enemies);
    for (const wave of waves) expect(wave.hull).toBeGreaterThan(30);

    // Четвёртая — первая полная. С одной турелью она сводила корпус к нулю, и пятая тоже (bigplan 73).
    const full = [playWave(step), playWave(step)];
    console.log(
      `[живой игрок] вторая турель ${log.secondTurretAt.toFixed(0)} с; полные волны:`,
      full.map((w) => `врагов ${w.enemies}, корпус ${w.hull.toFixed(0)}`).join('; '),
    );
    expect(log.secondTurretAt, 'вторая турель по цели').toBeGreaterThan(0);
    expect(S().scenario.completedIds).toContain('second_turret');
    for (const wave of full) expect(wave.hull).toBeGreaterThan(0);
  });

  it('без турели первая волна всё-таки приходит, но не раньше двадцати минут', () => {
    expect(secondsToWave()).toBeCloseTo(1200, 0);
  });

  it('карта дня у всех одна: в ней отсрочка прежняя', () => {
    S().startDailyRun('2026-12-24', 42);
    expect(secondsToWave()).toBeCloseTo(FIRST_WAVE_DELAY_SECONDS.get(), 0);
  });

  it('со второй главы ничего не облегчено: десять минут и полная волна', { timeout: 120_000 }, () => {
    useGameStore.setState((s) => ({
      currency: { ...s.currency, credits: s.currency.credits.add(D(5e6)) },
      scenario: { ...s.scenario, completedIds: availableScenarioSteps(0).map((step) => step.id) },
    }));
    S().performPrestige();
    expect(S().prestige.prestigeCount).toBe(1);
    expect(secondsToWave()).toBeCloseTo(FIRST_WAVE_DELAY_SECONDS.get(), 0);

    // Волна во всю длину: по врагу каждые SPAWN_INTERVAL_SECONDS, без скидки новичку.
    useGameStore.setState((s) => ({ combat: { ...s.combat, nextWaveAt: Date.now() }, stats: { ...s.stats, attacksDefended: 0 } }));
    const full = Math.floor(WAVE_DURATION_SECONDS.get() / SPAWN_INTERVAL_SECONDS.get());
    expect(playWave().enemies).toBeGreaterThanOrEqual(full);
  });
});
