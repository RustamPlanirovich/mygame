/**
 * ДОРОГА К ТЕХНОЛОГИИ (bigplan 73).
 *
 * Карточка закрытой технологии называла только ближайшую предпосылку, и до «Завода Экранов» игрок добирался
 * восемью нажатиями: открыл — «требуется то», нашёл то — «требуется это». Здесь вся цепочка сразу, в порядке
 * изучения, с общей ценой и с чертежами, без которых она не пройдётся.
 */
import type { GameState, TechnologyId } from '../gameTypes';
import { blueprintForTechnology, isBlueprintOwned, type QuantumBlueprint } from '../constants/blueprints';
import { chapterPrestigeOf, maxEraForPrestige } from '../constants/chapters';
import { TECHNOLOGIES, canResearchTechnology } from '../constants/technologies';
import { freeTechnologyChoices } from '../systems/freeTechnology';

export interface TechPath {
  /** Что изучать, по порядку; последней — сама технология. Пусто — уже изучена. */
  steps: TechnologyId[];
  /** Сколько очков стоит вся дорога. */
  cost: number;
  /** Чертежи, которых на этой дороге не хватает. */
  blueprints: QuantumBlueprint[];
}

export function techPath(target: TechnologyId, state: GameState): TechPath {
  const researched = state.research.technologies;
  const steps: TechnologyId[] = [];
  const walk = (id: TechnologyId) => {
    if (researched[id] || steps.includes(id)) return;
    TECHNOLOGIES[id].prerequisites.forEach(walk);
    steps.push(id);
  };
  walk(target);
  const blueprints = new Set(steps.flatMap((id) => blueprintForTechnology(id) ?? []));
  return {
    steps,
    cost: steps.reduce((sum, id) => sum + TECHNOLOGIES[id].cost, 0),
    blueprints: [...blueprints].filter((bp) => !isBlueprintOwned(bp, state)),
  };
}

/** Можно изучать сейчас: предпосылки и чертёж есть, дело только за очками. Дешёвые первыми. */
export const technologiesNow = (state: GameState): TechnologyId[] =>
  freeTechnologyChoices(state).sort((a, b) => TECHNOLOGIES[a].cost - TECHNOLOGIES[b].cost);

/** Чертежи, которые прямо сейчас держат технологию: предпосылки изучены, а чертёж из магазина главы не куплен. */
export function blueprintsAhead(state: GameState): QuantumBlueprint[] {
  const prestige = chapterPrestigeOf(state);
  const maxEra = maxEraForPrestige(prestige);
  const ahead = Object.values(TECHNOLOGIES).flatMap((tech) => {
    const blueprint = blueprintForTechnology(tech.id);
    const ready =
      blueprint &&
      tech.era <= maxEra &&
      blueprint.prestigeRequired <= prestige &&
      !isBlueprintOwned(blueprint, state) &&
      canResearchTechnology(tech.id, state.research.technologies, Number.POSITIVE_INFINITY);
    return ready ? [blueprint] : [];
  });
  return [...new Set(ahead)];
}

/**
 * Через сколько секунд накопится `cost`: 0 — очков уже хватает, `null` — они не прибывают.
 */
export function waitSeconds(cost: number, have: number, perSecond: number): number | null {
  const left = cost - have;
  if (left <= 0) return 0;
  return perSecond > 0 ? left / perSecond : null;
}
