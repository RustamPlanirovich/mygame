/**
 * Вопрос «точно?» перед необратимым действием — один на всю игру (аудит 12.2026, пп. 102, 127).
 *
 * Окно подтверждения в игре было, но каждый экран заводил для него своё состояние, поэтому там, где
 * поленились, действие шло сразу: снос, утилизация корабля, престиж. Здесь вопрос задаётся одной
 * строкой из любого места, в том числе из горячей клавиши, где своего компонента нет:
 *
 *   if (await askConfirm({ title: 'Снести?', message: '…' })) removeBuildingAt(coord);
 *
 * Само окно рисует `components/game/ConfirmHost.tsx`.
 */

import { create } from 'zustand';
import type { OutcomeBlock } from '../core/systems/restartSummary';
import { getCachedSettings } from '../utils/settingsApi';

export interface ConfirmRequest {
  title: string;
  message: string;
  /** Жёлтая строка над сообщением: почему, может быть, не стоит (bigplan 73). */
  warning?: string;
  /** Что получите, что уйдёт и что останется — тремя блоками под сообщением (bigplan 73). */
  blocks?: OutcomeBlock[];
  /** Последняя строка под блоками: «Отменить нельзя». */
  note?: string;
  /** Подпись кнопки согласия: глагол того, что произойдёт, а не «ОК». */
  confirmText: string;
  /** Подпись отказа, по умолчанию «Отмена». Нужна, когда сам вопрос об отмене: «Отмена / Отменить» — загадка. */
  cancelText?: string;
  /** `alert` — действие что-то уничтожает, кнопка красная. */
  type?: 'confirm' | 'warning' | 'alert';
}

interface ConfirmState {
  request: ConfirmRequest | null;
  answer: (agreed: boolean) => void;
}

/** Кто ждёт ответа. Вне состояния: это функция, а не данные для отрисовки. */
let pending: ((agreed: boolean) => void) | null = null;

export const useConfirmStore = create<ConfirmState>((set) => ({
  request: null,
  answer: (agreed) => {
    // Окно зовёт согласие и закрытие подряд — считается только первый ответ.
    const resolve = pending;
    pending = null;
    set({ request: null });
    resolve?.(agreed);
  },
}));

/** Спросить игрока. Новый вопрос поверх старого отвечает на старый «нет»: молча согласиться нельзя. */
export function askConfirm(request: ConfirmRequest): Promise<boolean> {
  useConfirmStore.getState().answer(false);
  return new Promise((resolve) => {
    pending = resolve;
    useConfirmStore.setState({ request });
  });
}

/**
 * Вопрос перед сносом и утилизацией — его игрок может отключить настройкой «Подтверждение сноса».
 *
 * Настройка лежала в игре давно и была включена, но её никто не читал: снос шёл с одного клика.
 * Не найдена (старые настройки без этого поля) — спрашиваем: лишний вопрос дешевле потерянного.
 */
export function askDestruction(request: ConfirmRequest): Promise<boolean> {
  if (getCachedSettings().gameplay?.confirmDestruction === false) return Promise.resolve(true);
  return askConfirm(request);
}
