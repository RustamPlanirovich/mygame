/**
 * Уведомления интерфейса: ответ на то, что игрок только что нажал.
 *
 * Сколько стоит на экране, решает очередь (core/systems/noticeQueue.ts), и срок идёт от показа: раньше таймер стартовал
 * здесь же, и сообщение, пришедшее под сигналом, гасло непоказанным (bigplan 77). Что получилось — остаётся в «Журнале».
 */

import { create } from 'zustand';
import type { GoalTarget } from '../core/systems/goalLinks';

type NotificationType = 'info' | 'success' | 'warning' | 'error';

export interface NoticeOptions {
  /** Куда ведёт нажатие и что на нём написано. */
  link?: GoalTarget;
  action?: string;
  /** Висит, пока не нажмут или не закроют: ответа разработчика ждут часами. */
  sticky?: boolean;
  /** Оставить ли в «Журнале». Без слова — остаётся всё, кроме отказов и подсказок. */
  log?: boolean;
}

export interface UiNotice extends NoticeOptions {
  id: string;
  message: string;
  type: NotificationType;
  /** Сколько стоит на экране, не меньше. */
  duration: number;
  at: number;
}

interface NotificationStore {
  notifications: UiNotice[];
  addNotification: (message: string, type?: NotificationType, duration?: number, options?: NoticeOptions) => void;
  removeNotification: (id: string) => void;
}

/** Без открытой игры плашки никто не показывает: копиться им незачем. */
const KEPT = 20;

export const useNotificationStore = create<NotificationStore>((set) => ({
  notifications: [],

  addNotification: (message, type = 'info', duration = 3000, options = {}) => {
    const at = Date.now();
    const id = `${at}-${Math.random().toString(36).slice(2)}`;
    set((state) => ({ notifications: [...state.notifications, { ...options, id, message, type, duration, at }].slice(-KEPT) }));
  },

  removeNotification: (id) => {
    set((state) => ({
      notifications: state.notifications.filter((n) => n.id !== id),
    }));
  },
}));

/** Попадает ли в «Журнал»: сделанное и то, что случилось само, — да, отказ на нажатие — нет. */
export const isLogged = ({ log, type }: Pick<UiNotice, 'log' | 'type'>): boolean => log ?? (type === 'success' || type === 'warning');

const add = (type: NotificationType) => (message: string, duration?: number, options?: NoticeOptions) =>
  useNotificationStore.getState().addNotification(message, type, duration, options);

// Утилиты для удобного вызова
export const notify = {
  info: add('info'),
  success: add('success'),
  warning: add('warning'),
  error: add('error'),
};
