/**
 * Награды за концовки и честность улучшений престижа (bigplan 59).
 *
 * Раньше связи «награда → концовка» не было в данных: стор пускал к любой награде, если открыта
 * хоть одна концовка, а «Квантовая Оптимизация» продавалась без механики. Здесь — инварианты
 * данных и общей проверки, на которую опираются и кнопка панели, и действие стора.
 */
import { describe, expect, it } from 'vitest';
import {
  PRESTIGE_UPGRADES,
  canBuyPrestigeUpgrade,
  endingRewardUpgrade,
  prestigeRunMultipliers,
  shownPrestigeUpgrades,
} from './prestige';
import { ENDING_COUNT, GAME_ENDINGS, achievedEndingIds } from './megastructures';
import type { EndingId, PrestigeState, PrestigeUpgradeId } from '../gameTypes';

const ENDINGS = Object.keys(GAME_ENDINGS) as EndingId[];

function prestige(over: Partial<PrestigeState> = {}): PrestigeState {
  return {
    lifetimeQuantumPoints: 0,
    availableQuantumPoints: 10_000,
    prestigeCount: 0,
    upgrades: {},
    stats: {
      totalPlaytime: 0,
      totalCreditsEarned: null as never,
      totalResearchPoints: null as never,
      maxBuildingsBuilt: 0,
      endingsAchieved: [],
    },
    fastModeEnabled: false,
    ...over,
  } as PrestigeState;
}

describe('награды за концовки', () => {
  it('у каждой концовки ровно одна награда, и она указывает на неё', () => {
    const rewards = Object.values(PRESTIGE_UPGRADES).filter((u) => u.category === 'ending');
    expect(rewards).toHaveLength(ENDING_COUNT);
    for (const id of ENDINGS) {
      const reward = endingRewardUpgrade(id);
      expect(reward, id).toBeDefined();
      expect(rewards.filter((u) => u.endingId === id)).toHaveLength(1);
    }
  });

  it('награда открывается только своей концовкой', () => {
    for (const id of ENDINGS) {
      const reward = endingRewardUpgrade(id)!.id;
      const others = ENDINGS.filter((e) => e !== id);
      expect(canBuyPrestigeUpgrade(reward, prestige(), others).canBuy, reward).toBe(false);
      expect(canBuyPrestigeUpgrade(reward, prestige(), [id]).canBuy, reward).toBe(true);
    }
  });

  it('недоступная награда называет нужную концовку', () => {
    const check = canBuyPrestigeUpgrade('imperial_legacy', prestige(), []);
    expect(check.reason).toContain(GAME_ENDINGS.galactic_emperor.name);
  });
});

describe('улучшения без механики', () => {
  it('«Квантовая Оптимизация» не продаётся даже при всех условиях', () => {
    const check = canBuyPrestigeUpgrade(
      'quantum_auto_policies',
      prestige({ upgrades: { quantum_production: 1, quantum_energy: 1 } }),
      [],
    );
    expect(check.canBuy).toBe(false);
  });

  it('закрытое навсегда на вкладке не показывается, всё остальное — показывается (bigplan 73)', () => {
    const hidden = Object.keys(PRESTIGE_UPGRADES).filter((id) => !(shownPrestigeUpgrades() as string[]).includes(id));
    expect(hidden).toEqual(['quantum_auto_policies']);
  });

  it('ни одно улучшение не требует закрытого — иначе закрылось бы и оно', () => {
    for (const upgrade of Object.values(PRESTIGE_UPGRADES)) {
      for (const prerequisite of upgrade.prerequisites) {
        expect(PRESTIGE_UPGRADES[prerequisite].unavailableReason, `${upgrade.id} ← ${prerequisite}`).toBeUndefined();
      }
    }
  });
});

describe('achievedEndingIds', () => {
  const state = (past: EndingId[], current: EndingId[]) => ({
    prestige: { stats: { endingsAchieved: past } },
    endgame: { endings: Object.fromEntries(current.map((id) => [id, { unlocked: true }])) },
  });

  it('объединяет прошлые забеги и текущий, без повторов и в порядке данных', () => {
    expect(achievedEndingIds(state(['rebirth_cycle', 'liberator'], ['liberator', 'galactic_emperor']))).toEqual([
      'galactic_emperor',
      'liberator',
      'rebirth_cycle',
    ]);
  });

  it('пусто — пусто; неизвестный id и незавершённая концовка не считаются', () => {
    expect(achievedEndingIds(state([], []))).toEqual([]);
    expect(
      achievedEndingIds({
        prestige: { stats: { endingsAchieved: ['nonsense' as EndingId] } },
        endgame: { endings: { digital_god: { unlocked: false } } },
      }),
    ).toEqual([]);
  });
});

describe('prestigeRunMultipliers', () => {
  it('без улучшений — все множители 1', () => {
    const m = prestigeRunMultipliers(prestige());
    expect(Object.values(m).every((v) => v === 1)).toBe(true);
  });

  it('новый объект upgrades — новый результат: кэш не залипает после покупки', () => {
    const upgrades: Partial<Record<PrestigeUpgradeId, number>> = {};
    const before = prestigeRunMultipliers(prestige({ upgrades }));
    const after = prestigeRunMultipliers(prestige({ upgrades: { ...upgrades, quantum_production: 1 } }));
    expect(before.production).toBe(1);
    expect(after.production).toBeCloseTo(1.1, 9);
  });

  it('«Трансценденция» удваивает бонус, а не множитель целиком', () => {
    const m = prestigeRunMultipliers(
      prestige({ upgrades: { quantum_production: 1, quantum_transcendence: 1 } }),
    );
    expect(m.production).toBeCloseTo(1.2, 9);
  });
});
