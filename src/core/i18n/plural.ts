/**
 * Склонение после числа: «1 день», «2 дня», «5 дней» (bigplan 71). Одна функция на всю игру —
 * иначе каждое место пишет «1 дней», «4 типов», «2 зданий».
 *
 * Дробное число по-русски всегда требует второй формы: «1,5 дня».
 */
export function plural(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(n);
  if (!Number.isInteger(abs)) return few;
  const tens = abs % 100;
  if (tens >= 11 && tens <= 14) return many;
  const last = abs % 10;
  if (last === 1) return one;
  return last >= 2 && last <= 4 ? few : many;
}
