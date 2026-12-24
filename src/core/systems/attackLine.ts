/**
 * СТРОКА ОБ АТАКЕ ДЛЯ ШАПКИ (bigplan 73).
 *
 * Плашка «База под атакой» закрывала верх карты на каждую волну — тридцать раз в час, хотя почти все
 * отбивались сами. Теперь она выходит, только когда расчёт говорит, что оборона не держит, а об
 * остальных волнах хватает короткой строки. Расчёт у плашки и у строки один — currentWave.
 */

import { formatPoints } from './confirmTexts';
import { currentWave, type NextWaveInput } from './waveForecast';

export interface AttackLine {
  text: string;
  tone: 'calm' | 'danger';
  /** До конца выпуска врагов; ноль — летят последние. */
  secondsLeft: number;
  holds: boolean;
}

/** `null` — базу никто не атакует. */
export function attackLine(state: NextWaveInput, now: number): AttackLine | null {
  const wave = currentWave(state, now);
  if (!wave) return null;
  const { secondsLeft, hullLost, holds } = wave;
  const left = state.combat.enemies.length;
  const when = secondsLeft > 0 ? `${secondsLeft}с` : `врагов ${left}`;
  const outcome = state.combat.baseHp.lte(0)
    ? 'корпус разбит'
    : holds
      ? 'держим'
      : `корпус −${formatPoints(Math.ceil(hullLost))}`;
  return { text: `Атака · ${when} · ${outcome}`, tone: holds ? 'calm' : 'danger', secondsLeft, holds };
}
