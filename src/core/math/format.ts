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
 * Цена и нехватка: до тысячи — целым вверх. «Сталь 80.0» в каталоге и «Сталь 80» в цели читались двумя разными
 * числами, а «Титан 620, не хватает 621» — ошибкой в счёте (bigplan 77). Живым счётчикам не годится: запас вверх не
 * округляют.
 */
export const formatPrice = (amount: any): string => {
  const num = DecimalHelper(amount);
  if (num.gte(1000)) return formatNumber(num);
  // Хвост от умножений — не повод просить ещё одну единицу.
  const whole = num.sub(0.005).ceil();
  return whole.lt(1000) ? whole.max(0).toString() : formatNumber(whole);
};

/** Запас рядом с ценой: «0.00 из 5» и «12.0 из 80» — одна дробь двумя записями (bigplan 77). Вверх не округляем: есть столько, сколько есть. */
export const formatHave = (amount: any): string => {
  const num = DecimalHelper(amount);
  const whole = num.floor();
  return num.lt(1000) && (num.gte(100) || num.sub(whole).lt(0.005)) ? whole.toString() : formatNumber(num);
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
