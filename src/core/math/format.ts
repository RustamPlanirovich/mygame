import {
  formatBigNumber as formatBigNumberUtil,
  formatExact,
  formatPercent,
  formatMultiplier,
  formatRate,
  formatTime,
  D as DecimalHelper
} from '../../utils/bigNumber';

// Re-export D helper для создания Decimal
export const D = DecimalHelper;

// Основная функция форматирования для UI
export const formatNumber = (num: any): string => {
  // Используем улучшенную функцию форматирования из bigNumber.ts
  return formatBigNumberUtil(num, 2);
};

/**
 * Цена и нехватка: целое до тысячи — без дроби. «Сталь 80.0» в каталоге и «Сталь 80» в цели читались двумя разными
 * числами (bigplan 77). Живым счётчикам не годится: рядом с целым они теряли бы и находили дробь.
 */
export const formatPrice = (amount: any): string => {
  const num = DecimalHelper(amount);
  return num.lt(1000) && num.sub(num.round()).abs().lt(0.005) ? num.round().toString() : formatNumber(num);
};

// Дополнительные функции форматирования
export { 
  formatExact,      // Точное значение с запятыми (для tooltip)
  formatPercent,    // Формат процентов (50.5%)
  formatMultiplier, // Формат множителей (x2.5, x100K)
  formatRate,       // Формат производства (/с)
  formatTime        // Формат времени (2ч 15м, 45с)
};

/**
 * Обратный отсчёт «м:сс» из миллисекунд — бейдж волны в шапке и таймер карты дня (Scens/19).
 * Одна функция на оба места, чтобы стиль не разъезжался; отрицательное — «0:00».
 */
export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
