/**
 * Кнопка к совету «где взять ресурс» (core/systems/supplyAdvice.ts). «Где взять» хром открывала шахты на
 * планете, где хрома нет: кнопка и текст решали порознь (bigplan 73).
 */

import type { GoalLink } from '../core/systems/goalLinks';
import type { SupplyAdvice, SupplyPlace } from '../core/systems/supplyAdvice';
import type { IcarusLink } from './icarusLinks';

export function supplyLink(place: SupplyPlace | null): IcarusLink | null {
  switch (place?.kind) {
    case 'build':
      return { label: 'Поставить', target: { kind: 'section', section: 'build', buildCategory: place.category } };
    case 'research':
      return { label: 'Исследования', target: { kind: 'section', section: 'research' } };
    case 'prestige':
      // Здание закрыто чертежом: чертежи — своя вкладка (bigplan 73).
      return { label: 'Чертежи', target: { kind: 'section', section: 'prestige', prestigeTab: 'blueprints' } };
    case 'spot':
      return { label: 'Рынок: спот', target: { kind: 'section', section: 'market', marketTab: 'spot' } };
    case 'exchange':
      return { label: 'Рынок: игроки', target: { kind: 'section', section: 'market', marketTab: 'global' } };
    case 'trader':
      return { label: 'Торговец', target: { kind: 'section', section: 'trader' } };
    case 'platforms':
      return { label: 'Платформы', target: { kind: 'section', section: 'platforms' } };
    default:
      return null;
  }
}

/** Та же ссылка для PlaceLink: на само здание в каталоге или на технологию в дереве, а не просто в раздел. */
export function supplyGoalLink({ place, buildingId, technologyId }: SupplyAdvice): GoalLink | null {
  if (technologyId) return { label: 'Исследовать', target: { to: 'technology', technologyId } };
  if (buildingId) return { label: 'Построить', target: { to: 'building', buildingId } };
  switch (place?.kind) {
    case 'prestige':
      return { label: 'Престиж', target: { to: 'prestige', tab: 'prestige' } };
    case 'spot':
      return { label: 'Купить', target: { to: 'market', tab: 'spot' } };
    case 'exchange':
      return { label: 'Биржа', target: { to: 'market', tab: 'global' } };
    case 'trader':
      return { label: 'Торговец', target: { to: 'section', section: 'trader' } };
    case 'platforms':
      return { label: 'Платформы', target: { to: 'section', section: 'platforms' } };
    default:
      return null;
  }
}
