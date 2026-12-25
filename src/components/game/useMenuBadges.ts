import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAdvisorStore } from '../../features/advisorStore';
import { unreadMentions, useChatStore } from '../../features/chatStore';
import { selectContactBadge, useContactStore } from '../../features/contactStore';
import { useFinanceStore } from '../../features/financeStore';
import { useGameStore } from '../../features/gameStore';
import { selectOwnName, useOwnNameStore } from '../../features/ownNameStore';
import { selectPinnedItems, usePlansStore } from '../../features/plansStore';
import { isItemDone } from '../../core/plans/planProgress';
import { useBuiltCount } from './plans/useBuiltCount';
import { loansWaiting } from '../../core/systems/loansDue';
import { menuBadges, menuTotal } from '../../core/systems/menuBadges';
import type { MenuItemId } from '../../core/constants/menu';
import { getUserId } from '../../utils/settingsApi';

/** Счётчики меню и их сумма для кнопки «Меню» — одни на меню, полосу и низ телефона (bigplan 73). */
export function useMenuBadges(): { badges: Partial<Record<MenuItemId, number>>; total: number } {
  const chat = useChatStore((s) => s.unread);
  const guild = useChatStore((s) => s.unreadBy.guild);
  const ownName = useOwnNameStore(selectOwnName);
  const mentions = useChatStore((s) => unreadMentions(s, getUserId(), ownName));
  // Ответ разработчика, а у персонала — вопросы игроков.
  const contact = useContactStore(selectContactBadge);
  // Закреплённые незакрытые пункты планов (пункт 37) — то, что игрок сам попросил не забыть.
  const pinned = usePlansStore(useShallow(selectPinnedItems));
  const built = useBuiltCount(pinned);
  const plans = pinned.filter((item) => !isItemDone(item, built)).length;
  const bankLoans = useFinanceStore((s) => s.loans);
  const playerLoans = useAdvisorStore((s) => s.myLoansAsBorrower);
  const badges = useGameStore(
    useShallow((s) =>
      menuBadges(s, { chat, guild, contact, plans, finance: loansWaiting(bankLoans, playerLoans, s.currency.credits, Date.now()) }),
    ),
  );
  return useMemo(() => ({ badges, total: menuTotal(badges, badges.chat ? mentions : 0) }), [badges, mentions]);
}
