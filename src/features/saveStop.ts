/**
 * Почему партия не записывается и что с этим сделать — одни слова на «Сохранения» и «Профиль» (bigplan 77).
 *
 * Пока строку держала другая вкладка, окно «Сохранения» спокойно писало «записывается сама каждые 30 секунд», а кнопка
 * «Сохранить» отвечала отказом: выйти из этого положения из него было нельзя.
 */
import { clockText } from '../core/i18n/saveTexts';
import type { SaveSession } from './saveRevision';

const CAUSE = {
  foreign: { why: 'партия открыта в другом месте', action: 'Выбрать, что оставить' },
  'slot-gone': { why: 'эту игру удалили', action: 'Что случилось' },
  'old-client': { why: 'игра обновилась, а вкладка открыта в старой версии', action: 'Обновить игру' },
  auth: { why: 'вход завершён', action: 'Войти снова' },
} as const;

/** null — записывается как обычно (или просто нет связи: она вернётся сама). */
export function saveStop(
  { halt, authLost, lastSavedAt }: Pick<SaveSession, 'halt' | 'authLost' | 'lastSavedAt'>,
  now: number,
): { text: string; action: string } | null {
  if (!halt && !authLost) return null;
  const { why, action } = CAUSE[halt ? halt.kind : 'auth'];
  const since = lastSavedAt === null ? '' : ` с ${clockText(lastSavedAt, now)}`;
  return { text: `Не записывается${since}: ${why}.`, action };
}
