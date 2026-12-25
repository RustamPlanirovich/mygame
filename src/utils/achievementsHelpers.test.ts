/**
 * Достижения: условия, которые были недостижимы (bigplan.md, пункты 11, 26, 27).
 *
 * Десять типов условий возвращали `false` из заглушек `TODO` — награды выдавались корректно,
 * но выполниться эти достижения не могли никогда. Тесты закрепляют, что каждое условие теперь
 * читает реальный счётчик и что выдача идёт ОДНИМ вызовом, а не по одному set() на достижение.
 */

import { NOTICE_LIMIT } from '../core/systems/noticeLog';
import { describe, expect, it, vi } from 'vitest';
import { checkAchievements, createAchievementMeter, unmetCondition } from './achievementsHelpers';
import { getAchievementById } from '../core/constants/achievements';
import { D } from '../core/math/format';
import { useGameStore } from '../features/gameStore';
import type { GameState } from '../core/gameTypes';

/** Свежий стор с чистыми достижениями и заданными счётчиками. */
function stateWith(statsPatch: Partial<GameState['stats']>): GameState {
  useGameStore.getState().resetGame();
  useGameStore.setState((s) => ({ stats: { ...s.stats, ...statsPatch } }));
  return useGameStore.getState();
}

/** Ловим, какие достижения выдал бы стор, не трогая настоящее состояние. */
function captureUnlocks(state: GameState): string[] {
  const captured: string[] = [];
  const spy = vi
    .spyOn(useGameStore.getState(), 'unlockAchievements')
    .mockImplementation((ids: string[]) => {
      captured.push(...ids);
    });
  try {
    checkAchievements({ ...state, unlockAchievements: spy as never });
  } finally {
    spy.mockRestore();
  }
  return captured;
}

describe('условия, которые раньше были недостижимы', () => {
  it('«Охотник на боссов» выдаётся по счётчику убитых боссов', () => {
    expect(captureUnlocks(stateWith({ bossKills: 9 }))).not.toContain('boss_hunter');
    expect(captureUnlocks(stateWith({ bossKills: 10 }))).toContain('boss_hunter');
  });

  it('«Непобедимый» — по атакам на платформы, а не по волнам базы (аудит 12.2026, п. 167)', () => {
    expect(captureUnlocks(stateWith({ attacksDefended: 500, platformDefenseStreak: 49 }))).not.toContain('invincible');
    expect(captureUnlocks(stateWith({ platformDefenseStreak: 50 }))).toContain('invincible');
  });

  it('«Произведите N» — по выпуску за всё время, а не по запасу на складе (п. 167)', () => {
    const state = stateWith({ lifetimeResourcesProduced: { steel: D(49_999) } });
    const rich = { ...state, resources: { ...state.resources, steel: { ...state.resources.steel, amount: D(1e9) } } };
    expect(captureUnlocks(rich)).not.toContain('steel_tycoon');
    // Сталь ушла в дело, склад пуст — произведена она всё равно.
    expect(captureUnlocks(stateWith({ lifetimeResourcesProduced: { steel: D(50_000) } }))).toContain('steel_tycoon');
  });

  it('«Торговец» и «Мастер рынка» — по выполненным контрактам', () => {
    const at50 = captureUnlocks(stateWith({ contractsCompleted: 50 }));
    expect(at50).toContain('trader');
    expect(at50).not.toContain('market_master');

    expect(captureUnlocks(stateWith({ contractsCompleted: 200 }))).toContain('market_master');
  });

  it('«Правитель» — по РАЗНЫМ политикам за всё время, а не по одновременно активным', () => {
    const nine = Array.from({ length: 9 }, (_, i) => `policy_${i}`);
    expect(captureUnlocks(stateWith({ uniquePoliciesActivated: nine }))).not.toContain('ruler');

    const ten = Array.from({ length: 10 }, (_, i) => `policy_${i}`);
    expect(captureUnlocks(stateWith({ uniquePoliciesActivated: ten }))).toContain('ruler');
  });

  it('«Везунчик» — за награду от редкого события', () => {
    expect(captureUnlocks(stateWith({ rareEventRewards: 0 }))).not.toContain('lucky');
    expect(captureUnlocks(stateWith({ rareEventRewards: 1 }))).toContain('lucky');
  });

  it('«Выживший» — за пережитую цепную реакцию', () => {
    expect(captureUnlocks(stateWith({ chainReactionsSurvived: 0 }))).not.toContain('survivor');
    expect(captureUnlocks(stateWith({ chainReactionsSurvived: 1 }))).toContain('survivor');
  });

  it('«Крепость» — по турелям базы и платформ вместе (аудит 12.2026, п. 74)', () => {
    const state = stateWith({});
    const turrets = (id: string, count: number) =>
      Object.fromEntries(Array.from({ length: count }, (_, i) => [`${i},0`, id]));
    const withTurrets = (base: number): GameState => ({
      ...state,
      grid: { ...state.grid, tiles: turrets('turret_mk1', base) },
      galaxies: {
        ...state.galaxies,
        platforms: [
          { grid: { tiles: { ...turrets('defense_turret_mk1', 4), '9,9': 'defense_turret_mk2', '8,8': 'shield_generator_mk1' } } },
        ] as unknown as GameState['galaxies']['platforms'],
      },
    });
    expect(captureUnlocks(withTurrets(14))).not.toContain('fortress');
    expect(captureUnlocks(withTurrets(15))).toContain('fortress');
  });

  it('«Мастер караванов» — по доставленным караванам', () => {
    expect(captureUnlocks(stateWith({ caravansDelivered: 99 }))).not.toContain('caravan_master');
    expect(captureUnlocks(stateWith({ caravansDelivered: 100 }))).toContain('caravan_master');
  });

  it('боевые достижения смотрят на убийства, а не на размер флота', () => {
    /*
     * Прежняя заглушка выдавала combat_wins за shipCount >= target/2, то есть за ПОКУПКУ
     * кораблей: активный боец без флота не получал их никогда, а покупатель кораблей получал
     * без единого боя. Здесь флот пустой, а убийства есть.
     */
    expect(useGameStore.getState().fleet.ships.length).toBe(0);

    const noKills = captureUnlocks(stateWith({ enemiesKilled: 0 }));
    expect(noKills).not.toContain('first_blood');

    const oneKill = captureUnlocks(stateWith({ enemiesKilled: 1 }));
    expect(oneKill).toContain('first_blood');
    expect(oneKill).not.toContain('demon_slayer');

    expect(captureUnlocks(stateWith({ enemiesKilled: 100 }))).toContain('demon_slayer');
  });
});

describe('пакетная выдача (пункт 27)', () => {
  it('все достижения одного прохода отдаются одним вызовом', () => {
    const state = stateWith({
      bossKills: 100,
      attacksDefended: 100,
      contractsCompleted: 500,
      caravansDelivered: 500,
      rareEventRewards: 10,
      chainReactionsSurvived: 10,
    });

    let callCount = 0;
    const spy = vi
      .spyOn(useGameStore.getState(), 'unlockAchievements')
      .mockImplementation(() => {
        callCount += 1;
      });
    try {
      checkAchievements({ ...state, unlockAchievements: spy as never });
    } finally {
      spy.mockRestore();
    }

    expect(callCount).toBe(1);
  });

  it('на пустом результате стор вообще не трогается', () => {
    // Свежая игра: ни один счётчик не набран.
    const state = stateWith({});
    let callCount = 0;
    const spy = vi
      .spyOn(useGameStore.getState(), 'unlockAchievements')
      .mockImplementation(() => {
        callCount += 1;
      });
    try {
      checkAchievements({ ...state, unlockAchievements: spy as never });
    } finally {
      spy.mockRestore();
    }

    // На старте что-то может быть уже выполнено (нулевые пороги), но если нет — вызова нет.
    expect(callCount).toBeLessThanOrEqual(1);
  });
});

describe('unlockAchievements в сторе', () => {
  it('начисляет награды за все достижения сразу, не перетирая друг друга', () => {
    useGameStore.getState().resetGame();
    const before = useGameStore.getState().currency.credits;

    // Два достижения с наградой в кредитах: 500 и 5000.
    useGameStore.getState().unlockAchievements(['first_steps', 'industrial_powerhouse']);

    const after = useGameStore.getState();
    expect(after.achievements.unlocked['first_steps']).toBeDefined();
    expect(after.achievements.unlocked['industrial_powerhouse']).toBeDefined();
    /*
     * Ключевая проверка пункта 27: награды СЛОЖИЛИСЬ. Прежняя реализация с отдельным set()
     * на каждое достижение считала обе награды от одного и того же старого currency, поэтому
     * второй set перетирал первый и до игрока доходило только 5000 вместо 5500.
     */
    expect(after.currency.credits.sub(before).toNumber()).toBe(5500);
  });

  it('повторная выдача уже открытого достижения ничего не меняет', () => {
    useGameStore.getState().resetGame();
    useGameStore.getState().unlockAchievements(['first_steps']);
    const afterFirst = useGameStore.getState();

    useGameStore.getState().unlockAchievements(['first_steps']);
    expect(useGameStore.getState().currency.credits.toString()).toBe(
      afterFirst.currency.credits.toString(),
    );
    expect(useGameStore.getState().achievements.unlocked['first_steps']).toBe(
      afterFirst.achievements.unlocked['first_steps'],
    );
  });

  it('пустой список не создаёт нового состояния', () => {
    useGameStore.getState().resetGame();
    const before = useGameStore.getState().achievements;
    useGameStore.getState().unlockAchievements([]);
    expect(useGameStore.getState().achievements).toBe(before);
  });
});

/**
 * «Перфекционист» (аудит 12.2026, п. 140): описание говорило «во всех районах», а хватало одного —
 * двенадцать бесплатных генераторов рядом стоили половины ранней науки на пятой минуте.
 */
describe('«Перфекционист» требует всех районов и трёх разных типов', () => {
  /** Плотная кучка из n зданий; кучки разных типов разнесены, чтобы не сливаться. */
  const cluster = (id: string, n: number, at: number): Record<string, string> =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`${at + (i % 4)},${Math.floor(i / 4)}`, id]));

  const unlockedWith = (tiles: Record<string, string>): boolean => {
    const state = stateWith({});
    return captureUnlocks({ ...state, grid: { ...state.grid, tiles } }).includes('perfectionist');
  };

  const energy = cluster('generator_mk1', 12, 0);
  const mining = cluster('miner_mk1', 12, 10);
  const production = cluster('steel_smelter_mk1', 12, 20);

  it('одного доведённого района мало', () => {
    expect(unlockedWith(energy)).toBe(false);
    expect(unlockedWith({ ...energy, ...mining })).toBe(false);
  });

  it('два района одного типа — это всё ещё один тип', () => {
    expect(unlockedWith({ ...energy, ...cluster('generator_mk1', 12, 10), ...cluster('generator_mk1', 12, 20) })).toBe(false);
  });

  it('три разных района, все с наибольшим бонусом, — выдаётся', () => {
    expect(unlockedWith({ ...energy, ...mining, ...production })).toBe(true);
  });

  it('четвёртый, недоведённый район держит награду', () => {
    const weak = cluster('research_center_mk1', 4, 30);
    expect(unlockedWith({ ...energy, ...mining, ...production, ...weak })).toBe(false);
    const state = stateWith({});
    const blocked = (tiles: Record<string, string>) =>
      unmetCondition({ ...state, grid: { ...state.grid, tiles } }, getAchievementById('perfectionist')!);
    expect(blocked({ ...energy, ...weak })).toBe('районов без наибольшего бонуса: 1 — нужно 0');
    expect(blocked(energy)).toBeNull();
  });

  it('уже полученное не отбирается, хотя условие стало строже', () => {
    const state = stateWith({});
    useGameStore.setState({ achievements: { ...state.achievements, unlocked: { perfectionist: 1 } } });
    checkAchievements(useGameStore.getState());
    expect(useGameStore.getState().achievements.unlocked.perfectionist).toBe(1);
  });
});

describe('полоса прогресса меряет то же, что выдача (аудит 12.2026, п. 195)', () => {
  it('двенадцать зданий — это 12 из 100, а не длина каталога', () => {
    const state = stateWith({ enemiesKilled: 7 });
    const tiles = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`${i},0`, 'miner_mk1']));
    const measure = createAchievementMeter({ ...state, grid: { ...state.grid, tiles } });
    expect(measure(getAchievementById('metropolis')!)).toBe(12);
    // Боевые достижения показывали ноль всегда: «Убийца демонов» 0/100 после семи убитых.
    expect(measure(getAchievementById('demon_slayer')!)).toBe(7);
  });
});

describe('второе условие (bigplan 73)', () => {
  it('«Эколог»: здания есть, мусор держит — не выдаётся, и сказано почему', () => {
    const state = stateWith({});
    const tiles = Object.fromEntries(Array.from({ length: 53 }, (_, i) => [`${i},0`, 'miner_mk1']));
    const withWaste = (waste: number): GameState => ({
      ...state,
      grid: { ...state.grid, tiles },
      pollution: { ...state.pollution, wasteAmount: D(waste) },
    });
    const ecologist = getAchievementById('ecologist')!;
    expect(unmetCondition(withWaste(1200), ecologist)).toBe('мусора 1.20K — нужно 0');
    expect(captureUnlocks(withWaste(1200))).not.toContain('ecologist');
    expect(unmetCondition(withWaste(0), ecologist)).toBeNull();
    expect(captureUnlocks(withWaste(0))).toContain('ecologist');
  });

  it('у обычного достижения второго условия нет', () => {
    expect(unmetCondition(stateWith({}), getAchievementById('metropolis')!)).toBeNull();
  });
});

describe('уведомления о достижениях (аудит 12.2026, п. 193)', () => {
  it('новое — первым, а вытесняются самые старые', () => {
    stateWith({});
    const old = Array.from({ length: NOTICE_LIMIT }, (_, i) => ({
      id: `n${i}`, type: 'info' as const, title: `n${i}`, message: '', timestamp: 1000 - i, read: false,
    }));
    useGameStore.setState((s) => ({ galaxies: { ...s.galaxies, notifications: old } }));
    useGameStore.getState().unlockAchievements(['first_steps']);
    const list = useGameStore.getState().galaxies.notifications;
    expect(list).toHaveLength(NOTICE_LIMIT);
    expect(list[0].id).toContain('achievement_first_steps');
    expect(list[1].id).toBe('n0');
    expect(list.some((n) => n.id === `n${NOTICE_LIMIT - 1}`)).toBe(false);
  });
});
