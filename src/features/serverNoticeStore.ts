/**
 * СЛУЖЕБНЫЕ ВЕСТИ ОТ СЕРВЕРА, которым негде жить в игровых сторах (аудит 12.2026, пп. 98, 181):
 * блокировка аккаунта и «список объявлений изменился». Приходят из потока событий
 * (hooks/useServerStream.ts), показывает их AnnouncementBanner.
 */

import { create } from 'zustand';
import type { AccountBannedPayload } from '../utils/serverStream';

interface ServerNoticeState {
  /** Аккаунт заблокирован прямо во время игры. */
  ban: AccountBannedPayload | null;
  /** Растёт, когда объявления пора перечитать. */
  announcementsRevision: number;
  setBan: (ban: AccountBannedPayload | null) => void;
  refreshAnnouncements: () => void;
}

export const useServerNoticeStore = create<ServerNoticeState>((set) => ({
  ban: null,
  announcementsRevision: 0,
  setBan: (ban) => set((state) => (state.ban === ban ? state : { ban })),
  refreshAnnouncements: () => set((state) => ({ announcementsRevision: state.announcementsRevision + 1 })),
}));
