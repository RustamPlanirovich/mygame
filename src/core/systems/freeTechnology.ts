/**
 * ТЕХНОЛОГИЯ В ПОДАРОК — от политики «Инновации» и от «Синергетического открытия» (аудит 12.2026,
 * пп. 64, 74, 165).
 *
 * Правило выбора одно, а было три. Политика не спрашивала чертёж и обходила магазин; событие
 * выбирало среди всех неоткрытых и могло отдать седьмую эру игроку второй главы, а технология из
 * будущей эры — это ещё и улика (chapterEvidencePrestige): она перенесла бы его через главы разом.
 */

import type { GameState, Technology, TechnologyId } from '../gameTypes';
import { isTechnologyBlueprintOwned } from '../constants/blueprints';
import { chapterPrestigeOf, maxEraForPrestige } from '../constants/chapters';
import { FREE_TECH_LAB_MINUTES } from '../constants/policies';
import { TECHNOLOGIES, canResearchTechnology } from '../constants/technologies';

/** Что можно открыть, не глядя на цену: в этом и смысл подарка. */
export function freeTechnologyChoices(state: GameState): TechnologyId[] {
  const maxEra = maxEraForPrestige(chapterPrestigeOf(state));
  return (Object.keys(TECHNOLOGIES) as TechnologyId[]).filter((id) =>
    TECHNOLOGIES[id].era <= maxEra &&
    canResearchTechnology(id, state.research.technologies, Number.POSITIVE_INFINITY) &&
    isTechnologyBlueprintOwned(id, state),
  );
}

/** Случайная доступная технология не дороже `maxCost`; null — открывать нечего. */
export function pickFreeTechnology(state: GameState, maxCost = Number.POSITIVE_INFINITY): TechnologyId | null {
  const choices = freeTechnologyChoices(state).filter((id) => TECHNOLOGIES[id].cost <= maxCost);
  return choices.length > 0 ? choices[Math.floor(Math.random() * choices.length)] : null;
}

/** Что приносит удача «Инноваций»: технология или очки. */
export type InnovationGift = { technology: TechnologyId } | { researchPoints: number };

/**
 * Подарок «Инноваций» (bigplan 72): технология не дороже FREE_TECH_LAB_MINUTES минут работы своих
 * лабораторий, а если все дороже — сами эти очки. Без второй половины политика молча брала бы
 * содержание, как только дешёвые технологии кончились. `null` — лаборатории стоят, дарить нечего.
 *
 * @param researchPerSecond приход очков со всеми множителями — то же число, что в шапке
 */
export function innovationGift(state: GameState, researchPerSecond: number): InnovationGift | null {
  const worth = researchPerSecond * FREE_TECH_LAB_MINUTES.get() * 60;
  if (!(worth > 0)) return null;
  const technology = pickFreeTechnology(state, worth);
  return technology ? { technology } : { researchPoints: worth };
}

/**
 * Ближайшая технология — самая дешёвая из тех, что можно открыть, как только хватит очков. Шапка
 * выбирала её сама и без чертежей: «До „Артиллерия“: 57K / 28K» — очков вдвое больше, а изучить
 * нельзя (bigplan 71).
 */
export function nextTechnology(state: GameState): Technology | null {
  let best: Technology | null = null;
  for (const id of freeTechnologyChoices(state)) {
    const tech = TECHNOLOGIES[id];
    if (tech.cost > 0 && (!best || tech.cost < best.cost)) best = tech;
  }
  return best;
}
