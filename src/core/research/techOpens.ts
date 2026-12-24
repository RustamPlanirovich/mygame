/**
 * «Открывает 13 зданий» — а какие? Глава 3 ведёт к библиотеке, той нужен пластик, пластику — завод из
 * «Продвинутой переработки», и найти его по одному числу было нельзя (bigplan 71).
 */
import type { Building, Technology } from '../gameTypes';
import { plural } from '../i18n/plural';

/** «Открывает 2 здания: «Нефтяная вышка», «…»»; `null` — технология зданий не открывает. */
export function techOpensText(tech: Pick<Technology, 'unlocks'>, buildings: readonly Pick<Building, 'id' | 'name'>[]): string | null {
  // Id без здания в каталоге молча пропускаем: сырой id игроку не показываем.
  const names = (tech.unlocks.buildings ?? []).flatMap((id) => {
    const name = buildings.find((b) => b.id === id)?.name;
    return name ? [`«${name}»`] : [];
  });
  if (names.length === 0) return null;
  return `Открывает ${names.length} ${plural(names.length, 'здание', 'здания', 'зданий')}: ${names.join(', ')}`;
}
