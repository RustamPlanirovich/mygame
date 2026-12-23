/**
 * Поиск по клеткам поля: «сколько подходящих зданий в радиусе N от клетки».
 *
 * ЗАЧЕМ (аудит 12.2026, п. 80). Соседей искали перебором всех зданий для каждого здания: тысяча
 * зданий — миллион сравнений после каждой постройки. Радиус у правил близости от 1 до 4, то есть
 * нужных клеток 6–60; здесь смотрят только в них, и цена не зависит от размера базы.
 *
 * Столбец → строка → значение, а не плоский массив по размеру поля: ключи клеток приходят из
 * сейва, и одна испорченная координата вроде `"9000000,0"` потребовала бы гигабайты памяти.
 */
export interface HexCellIndex {
  set(x: number, y: number, value: number): void;
  /** Сколько клеток в `radius` шагах от (x, y), не считая её самой, занято значением с `matches[value] = 1`. */
  countAround(x: number, y: number, radius: number, matches: Uint8Array): number;
}

export function createHexCellIndex(): HexCellIndex {
  const columns = new Map<number, Map<number, number>>();

  return {
    set(x, y, value) {
      let column = columns.get(x);
      if (!column) {
        column = new Map();
        columns.set(x, column);
      }
      column.set(y, value);
    },

    countAround(x, y, radius, matches) {
      const r = Math.floor(radius);
      let count = 0;
      for (let dx = -r; dx <= r; dx++) {
        const column = columns.get(x + dx);
        if (!column) continue;
        /*
         * Гексагональный «диск» по столбцам: в столбце dx строки идут подряд. Сдвиг — разница
         * поправок odd-q двух столбцов (offsetToCube): floor((x + dx) / 2) − floor(x / 2).
         */
        const middle = y + Math.floor(((x & 1) + dx) / 2);
        const from = middle + Math.max(-r, -dx - r);
        const to = middle + Math.min(r, -dx + r);
        for (let row = from; row <= to; row++) {
          if (dx === 0 && row === y) continue;
          const value = column.get(row);
          if (value !== undefined && matches[value]) count++;
        }
      }
      return count;
    },
  };
}
