/**
 * ОБОРОНА БЕЗ ЭНЕРГИИ: СНАЧАЛА ТОК, ПОТОМ ТУРЕЛИ (bigplan 77).
 *
 * «Обороны не хватит. Нужно больше турелей и щитов» звучало и у базы с двадцатью турелями, у которой просто
 * опустел накопитель. Новая турель тут только вредит: энергии в бою каждой достанется ещё меньше. Поэтому
 * шапка, тревога о волне и ИКАР сначала спрашивают, хватит ли обороне энергии, — и если нет, говорят об этом.
 */
import { formatPercent } from '../math/format';
import { waveVerdict } from './defenseAdvice';
import { waveEnergyShare, type DefenseInput, type NextWave } from './waveForecast';

/** Меньше этой доли боя — энергия и есть причина. Последние проценты — погрешность расчёта, а не беда. */
const ENOUGH_ENERGY = 0.95;

/** Турели и щиты встанут посреди боя. Базе без обороны энергия тут ни при чём — у неё доля всегда полная. */
export const defenseStarves = (state: DefenseInput): boolean => waveEnergyShare(state) < ENOUGH_ENERGY;

/** Что сказать об обороне, которой не хватит энергии. */
export function starvedDefenseLine(state: DefenseInput): string {
  const share = waveEnergyShare(state);
  const lasts = share < 0.01 ? 'Обороне нечем стрелять: накопитель пуст.' : `Обороне хватит энергии на ${formatPercent(share, 0)} боя.`;
  return `${lasts} Сначала энергия, новые турели и щиты — потом.`;
}

/** Чем кончится волна и что делать — с поправкой на энергию. */
export const waveAdvice = (wave: NextWave, state: DefenseInput): string =>
  wave.verdict !== 'holds' && defenseStarves(state) ? starvedDefenseLine(state) : waveVerdict(wave);
