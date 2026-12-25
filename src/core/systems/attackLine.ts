/**
 * СТРОКА ОБ АТАКЕ ДЛЯ ШАПКИ (bigplan 73).
 *
 * Плашка «База под атакой» закрывала верх карты на каждую волну — тридцать раз в час, хотя почти все
 * отбивались сами. Теперь она выходит, только когда расчёт говорит, что оборона не держит, а об
 * остальных волнах хватает короткой строки. Расчёт у плашки и у строки один — currentWave.
 */

import { formatPoints } from './confirmTexts';
import { currentWave, type NextWaveInput, type WaveOutlook } from './waveForecast';

export type WaveTone = 'calm' | 'warning' | 'danger';

const TONE = { holds: 'calm', leaks: 'warning', breaks: 'danger' } as const satisfies Record<WaveOutlook['verdict'], WaveTone>;

/**
 * Чем кончится волна — рядом с отсчётом и в бою одними словами и одним цветом (bigplan 77): «ВОЛНА 1:39 · держим».
 * Отсчёт был жёлтым и когда база держит с запасом, и когда впритык, а ответ прятался в подсказке, которой на телефоне нет.
 */
export function waveOutcome({ verdict, hullLost }: Pick<WaveOutlook, 'verdict' | 'hullLost'>): { text: string; tone: WaveTone } {
  return { text: verdict === 'holds' ? 'держим' : `корпус −${formatPoints(Math.ceil(hullLost))}`, tone: TONE[verdict] };
}

export interface AttackLine {
  text: string;
  tone: WaveTone;
  /** До конца выпуска врагов; ноль — летят последние. */
  secondsLeft: number;
}

/** `null` — базу никто не атакует. */
export function attackLine(state: NextWaveInput, now: number): AttackLine | null {
  const wave = currentWave(state, now);
  if (!wave) return null;
  const when = wave.secondsLeft > 0 ? `${wave.secondsLeft}с` : `врагов ${state.combat.enemies.length}`;
  const { text, tone } = state.combat.baseHp.lte(0) ? { text: 'корпус разбит', tone: 'danger' as const } : waveOutcome(wave);
  return { text: `Атака · ${when} · ${text}`, tone, secondsLeft: wave.secondsLeft };
}
