/**
 * ЧЕМ УБРАТЬ МУСОР ПРЯМО СЕЙЧАС (bigplan 73).
 *
 * Экран экологии советовал «Постройте Переработчик», не говоря, что тот закрыт технологией и просит
 * восемьдесят компьютеров, — а «Санитар» в «Ядре ИКАРа» снимал весь мусор за полторы энергии в
 * секунду, и о нём не было ни слова. Совет называет только то, что игрок может сделать сейчас.
 */

import type { GameState } from '../gameTypes';
import { chapterPrestigeOf, isDemonUnlocked, isSectionOpen } from '../constants/chapters';
import { DEMON_DEFS } from '../constants/progression';
import { formatNumber, formatPercent } from '../math/format';
import { demonMasteryProgress } from './demonMastery';
import { isOracleCandidate } from './oracleAdvice';
import { baseOutputMeter, type WasteRates } from './outputMeter';

export type EcologyState = Pick<GameState, 'buildings' | 'research' | 'scenario' | 'culture' | 'demons' | 'prestige' | 'stats'> &
  Parameters<typeof chapterPrestigeOf>[0];

/** Ниже этой доли экология режет выпуск вдвое: о ней говорит ИКАР и предупреждают мегаструктуры. */
export const ECOLOGY_ALARM = 0.5;

export const RECYCLER_ID = 'recycler_mk1';

export interface EcologyAdvice {
  text: string;
  /** Что можно сделать прямо сейчас, лучшее первым. Пусто — нечего. */
  actions: EcologyAction[];
}

/** Включить освоенного «Санитара»; дойти до него, пока он не освоен; поставить переработчик. */
export type EcologyAction = 'scrubber' | 'scrubber_locked' | 'recycler';

/** Мусор всё равно копится: «Санитар» и переработчики вместе не успевают. */
const wasteGrows = (rates: WasteRates): boolean =>
  rates.waste - rates.recycled > rates.burnsWaste || rates.radioactive > rates.burnsRadioactive;

export function ecologyAdvice(state: EcologyState, rates: WasteRates = baseOutputMeter.waste): EcologyAdvice {
  const prestige = chapterPrestigeOf(state);
  const scrubber = DEMON_DEFS.scrubber;
  const recycler = state.buildings.find((b) => b.id === RECYCLER_ID);
  const canBuild = recycler !== undefined && isOracleCandidate(recycler, {
    prestigeCount: prestige,
    scenario: state.scenario,
    technologies: state.research.technologies,
    cultureLevel: state.culture.currentLevel,
    blueprints: state,
    freeDeposits: new Set(),
  });
  const working = Boolean(state.demons?.active?.scrubber);

  const reachable = !working && isDemonUnlocked('scrubber', prestige) && isSectionOpen('demons', prestige, state.scenario);
  const mastery = demonMasteryProgress('scrubber', state.stats);

  if (reachable && mastery.done) {
    return {
      text: `Включите «${scrubber.name}» в «Ядре ИКАРа»: от ${formatNumber(scrubber.energyPerSecond)} ⚡/с.`,
      actions: canBuild ? ['scrubber', 'recycler'] : ['scrubber'],
    };
  }
  /*
   * Работает и справляется — ничего строить не нужно. Совет звал ставить переработчик за двенадцать тысяч, пока
   * «Санитар» убирал в сорок раз больше, чем прибывало: `canBuild` стоял раньше (bigplan 77).
   */
  if (working && !wasteGrows(rates)) {
    return { text: `«${scrubber.name}» уже жжёт мусор, и быстрее, чем он прибывает: выпуск вернётся сам. Следите, чтобы хватало энергии.`, actions: [] };
  }
  if (canBuild) {
    return {
      text: working
        ? `«${scrubber.name}» один не успевает: поставьте в помощь «${recycler.name}».`
        : `Поставьте «${recycler.name}»: он убирает мусор.`,
      actions: ['recycler'],
    };
  }
  if (reachable) {
    return {
      text: `«${scrubber.name}» в «Ядре ИКАРа» уберёт мусор, но сначала его надо открыть: ${mastery.label}, сделано ${mastery.have} из ${mastery.need}.`,
      actions: ['scrubber_locked'],
    };
  }
  // Мусорит само здание, а не его работа (pollution.ts): выключенное чище не делает.
  if (working) return { text: `«${scrubber.name}» не успевает: снесите здания, без которых можно обойтись, — мусорит и выключенное.`, actions: [] };
  return { text: 'Убирать мусор пока нечем: снесите здания, без которых можно обойтись, — мусорит и выключенное.', actions: [] };
}

/** Реплика ИКАРа и подпись на экранах: во что обходится мусор и чем его убрать. */
export const ecologyAlarmLine = (state: EcologyState & Pick<GameState, 'pollution'>): string =>
  `Экология — ${formatPercent(state.pollution.efficiencyMultiplier, 0)}, и выпуск ресурсов срезан до той же доли: его душат накопленные отходы. ${ecologyAdvice(state).text}`;
