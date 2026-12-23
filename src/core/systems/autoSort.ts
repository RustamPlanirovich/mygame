/**
 * «AUTO-SORT» — расчистка склада, который останавливает производство (аудит 12.2026, п. 157).
 *
 * ЧТО ЛОМАЛОСЬ. Улучшение списывало руду, лёд и углерод с 90–98% склада до 75–90% при любом
 * заполнении. Своего склада у каждого ресурса хватает на него одного: полная руда не мешает
 * никому, кроме рудника, который и так встанет. То есть игрок платил чертежами за то, что база
 * сжигала его сырьё и быстрее выкачивала жилы.
 *
 * КОГДА ПЕРЕПОЛНЕНИЕ ДЕЙСТВИТЕЛЬНО МЕШАЕТ. У здания с несколькими продуктами полный склад
 * ОДНОГО останавливает подвоз сырья целиком: забитый бензин глушит и пластик нефтезавода.
 * Только такой продукт и списывается — и только пока второму есть куда ехать: если полны оба,
 * расчистка ничего не запустит.
 *
 * Запас СВЕРХ лимита (его уменьшил администратор, снос склада или политика) завод тоже глушит,
 * но не списывается: лимит не даёт копить, а отбирать лежащее нельзя (п. 122, stockCeiling).
 */

import type { ResourceType } from '../gameTypes';

export interface AutoSortBuilding {
  production?: Partial<Record<string, unknown>>;
  consumption?: Partial<Record<string, unknown>>;
}

/**
 * Какие ресурсы пора расчистить.
 *
 * @param buildings здания, которые сейчас работают на карте
 * @param fillOf заполнение склада ресурса, 0..1; больше 1 — запас сверх лимита; NaN — склада нет
 * @param startRatio с какого заполнения начинать
 */
export function autoSortVictims(
  buildings: Iterable<AutoSortBuilding>,
  fillOf: (resource: ResourceType) => number,
  startRatio: number,
): Set<ResourceType> {
  const victims = new Set<ResourceType>();
  for (const b of buildings) {
    // Здание без сырья подвоза не ждёт — полный продукт ему не мешает делать остальные.
    if (!b.production || !b.consumption) continue;
    if (!Object.keys(b.consumption).some((r) => r !== 'energy')) continue;

    const outputs = Object.keys(b.production).filter(
      (r) => r !== 'energy' && Number(b.production?.[r]) > 0,
    ) as ResourceType[];
    if (outputs.length < 2) continue;

    const full = outputs.filter((r) => fillOf(r) >= startRatio);
    if (full.length > 0 && full.length < outputs.length) {
      for (const r of full) if (fillOf(r) <= 1) victims.add(r);
    }
  }
  return victims;
}
