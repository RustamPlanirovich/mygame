/**
 * СКОЛЬКО МЕСТА ЗАНИМАЕТ ЛЕВЫЙ НИЖНИЙ УГОЛ КАРТЫ (bigplan 77): мини-карта, легенда «Потоков» и строка ИКАРа.
 *
 * Полоса «в руке» стояла на отступе, рассчитанном на одну строку ИКАРа, а карточка цели отводила углу ровно 330 px.
 * Реплика в три строки накрывала полосу, мини-карта с легендой — кнопку «Показать где». Теперь угол меряют, а соседи
 * отступают от него.
 */
import type { ViewRect } from './mapView';

export interface CornerRoom {
  /** От низа карты до верха угла: выше него кончается карточка цели. */
  height: number;
  /** От низа карты до верха строки ИКАРа: над ней стоят полоса «в руке» и полоса выделения. */
  line: number;
  /** От левого края карты до правого края того, что стоит НАД строкой: полоса встаёт правее. */
  side: number;
}

/** `items` — то, что стоит в углу, сверху вниз; строка ИКАРа — последняя. Прямоугольники экранные. */
export function cornerRoom(map: ViewRect, items: readonly ViewRect[]): CornerRoom {
  const shown = items.filter((r) => r.bottom > r.top && r.right > r.left);
  const last = shown[shown.length - 1];
  if (!last) return { height: 0, line: 0, side: 0 };
  // Боком на телефоне угол стоит в ряд: рядом со строкой — не над ней.
  const above = shown.filter((r) => r.bottom <= last.top);
  return {
    height: map.bottom - Math.min(...shown.map((r) => r.top)),
    line: map.bottom - Math.min(...shown.filter((r) => !above.includes(r)).map((r) => r.top)),
    side: above.length > 0 ? Math.max(...above.map((r) => r.right)) - map.left : 0,
  };
}
