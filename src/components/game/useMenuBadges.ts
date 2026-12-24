import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useChatStore } from '../../features/chatStore';
import { selectContactBadge, useContactStore } from '../../features/contactStore';
import { useGameStore } from '../../features/gameStore';
import { selectPinnedOpenCount, usePlansStore } from '../../features/plansStore';
import { menuBadges, menuTotal } from '../../core/systems/menuBadges';
import type { MenuItemId } from '../../core/constants/menu';

/** Счётчики меню и их сумма для кнопки «Меню» — одни на меню, полосу и низ телефона (bigplan 73). */
export function useMenuBadges(): { badges: Partial<Record<MenuItemId, number>>; total: number } {
  const chat = useChatStore((s) => s.unread);
  // Ответ разработчика, а у персонала — вопросы игроков.
  const contact = useContactStore(selectContactBadge);
  // Закреплённые незакрытые пункты планов (пункт 37) — то, что игрок сам попросил не забыть.
  const plans = usePlansStore(selectPinnedOpenCount);
  const badges = useGameStore(useShallow((s) => menuBadges(s, { chat, contact, plans })));
  return useMemo(() => ({ badges, total: menuTotal(badges) }), [badges]);
}
