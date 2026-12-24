/**
 * БОНУСЫ ПЛАНЕТ (аудит 12.2026, п. 68; решение владельца — включить).
 *
 * Карточки карт обещали бонусы вплоть до «+900% производство», а прочитать их было некому: из
 * всего определения карты игра исполняла только мирный режим и богатство жил. Здесь бонусы
 * карты сворачиваются в множители, и отсюда же строится подпись — обещание и дело берут одно число.
 *
 * ГДЕ ДЕЙСТВУЕТ. Только на базе: она и стоит на планете. У орбитальных платформ свой бонус — от
 * галактики. Исключение — цена постройки: она одна на базу и платформы.
 *
 * ЖИЛА БОНУСОМ НЕ РАСХОДУЕТСЯ. Запас клетки задан в часах работы добытчика, поэтому «+200% льда»
 * при обычном списании значило бы «втрое быстрее кончится» — тот же лёд за меньшее время. Прибавка
 * планеты идёт сверх списанного (`mapYield`).
 */

import type { ProceduralGalaxy, ResourceType } from '../gameTypes';
import type { MapBonus } from '../gameTypes.maps';
import { getMapDefinition } from '../constants/maps';
import { resourceLabel } from '../i18n/label';
import { galaxyEffectsOf } from './galaxyBonuses';

export interface MapEffects {
  /** Скорость всей базы — рядом с политиками и престижем. */
  production: number;
  /** Выпуск отдельных ресурсов. Нет в списке — бонуса нет. */
  byResource: Partial<Record<ResourceType, number>>;
  /** Выработка станций сверх общей скорости. */
  energy: number;
  /** Очки исследований. */
  research: number;
  /** Цена постройки и, значит, возврат за снос: меньше 1 — дешевле. */
  buildingCost: number;
}

/** Множитель из правки редактора. Ноль и мусор — это «бонуса нет», а не остановленная база. */
const usable = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 1);

export function mapEffectsOf(mapId: string | null | undefined): MapEffects {
  const out: MapEffects = { production: 1, byResource: {}, energy: 1, research: 1, buildingCost: 1 };
  const bonuses = mapId ? getMapDefinition(mapId)?.bonuses : undefined;
  for (const bonus of bonuses ?? []) {
    const value = usable(bonus.modifier);
    switch (bonus.type) {
      case 'production':
        if (bonus.resource) out.byResource[bonus.resource] = (out.byResource[bonus.resource] ?? 1) * value;
        else out.production *= value;
        break;
      case 'energy':
        out.energy *= value;
        break;
      case 'research':
        out.research *= value;
        break;
      case 'building_cost':
        out.buildingCost *= value;
        break;
    }
  }
  return out;
}

/**
 * Планета и открытые процедурные галактики вместе (bigplan 73). Они входят в шаг одними и теми же
 * множителями, поэтому выпуск, показанные ставки и прибавка сверх жилы узнают о галактиках сами.
 * Цены постройки галактики не касаются: она остаётся делом планеты (buildingPrice.ts).
 */
export function baseEffectsOf(
  mapId: string | null | undefined,
  galaxies: readonly ProceduralGalaxy[] | undefined,
): MapEffects {
  const planet = mapEffectsOf(mapId);
  const galaxy = galaxyEffectsOf(galaxies);
  const byResource = { ...planet.byResource };
  for (const [id, mult] of Object.entries(galaxy.byResource) as Array<[ResourceType, number]>) {
    // Выработку станций шаг берёт отдельным множителем (`energy` ниже), а не из таблицы ресурсов.
    if (id !== 'energy') byResource[id] = (byResource[id] ?? 1) * mult;
  }
  return {
    ...planet,
    byResource,
    production: planet.production * galaxy.production,
    energy: planet.energy * (galaxy.byResource.energy ?? 1),
    research: planet.research * galaxy.research,
  };
}

/**
 * Во сколько раз планета увеличивает добычу: на столько же меньше списывается с жилы. Меньше
 * единицы не бывает — медленная планета и так копает медленнее, терять при этом руду не за что.
 */
export const mapYield = (effects: MapEffects, resource: ResourceType): number =>
  Math.max(1, effects.production * (effects.byResource[resource] ?? 1));

/** «+50% к выпуску: Титан» — подпись бонуса из его же числа. */
export function describeMapBonus(bonus: MapBonus): string {
  const percent = Math.round((usable(bonus.modifier) - 1) * 1000) / 10;
  const text = `${percent < 0 ? '−' : '+'}${Math.abs(percent).toLocaleString('ru-RU')}%`;
  if (bonus.type === 'production') {
    return bonus.resource ? `${text} к выпуску: ${resourceLabel(bonus.resource)}` : `${text} к производству базы`;
  }
  if (bonus.type === 'energy') return `${text} к выработке энергии`;
  if (bonus.type === 'research') return `${text} к скорости исследований`;
  return `${text} к цене постройки`;
}
