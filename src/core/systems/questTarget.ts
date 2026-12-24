/** Куда ведёт «Показать ▸» у поручения (bigplan 73). null — вести некуда: ресурс добывают и ждут. */
import type { Quest } from '../gameTypes.tutorial';
import type { PanelSectionId } from '../../features/uiStore';
import type { GoalTarget } from './goalLinks';

const BUILD_SECTIONS: Record<string, PanelSectionId> = { any: 'build', platform: 'platforms', ship: 'fleet' };

export function questTarget({ type, target }: Pick<Quest, 'type' | 'target'>): GoalTarget | null {
  switch (type) {
    case 'build':
      // «Постройте что угодно», платформа и корабль — не строки каталога, а разделы.
      return target in BUILD_SECTIONS
        ? { to: 'section', section: BUILD_SECTIONS[target] }
        : { to: 'building', buildingId: target };
    case 'research':
      return target === 'any' ? { to: 'section', section: 'research' } : { to: 'technology', technologyId: target };
    case 'explore':
      return { to: 'section', section: 'galaxies' };
    case 'combat':
      return { to: 'section', section: 'combat' };
    case 'produce':
      return target === 'market_sale' ? { to: 'market', tab: 'spot' } : null;
    default:
      return null;
  }
}
