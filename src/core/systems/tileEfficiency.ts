/**
 * ЭФФЕКТИВНОСТЬ КЛЕТКИ ДЛЯ КАРТЫ (Scens/17, §5.3).
 *
 * На карте у работающего здания была вращающаяся зелёная дуга — одинаковая у здания на 100 %
 * и у здания на 20 %: она говорила «работает», а не «как». Теперь у нижней грани клетки полоса
 * трёх цветов, и считается она из тех же множителей, что режут выпуск в тике (энергосеть,
 * загрязнение, логистика — см. productionOutput.ts), плюс то, чего в множителях нет: нет
 * питания или пусто на входе.
 *
 * Чистая функция: карта зовёт её на каждой видимой клетке, тест проверяет пороги.
 */

export type EfficiencyTone = 'ok' | 'warn' | 'bad';

export interface TileEfficiencyInput {
  /** Клетка в зоне энергосети (или сама источник). */
  powered: boolean;
  /**
   * Здание производит только энергию. К энергии энергоэффективность, загрязнение и логистика
   * не применяются (см. шапку productionOutput.ts) — её полоса зависит только от питания и корпуса базы.
   */
  energyOnly: boolean;
  energyEfficiency: number;
  pollutionEfficiency: number;
  logisticsEfficiency: number;
  /** Потеря выпуска от разбитого корпуса базы (hullPenalty.ts): режет всё, и энергию тоже. */
  hull: number;
  /** Хотя бы один вход почти пуст (меньше секунды работы в буфере, flowMap.isInputStarved). */
  starved: boolean;
}

/** Порог «зелёного»: ниже 90 % здание уже заметно недорабатывает. */
export const EFFICIENCY_OK = 0.9;
/** Порог «жёлтого»: ниже половины — это авария, а не оптимизация. */
export const EFFICIENCY_WARN = 0.5;

export function tileEfficiency(input: TileEfficiencyInput): { ratio: number; tone: EfficiencyTone } {
  if (!input.powered) return { ratio: 0, tone: 'bad' };

  const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1);
  const conditions = input.energyOnly
    ? 1
    : clamp01(input.energyEfficiency) * clamp01(input.pollutionEfficiency) * clamp01(input.logisticsEfficiency);
  // Без корпуса карта оставалась зелёной, пока инспектор той же клетки писал «60 %» (bigplan 71).
  const ratio = conditions * clamp01(input.hull);

  // Пустой вход — всегда красный: множители могут быть по 100 %, а выпуск стоит.
  if (input.starved) return { ratio, tone: 'bad' };
  const tone: EfficiencyTone = ratio >= EFFICIENCY_OK ? 'ok' : ratio >= EFFICIENCY_WARN ? 'warn' : 'bad';
  return { ratio, tone };
}
