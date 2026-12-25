/**
 * ЧТО ШАПКА ГОВОРИТ О СОХРАНЕНИИ (аудит 12.2026, п. 19; bigplan 77).
 *
 * Прежде любая остановка записи звалась «партия изменена в другом месте», а обрыв сети — «не сохранено 45 с»: игрок
 * читал это как потерю и обновлял страницу, хотя база работала, а прогресс лежал в браузере.
 */
import { agoText, saveProblemText, spanText } from './savePolicy';
import type { SaveSession } from './saveRevision';

/** Один сорвавшийся автосейв — не новость: следующий через пять секунд. */
const QUIET_MS = 15_000;

type Session = Pick<SaveSession, 'lastSavedAt' | 'failingSince' | 'lastError' | 'authLost' | 'halt'>;

export interface SaveStatus {
  /** Слова рядом со значком; null — всё в порядке. */
  label: string | null;
  title: string;
  /** Что делает нажатие: записать или вернуть вопрос на экран. */
  click: 'save' | 'question';
  /** Беда именно в связи: её вернут без игрока. */
  offline: boolean;
}

const HALTED: Record<NonNullable<Session['halt']>['kind'], Pick<SaveStatus, 'label' | 'title'>> = {
  foreign: {
    label: 'не сохраняется',
    title: 'Партия изменена в другом месте — эта вкладка не сохраняется\nКлик: выбрать, что оставить',
  },
  'old-client': {
    label: 'обновите страницу',
    title: 'Вышла новая версия — обновите страницу, до этого ничего не записывается',
  },
  'slot-gone': {
    label: 'не сохраняется',
    title: 'Эту игру удалили, или в браузере вошли под другим аккаунтом — отсюда больше ничего не записывается',
  },
};

export const OFFLINE_HINT = 'Связи нет. Играйте дальше: прогресс хранится в этом браузере и уйдёт на сервер сам.';

export function saveStatus(session: Session, now: number, browserOffline: boolean): SaveStatus {
  const { lastSavedAt, failingSince, lastError } = session;
  const saved = lastSavedAt === null ? 'Ещё не сохранялось' : `Сохранено ${agoText(now - lastSavedAt)}`;
  if (session.halt) return { ...HALTED[session.halt.kind], click: 'question', offline: false };
  if (session.authLost) {
    return {
      label: 'нужен вход', title: `Вход устарел — прогресс не сохраняется\n${saved}\nКлик: войти снова`,
      click: 'question', offline: false,
    };
  }

  const failing = failingSince !== null && now - failingSince >= QUIET_MS;
  if (browserOffline || (failing && (lastError === null || lastError === 'NETWORK'))) {
    return { label: 'нет связи', title: `${OFFLINE_HINT}\n${saved}`, click: 'save', offline: true };
  }
  if (failing) {
    return {
      label: `не сохранено ${spanText(now - (lastSavedAt ?? failingSince))}`,
      title: `${saveProblemText(lastError ?? 'NETWORK')}\n${saved}\nКлик: попробовать сейчас`,
      click: 'save', offline: false,
    };
  }
  return { label: null, title: `${saved}\nКлик: сохранить сейчас`, click: 'save', offline: false };
}
