/**
 * «Ещё ≈ 13 ч» — срок, который меряют часами и днями: секунды в нём только мешали бы (bigplan 73).
 */
export function roughTime(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return 'меньше минуты';
  if (minutes < 60) return `${minutes} мин`;
  const hours = minutes / 60;
  if (hours < 10) {
    const rest = minutes % 60;
    return `${Math.floor(hours)} ч${rest > 0 ? ` ${rest} мин` : ''}`;
  }
  if (hours < 48) return `${Math.round(hours)} ч`;
  const days = Math.round(hours / 24);
  return days < 1000 ? `${days} дн` : 'годы';
}
