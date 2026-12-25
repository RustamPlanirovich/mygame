/**
 * СТРОКА ОБ АТАКЕ ДЛЯ ШАПКИ (bigplan 73).
 *
 * Плашка «База под атакой» закрывала верх карты на каждую волну — тридцать раз в час, хотя почти все
 * отбивались сами. Теперь она выходит, только когда расчёт говорит, что оборона не держит, а об
 * остальных волнах хватает короткой строки. Расчёт у плашки и у строки один — currentWave.
 */

import { formatPoints } from './confirmTexts';
import { currentWave, type NextWave, type NextWaveInput } from './waveForecast';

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

/**
 * Чем кончится следующая волна — теми же словами рядом с отсчётом (bigplan 77): «ВОЛНА 1:39 · держим». Отсчёт был
 * жёлтым и когда база держит с запасом, и когда впритык, а ответ прятался в подсказке, которой на телефоне нет.
 * Больше, чем у корпуса есть, потерять нельзя.
 */
export function waveOutcome({ verdict, outcome }: Pick<NextWave, 'verdict' | 'outcome'>, hullMax: number): {
  text: string;
  tone: 'calm' | 'warning' | 'danger';
} {
  if (verdict === 'holds') return { text: 'держим', tone: 'calm' };
  const lost = formatPoints(Math.ceil(Math.min(hullMax, outcome.hullLost)));
  return { text: `корпус −${lost}`, tone: verdict === 'breaks' ? 'danger' : 'warning' };
}
