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

export type EcologyState = Pick<GameState, 'buildings' | 'research' | 'scenario' | 'culture' | 'demons' | 'prestige' | 'stats'> &
  Parameters<typeof chapterPrestigeOf>[0];

/** Ниже этой доли экология режет выпуск вдвое: о ней говорит ИКАР и предупреждают мегаструктуры. */
export const ECOLOGY_ALARM = 0.5;

export const RECYCLER_ID = 'recycler_mk1';

export interface EcologyAdvice {
  text: string;
  /** Куда ведёт кнопка: включить подпрограмму или поставить здание. null — сделать пока нечего. */
  action: 'scrubber' | 'recycler' | null;
}

export function ecologyAdvice(state: EcologyState): EcologyAdvice {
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
      action: 'scrubber',
    };
  }
  if (canBuild) return { text: `Поставьте «${recycler.name}»: он убирает мусор.`, action: 'recycler' };
  if (reachable) {
    return {
      text: `«${scrubber.name}» в «Ядре ИКАРа» уберёт мусор, но сначала его надо открыть: ${mastery.label}, сделано ${mastery.have} из ${mastery.need}.`,
      action: 'scrubber',
    };
  }
  if (working) return { text: `«${scrubber.name}» уже жжёт мусор — следите, чтобы ему хватало энергии.`, action: null };
  return { text: 'Убирать мусор пока нечем: выключите здания, без которых можно обойтись.', action: null };
}

/** Реплика ИКАРа и подпись на экранах: во что обходится мусор и чем его убрать. */
export const ecologyAlarmLine = (state: EcologyState & Pick<GameState, 'pollution'>): string =>
  `Экология — ${formatPercent(state.pollution.efficiencyMultiplier, 0)}, и выпуск ресурсов срезан до той же доли: его душат накопленные отходы. ${ecologyAdvice(state).text}`;
