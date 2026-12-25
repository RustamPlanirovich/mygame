/**
 * «Новая игра» → «Песочница» через перезагрузку страницы (bigplan 77).
 *
 * Игра меняет слот перезагрузкой, поэтому выбор «песочница» ждёт её в sessionStorage — тем же приёмом, что карта дня
 * (dailyApi.ts): метка нужна одной вкладке и один раз. Номер игры — чтобы метка не сработала в чужой.
 */
const KEY = 'sandboxHandoff';

export function setSandboxHandoff(slotId: number): void {
  try {
    sessionStorage.setItem(KEY, String(slotId));
  } catch {
    /* приватное окно: игра начнётся обычной, песочницу выберут на экране престижа */
  }
}

/** Прочитать и стереть: повторная загрузка страницы не должна начинать песочницу заново. */
export function consumeSandboxHandoff(): number | null {
  try {
    const slotId = Number(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
    return Number.isInteger(slotId) && slotId > 0 ? slotId : null;
  } catch {
    return null;
  }
}
