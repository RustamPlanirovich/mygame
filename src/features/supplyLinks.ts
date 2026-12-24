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
      // Здание закрыто чертежом: чертежи — своя вкладка (bigplan 73).
      return { label: 'Чертежи', target: { kind: 'section', section: 'prestige', prestigeTab: 'blueprints' } };
    case 'spot':
      return { label: 'Рынок базы', target: { kind: 'section', section: 'market', marketTab: 'spot' } };
    case 'exchange':
      return { label: 'Биржа', target: { kind: 'section', section: 'market', marketTab: 'global' } };
    case 'trader':
      return { label: 'Торговец', target: { kind: 'section', section: 'trader' } };
    case 'platforms':
      return { label: 'Платформы', target: { kind: 'section', section: 'platforms' } };
    default:
      return null;
  }
}
