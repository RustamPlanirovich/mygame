/**
 * ЧТО СТАНЕТ С ЭКОЛОГИЕЙ — для карточки мегаструктуры (bigplan 73).
 *
 * «+100 % к производству» умножает и отходы: четыре мегаструктуры роняли экологию с 82 % до 10 %, и
 * выпуск выходил меньше, чем до них. Карточка об этом молчала. Ставки берём у шага (outputMeter.ts), а
 * не считаем второй раз.
 */

import type { PollutionState } from '../gameTypes';
import { D, formatMultiplier, formatPercent, formatRate } from '../math/format';
import { ECOLOGY_ALARM } from './ecologyAdvice';
import { formatRemaining } from './jobs';
import type { WasteRates } from './outputMeter';
import { secondsToEfficiency } from './pollution';

/** Сколько секунд до порога тревоги, если выпуск вырастет в `gain` раз; null — уборка справится. */
export function secondsToAlarm(pollution: PollutionState, rates: WasteRates, gain = 1): number | null {
  return secondsToEfficiency(
    pollution,
    // Переработчики — такие же заводы: вместе с выпуском быстрее работают и они, а «Санитар» — нет.
    (rates.waste - rates.recycled) * gain - rates.burnsWaste,
    rates.radioactive * gain - rates.burnsRadioactive,
    ECOLOGY_ALARM,
  );
}

export interface MegastructureWaste {
  text: string;
  /** Экология просядет: строку красят. */
  bad: boolean;
}

/**
 * Строка карточки. `bonus` — множитель сооружения, `current` — множитель всех работающих (их прибавки
 * складываются), `working` — это сооружение уже среди них.
 */
export function megastructureWaste(
  bonus: number,
  current: number,
  working: boolean,
  pollution: PollutionState,
  rates: WasteRates,
): MegastructureWaste | null {
  if (!(bonus > 1)) return null;
  const without = working ? current - (bonus - 1) : current;
  const gain = (without + bonus - 1) / without;
  if (!(rates.waste > 0)) return { bad: false, text: `Вместе с выпуском растут отходы: ${formatMultiplier(gain)}.` };

  const seconds = secondsToAlarm(pollution, rates, working ? 1 : gain);
  const alarm = formatPercent(ECOLOGY_ALARM, 0);
  const outlook =
    seconds === null ? 'Уборка справляется.'
      : seconds === 0 ? `Экология уже ${formatPercent(pollution.efficiencyMultiplier, 0)}, и выпуск срезан до той же доли.`
        : `Экология упадёт до ${alarm} за ${formatRemaining(seconds * 1000)}, и выпуск срежет до той же доли.`;
  const now = D(rates.waste);
  const change = working
    ? `Отходов из-за неё больше на ${formatRate(now.sub(now.div(gain)))}: всего ${formatRate(now)}.`
    : `Вместе с выпуском вырастут отходы: ${formatRate(now.mul(gain))} вместо ${formatRate(now)}.`;
  return { bad: seconds !== null, text: `${change} ${outlook}` };
}
