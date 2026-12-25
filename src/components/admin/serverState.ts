/** Копия базы словами: одна и та же строка стоит на вкладке «Сервер» и в «Ждёт вас» (bigplan 77). */
import { whenText } from '../../core/i18n/saveTexts';
import type { BackupMark } from '../../utils/adminApi';
import { formatBytes } from '../../utils/adminFormat';

/** Копия снимается раз в сутки: полтора дня без неё — это уже пропущенная ночь, а не сдвиг расписания. */
const STALE_MS = 36 * 3_600_000;

export function backupState(mark: BackupMark | null, now: number): { text: string; stale: boolean; hint: string } {
  if (!mark) return { text: 'неизвестно', stale: true, hint: 'скрипт копий ещё не отмечался: обновите его на сервере' };
  const stale = now - Date.parse(mark.at) > STALE_MS;
  const kept = [mark.copies && `хранится копий: ${mark.copies}`, mark.bytes && formatBytes(mark.bytes)].filter(Boolean).join(', ');
  return { text: whenText(mark.at, now), stale, hint: stale ? `давно: копия снимается раз в сутки. ${kept}`.trim() : kept };
}
