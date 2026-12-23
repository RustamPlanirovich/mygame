/**
 * Что набранный текст значит для правила (аудит 12.2026, п. 101). `null` — применять нечего.
 *
 * Пустое поле — это «ещё не дописал», а не ноль: `Number('')` даёт 0, и порог «остановить при 80%
 * склада» на время правки превращался в «остановить при 0%» — завод вставал посреди набора.
 */
export function parseNumberDraft(text: string, limits: { min?: number; max?: number } = {}): number | null {
  const trimmed = text.trim().replace(',', '.');
  if (trimmed === '') return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return null;
  return Math.min(limits.max ?? Infinity, Math.max(limits.min ?? -Infinity, value));
}
