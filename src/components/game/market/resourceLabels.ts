/**
 * Подписи ресурсов для панелей биржи.
 *
 * Своего словаря здесь больше нет: он расходился с общим, и девять ресурсов на бирже назывались
 * не так, как на складе («Микросхема» и «Интегральная микросхема»), а правка подписи в редакторе
 * игры до биржи не доходила (аудит 12.2026, п. 188). Имена берутся из resourceLabel(), список —
 * из core/constants/market.ts.
 */

import { MARKET_RESOURCES as TRADEABLE_RESOURCES } from '../../../core/constants/market';
import type { TradeResourceType } from '../../../core/gameTypes.market';
import { resourceLabel } from '../../../core/i18n/label';

export { TRADEABLE_RESOURCES };

/** Геттеры, а не готовые строки: администратор может поправить подпись на ходу. */
export const RESOURCE_NAMES = Object.defineProperties(
  {},
  Object.fromEntries(
    TRADEABLE_RESOURCES.map((id) => [id, { enumerable: true, get: () => resourceLabel(id) }]),
  ),
) as Readonly<Record<TradeResourceType, string>>;

/** Название ресурса или самого ключа сейфа ('__credits__' -> «Кредиты»). */
export function vaultResourceName(resource: string): string {
  return resource === '__credits__' ? 'Кредиты' : resourceLabel(resource);
}
