/**
 * «Имя в игре» на стороне игрока (bigplan 73).
 *
 * Каким имя может быть и свободно ли оно, решает сервер (`server/player-names.js`): правила там сложнее длины, и вторая
 * их копия здесь разошлась бы с первой. Форме нужны только границы поля и то, как об имени сказано, — одними словами
 * в регистрации, в профиле и в предложении выбрать имя.
 */
import { plural } from '../i18n/plural';

/** Границы длины. Совпадение с сервером проверяет auth.test.ts. */
export const NAME_MIN_LENGTH = 3;
export const NAME_MAX_LENGTH = 20;

/** Рядом с полем имени — везде одинаково. */
export const NAME_PRIVACY = `${NAME_MIN_LENGTH}–${NAME_MAX_LENGTH} знаков. Имя увидят другие игроки, почту — никогда.`;

/** Длина, какой её посчитает сервер (normalizeGameName): пробелы по краям и двойные не в счёт. */
export const nameLength = (raw: string): number => raw.normalize('NFKC').trim().replace(/\s+/g, ' ').length;

/**
 * «24 из 20 знаков»; null — помещается. Поле обрезало лишнее молча, и обрывок имени записывался на неделю (bigplan 77).
 */
export function nameTooLong(raw: string): string | null {
  const length = nameLength(raw);
  return length > NAME_MAX_LENGTH ? `${length} из ${NAME_MAX_LENGTH} знаков — сократите` : null;
}

/** Подсказка в пустом поле: обычное имя того вида, что даётся само. */
export const NAME_PLACEHOLDER = 'Игрок-4821';

/** Своё имя, как его описывает сервер (`describeOwnName`). */
export interface OwnName {
  name: string;
  /** Игрок выбрал его сам, а не получил готовым. */
  chosen: boolean;
  /** Один раз предложить выбрать: играл до того, как имена появились, и ещё не ответил. */
  offer: boolean;
  /** Прежнее имя убрал модератор, а новое ещё не выбрано. Сервер прежней версии поля не присылает. */
  removed?: boolean;
  /** Пауза между сменами в днях; 0 — без паузы. */
  renameDays: number;
  /** Когда можно сменить снова; null — уже можно. */
  nextChangeAt: number | null;
}

/** «31 декабря, 14:05» — с часом: пауза кончается не в полночь. */
export const nextChangeLabel = (at: number): string =>
  new Date(at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** «Сменить снова — через 7 дней»: цену ошибки называем в вопросе перед записью. null — паузы нет, спрашивать не о чем. */
export const renameWait = (renameDays: number): string | null =>
  renameDays > 0 ? `Сменить снова — через ${renameDays} ${plural(renameDays, 'день', 'дня', 'дней')}.` : null;

/** Как часто можно менять — говорим до нажатия, а не отказом после. */
export function renameRule(renameDays: number): string {
  if (renameDays <= 0) return 'Сменить можно в любой момент.';
  if (renameDays === 1) return 'Менять имя можно раз в сутки.';
  return renameDays === 7 ? 'Менять имя можно раз в неделю.' : `Менять имя можно раз в ${renameDays} дн.`;
}
