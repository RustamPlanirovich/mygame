/**
 * Кнопка к совету «где взять ресурс» (core/systems/supplyAdvice.ts). «Где взять» хром открывала шахты на
 * планете, где хрома нет: кнопка и текст решали порознь (bigplan 73).
 */

import type { SupplyPlace } from '../core/systems/supplyAdvice';
import type { IcarusLink } from './icarusLinks';

export function supplyLink(place: SupplyPlace | null): IcarusLink | null {
  switch (place?.kind) {
    case 'build':
      return { label: 'Поставить', target: { kind: 'section', section: 'build', buildCategory: place.category } };
    case 'research':
      return { label: 'Исследования', target: { kind: 'section', section: 'research' } };
    case 'prestige':
      return { label: 'Престиж', target: { kind: 'section', section: 'prestige' } };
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
