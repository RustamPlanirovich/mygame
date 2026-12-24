/**
 * Название технологии ссылкой в дерево (bigplan 73). Технологии из эры будущей главы в дереве нет вовсе — такая
 * остаётся текстом с номером главы: ссылка привела бы туда, где её не показать.
 */
import { CHAPTERS, maxEraForPrestige, selectChapterPrestige } from '../../core/constants/chapters';
import { TECHNOLOGIES } from '../../core/constants/technologies';
import type { TechnologyId } from '../../core/gameTypes';
import { technologyLabel } from '../../core/i18n/label';
import { useGameStore } from '../../features/gameStore';
import { PlaceLink } from './PlaceLink';

export function TechLink({ id }: { id: TechnologyId }) {
  const maxEra = useGameStore((s) => maxEraForPrestige(selectChapterPrestige(s)));
  const era = TECHNOLOGIES[id]?.era ?? 0;
  const name = `«${technologyLabel(id)}»`;
  if (era <= maxEra) return <PlaceLink target={{ to: 'technology', technologyId: id }}>{name}</PlaceLink>;
  const chapter = CHAPTERS.find((c) => c.maxEra >= era);
  return <>{chapter ? `${name} — с главы ${chapter.number}` : name}</>;
}
