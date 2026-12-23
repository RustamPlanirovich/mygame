/**
 * Ошибка внутри игрового шага не должна останавливать игру (аудит 12.2026, п. 5).
 *
 * Раньше следующий кадр планировался в самом конце `animate`, поэтому одно исключение в `tick`
 * (или в любой редкой проверке рядом) останавливало цикл навсегда: карта и панели живы, а ресурсы
 * стоят, и понять это можно было только по часам. Теперь шаг обёрнут, цикл идёт дальше, а этот
 * модуль решает, о чём сообщать: сломанный тик бросает одну и ту же ошибку 20 раз в секунду, и
 * без фильтра консоль за минуту набирала бы больше тысячи одинаковых записей.
 */

/** Как часто напоминать в консоли о повторяющейся ошибке. */
export const LOOP_ERROR_REPEAT_MS = 60_000;
/** Разных ошибок помним не больше этого: текст с меняющимся числом иначе копился бы вечно. */
const MAX_SIGNATURES = 50;

export interface LoopErrorVerdict {
  /** Писать ли в консоль сейчас. */
  log: boolean;
  /** Сколько таких же ошибок промолчали с прошлой записи. */
  suppressed: number;
  /** Сказать ли игроку: ровно один раз за сеанс, иначе уведомления завалят экран. */
  notifyPlayer: boolean;
}

/** Одинаковые ли это ошибки: место и текст, без чисел (координаты и значения меняются). */
function signatureOf(where: string, error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return `${where}|${text.replace(/\d+/g, '#')}`;
}

export function createLoopErrorGate(repeatMs = LOOP_ERROR_REPEAT_MS) {
  const seen = new Map<string, { loggedAt: number; suppressed: number }>();
  let playerTold = false;

  return (where: string, error: unknown, now: number): LoopErrorVerdict => {
    const notifyPlayer = !playerTold;
    playerTold = true;

    const key = signatureOf(where, error);
    const known = seen.get(key);
    if (known && now - known.loggedAt < repeatMs) {
      known.suppressed++;
      return { log: false, suppressed: known.suppressed, notifyPlayer };
    }

    const suppressed = known?.suppressed ?? 0;
    if (!known && seen.size >= MAX_SIGNATURES) seen.delete(seen.keys().next().value as string);
    seen.set(key, { loggedAt: now, suppressed: 0 });
    return { log: true, suppressed, notifyPlayer };
  };
}

/**
 * Один проход цикла. Следующий кадр планируется ДО работы: что бы ни случилось внутри `frame`,
 * цикл не остановится.
 */
export function runGuardedFrame(
  schedule: () => void,
  frame: () => void,
  onError: (error: unknown) => void,
): void {
  schedule();
  try {
    frame();
  } catch (error) {
    onError(error);
  }
}
