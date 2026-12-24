/**
 * ТЕХНОЛОГИЯ В ПОДАРОК — от политики «Инновации» и от «Синергетического открытия» (аудит 12.2026,
 * пп. 64, 74, 165).
 *
 * Правило выбора одно, а было три. Политика не спрашивала чертёж и обходила магазин; событие
 * выбирало среди всех неоткрытых и могло отдать седьмую эру игроку второй главы, а технология из
 * будущей эры — это ещё и улика (chapterEvidencePrestige): она перенесла бы его через главы разом.
 */

import type { GameState, TechnologyId } from '../gameTypes';
import { isTechnologyBlueprintOwned } from '../constants/blueprints';
import { chapterPrestigeOf, maxEraForPrestige } from '../constants/chapters';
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

/** Случайная доступная технология; null — открывать нечего. */
export function pickFreeTechnology(state: GameState): TechnologyId | null {
  const choices = freeTechnologyChoices(state);
  return choices.length > 0 ? choices[Math.floor(Math.random() * choices.length)] : null;
}
