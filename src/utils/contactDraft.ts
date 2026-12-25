/**
 * Недописанное письмо в «Связь» — через перезагрузку (bigplan 77). Сломалось → пишут → обновляют страницу проверить, и
 * текст пропадал. sessionStorage: только эта вкладка, на сервер не уходит. Подписан игроком: после выхода в той же
 * вкладке может войти другой.
 */
import { getUserId } from './settingsApi';

const KEY = 'contactDraft';

/** Свой диалог игрока: под этим именем лежит его черновик. */
export const OWN_DIALOG = 'own';

/** Пустой текст — письмо ушло или игрок вышел. */
export function keepContactDraft(text: string): void {
  try {
    const userId = getUserId();
    if (text && userId) sessionStorage.setItem(KEY, `${userId}\n${text}`);
    else sessionStorage.removeItem(KEY);
  } catch {
    /* хранилища нет (приватное окно, тесты) — черновик проживёт до перезагрузки, как раньше */
  }
}

export function recallContactDraft(): string {
  try {
    const [userId, ...lines] = (sessionStorage.getItem(KEY) ?? '').split('\n');
    return userId === getUserId() ? lines.join('\n') : '';
  } catch {
    return '';
  }
}

const GOAL_START = /^Цель „[^“]*“: ?$/;

/**
 * «Спросить» с карточки цели: о чём вопрос, уже написано. Недописанное письмо не трогаем, а подпись прежней цели, к
 * которой ничего не добавили, меняем на нынешнюю.
 */
export function goalDraft(draft: string, task: string): string {
  return draft.trim() === '' || GOAL_START.test(draft) ? `Цель „${task}“: ` : draft;
}
