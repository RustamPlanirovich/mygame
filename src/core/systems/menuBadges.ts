/**
 * СЧЁТЧИКИ МЕНЮ: ЧТО ЖДЁТ ИГРОКА (bigplan 73).
 *
 * Счётчик на кнопке «Меню» — обещание: «зайди, там есть что забрать». В первой главе он показывал
 * «1» за готовое поручение, а самих «Поручений» в меню ещё не было. И наоборот: ежедневная награда и
 * накопленный контейнер ждали молча, хотя контейнеров хранится не больше двух. Поэтому правило одно
 * на меню и на полосу: считаем только открытое, и считаем всё, что можно забрать или сдать.
 */
import type { GameState, ResourceType } from '../gameTypes';
import { D } from '../math/format';
import { menuItemSection, type MenuItemId } from '../constants/menu';
import { missedCount, missedLinked } from './noticeLog';
import { canOpenSection, type SectionAccessState } from './sectionAccess';

export type MenuBadgeState = SectionAccessState & Pick<GameState, 'quests' | 'retention' | 'market' | 'grid' | 'galaxies'>;

/** Счётчики, которые живут вне партии: чат, «Связь», закреплённые планы, займы у срока (`loansDue.ts`). */
export interface OutsideBadges {
  chat: number;
  /** Непрочитанное в чате гильдии. */
  guild: number;
  contact: number;
  plans: number;
  finance: number;
}

/** Готов к сдаче — тем же правилом, что completeContract: всё лежит на складе базы. */
export function contractsReady(state: Pick<GameState, 'market' | 'grid'>): number {
  const stock = state.grid.buffers.base ?? {};
  return (state.market.contracts ?? []).filter((contract) =>
    Object.entries(contract.requirements).every(([id, need]) => D(stock[id as ResourceType] ?? 0).gte(need)),
  ).length;
}

/** Награда дня и контейнеры, которые копятся сами. */
function rewardsReady({ dailyLogin, timeBasedRewards }: GameState['retention']): number {
  const today = dailyLogin.rewards.some((reward) => reward.day === dailyLogin.currentDay && !reward.claimed) ? 1 : 0;
  return today + timeBasedRewards.containers.filter((container) => !container.collected).length;
}

/** Сколько чего ждёт. Закрытого раздела здесь нет: счётчик звал бы туда, куда нельзя войти. */
export function menuBadges(state: MenuBadgeState, outside: OutsideBadges): Partial<Record<MenuItemId, number>> {
  const all: Partial<Record<MenuItemId, number>> = {
    quests: state.quests.activeQuests.filter((quest) => quest.isCompleted && quest.isActive).length,
    rewards: rewardsReady(state.retention),
    contracts: contractsReady(state),
    // Сообщения, которые мелькнули без игрока.
    archive: missedCount(state.galaxies.notifications),
    ...outside,
    // Исключили, назначили, включили усиление — узнавали об этом, только открыв раздел (bigplan 77).
    guild: outside.guild + missedLinked(state.galaxies.notifications, 'guild').length,
  };
  return Object.fromEntries(
    Object.entries(all).filter(([id, count]) => {
      if (!count) return false;
      const section = menuItemSection(id as MenuItemId);
      return section === null || canOpenSection(state, section);
    }),
  );
}

/**
 * В число на «Меню» не входят: чаты, гильдия и «Журнал» — там копится всё время, счётчик не гас бы никогда; ответ разработчика —
 * у него своя зелёная метка, а «8» вместо «7» не говорило ничего (bigplan 77).
 */
const OUTSIDE_TOTAL: readonly string[] = ['chat', 'guild', 'archive', 'contact'];

/** Число на кнопке «Меню». `mentions` — новые сообщения чата, где игрока назвали по имени: их пропускать нельзя. */
export function menuTotal(badges: Partial<Record<MenuItemId, number>>, mentions = 0): number {
  return Object.entries(badges).reduce((sum, [id, count]) => (OUTSIDE_TOTAL.includes(id) ? sum : sum + (count ?? 0)), mentions);
}
