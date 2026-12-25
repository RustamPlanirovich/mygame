/**
 * Счётчик на «Меню» обещает: «зайди, там есть что забрать» (bigplan 73).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import { MENU_FOOTER, MENU_GROUPS, MENU_ICON, menuItemLabel } from '../constants/menu';
import { SECTION_LABEL } from '../constants/sectionLabels';
import type { GameState } from '../gameTypes';
import { D } from '../math/format';
import { menuBadges, menuTotal } from './menuBadges';

const S = () => useGameStore.getState();
const set = (patch: (s: GameState) => Partial<GameState>) => useGameStore.setState(patch(S()));
const none = { chat: 0, guild: 0, contact: 0, plans: 0, finance: 0 };
const unlock = (prestigeCount: number) =>
  set((s) => ({
    prestige: { ...s.prestige, prestigeCount },
    scenario: { ...s.scenario, unlockedAll: true },
  }));
const withQuestDone = () =>
  set((s) => ({
    quests: {
      ...s.quests,
      activeQuests: [{ id: 'q', isCompleted: true, isActive: true }] as unknown as GameState['quests']['activeQuests'],
    },
  }));

beforeEach(() => {
  S().resetGame();
  set((s) => ({
    retention: {
      ...s.retention,
      dailyLogin: { ...s.retention.dailyLogin, rewards: [] },
      timeBasedRewards: { ...s.retention.timeBasedRewards, containers: [] },
    },
    market: { ...s.market, contracts: [] },
    quests: { ...s.quests, activeQuests: [] },
  }));
});

describe('счётчики меню', () => {
  it('закрытый раздел не считается: счётчик звал бы туда, куда нельзя войти', () => {
    withQuestDone();
    expect(menuBadges(S(), none).quests).toBeUndefined();
    unlock(0);
    expect(menuBadges(S(), none).quests).toBe(1);
  });

  it('заём у срока зовёт в «Финансы», но не в закрытые', () => {
    expect(menuBadges(S(), { ...none, finance: 1 }).finance).toBeUndefined();
    unlock(3);
    expect(menuBadges(S(), { ...none, finance: 1 }).finance).toBe(1);
  });

  it('контракт считается, только когда всё нужное лежит на складе базы', () => {
    unlock(3);
    set((s) => ({
      market: {
        ...s.market,
        contracts: [{ id: 'c', requirements: { ore: D(100) } }] as unknown as GameState['market']['contracts'],
      },
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ore: '99' } } },
    }));
    expect(menuBadges(S(), none).contracts).toBeUndefined();
    set((s) => ({ grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ore: '100' } } } }));
    expect(menuBadges(S(), none).contracts).toBe(1);
  });

  it('награда дня и накопленные контейнеры складываются', () => {
    unlock(3);
    set((s) => ({
      retention: {
        ...s.retention,
        dailyLogin: {
          ...s.retention.dailyLogin,
          currentDay: 2,
          rewards: [
            { day: 1, claimed: true },
            { day: 2, claimed: false },
            { day: 3, claimed: false },
          ] as unknown as GameState['retention']['dailyLogin']['rewards'],
        },
        timeBasedRewards: {
          ...s.retention.timeBasedRewards,
          containers: [{ collected: false }, { collected: true }] as unknown as GameState['retention']['timeBasedRewards']['containers'],
        },
      },
    }));
    expect(menuBadges(S(), none).rewards).toBe(2);
  });

  it('завтрашняя награда не ждёт сегодня', () => {
    unlock(3);
    set((s) => ({
      retention: {
        ...s.retention,
        dailyLogin: {
          ...s.retention.dailyLogin,
          currentDay: 1,
          rewards: [
            { day: 1, claimed: true },
            { day: 2, claimed: false },
          ] as unknown as GameState['retention']['dailyLogin']['rewards'],
        },
      },
    }));
    expect(menuBadges(S(), none).rewards).toBeUndefined();
  });

  it('чат, «Журнал» и ответ разработчика видны у своих пунктов, но в сумму на «Меню» не входят', () => {
    unlock(3);
    const missed = { id: 'n', type: 'warning' as const, title: 'Жила пуста', message: '', timestamp: 1, read: false };
    set((s) => ({
      galaxies: { ...s.galaxies, notifications: [missed, { ...missed, id: 'r', read: true }] },
      // «Журнал» открывается с первой репликой ИКАРа.
      icarus: { ...s.icarus, log: [{ id: 'l' }] as unknown as GameState['icarus']['log'] },
    }));
    const badges = menuBadges(S(), { ...none, chat: 7, contact: 1, plans: 2 });
    expect(badges).toMatchObject({ chat: 7, contact: 1, archive: 1 });
    expect(menuTotal(badges)).toBe(2);
    // Назвали по имени — единственное, что из чата доходит до «Меню».
    expect(menuTotal(badges, 1)).toBe(3);
  });

  it('у «Гильдии» — непрочитанное в её чате и новости о ней: исключили, назначили, включили усиление', () => {
    const news = { id: 'srv_1', type: 'info' as const, title: 'Вас исключили', message: '', timestamp: 1, read: false, link: { to: 'guild', tab: 'find' } as const };
    set((s) => ({
      galaxies: { ...s.galaxies, notifications: [news, { ...news, id: 'srv_2', read: true }, { ...news, id: 'srv_3', link: { to: 'finance', tab: 'loans' } }] },
    }));
    expect(menuBadges(S(), { ...none, guild: 2 }).guild).toBeUndefined();
    unlock(3);
    const badges = menuBadges(S(), { ...none, guild: 2 });
    expect(badges.guild).toBe(3);
    expect(menuBadges(S(), none).guild).toBe(1);
    expect(menuTotal({ guild: 3 })).toBe(0);
  });
});

describe('меню целиком', () => {
  const items = [...MENU_GROUPS.flatMap((group) => group.items), ...MENU_FOOTER];

  it('каждый раздел игры — ровно в одном месте', () => {
    expect(new Set(items).size).toBe(items.length);
    const missing = (Object.keys(SECTION_LABEL) as (keyof typeof SECTION_LABEL)[]).filter((id) => id !== 'menu' && !items.includes(id));
    expect(missing).toEqual([]);
  });

  it('у пунктов есть своя подпись и свой значок', () => {
    const labels = items.map(menuItemLabel);
    expect(new Set(labels).size).toBe(labels.length);
    for (const id of items) {
      expect(menuItemLabel(id), id).toMatch(/^[А-ЯЁ]/);
      expect(MENU_ICON[id], id).toBeTruthy();
    }
    expect(new Set(items.map((id) => MENU_ICON[id])).size).toBe(items.length);
  });
});
