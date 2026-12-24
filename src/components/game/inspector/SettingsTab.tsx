/**
 * Вкладка «Настройки» инспектора (Scens/17, §3.8): режим, авто-продажа, правила и торговля за энергию —
 * всё, что игрок в этом здании ПЕРЕКЛЮЧАЕТ. Только у базы: на платформе вкладки нет (BuildingInspector).
 */

import { useGameStore } from '../../../features/gameStore';
import { chapterPrestigeOf, isSectionUnlocked } from '../../../core/constants/chapters';
import { isBuildingDisableable } from '../../../core/constants/buildingCategories';
import { computeTradeMultiplier } from '../../../core/constants/progression';
import { resourceLabel } from '../../../core/i18n/label';
import { formatNumber } from '../../../core/math/format';
import { tileTrade, type TileTradeRow } from '../../../core/systems/tileTrade';
import { useOpenSpotGoods } from '../../../hooks/useSpotGoods';
import { BuildingSettingsContent } from '../building/BuildingSettingsContent';
import type { BuildingTileContext } from './model';

interface SettingsTabProps {
  ctx: BuildingTileContext;
  /** Пришли по ссылке «Правила» из «Обзора». */
  openRules: boolean;
}

export function SettingsTab({ ctx, openRules }: SettingsTabProps) {
  const { tileKey, buildingId } = ctx;
  // Торговля здания существует только вместе с биржей (Scens/16, §1.4).
  const marketUnlocked = useGameStore((s) => isSectionUnlocked('market', chapterPrestigeOf(s)));

  return (
    <div className="space-y-3">
      {isBuildingDisableable(buildingId) ? (
        <BuildingSettingsContent tileKey={tileKey} openRules={openRules} />
      ) : (
        <p className="text-[12px] leading-snug text-content-muted">
          Режимов и правил у этого здания нет: энергетику, склады, оборону, лаборатории и политические здания
          нельзя остановить.
        </p>
      )}
      {marketUnlocked && <TileTradeSettings ctx={ctx} />}
    </div>
  );
}

function TileTradeSettings({ ctx }: { ctx: BuildingTileContext }) {
  const { grid, tileKey, building } = ctx;
  const setTileMarketPolicy = useGameStore((s) => s.setTileMarketPolicy);
  const prices = useGameStore((s) => s.market.prices);
  const tradeMargin = useGameStore((s) => computeTradeMultiplier(s.research.levels));
  const openToBuy = useOpenSpotGoods();

  const { inputs, outputs, leftovers } = tileTrade(building, grid.marketPolicy[tileKey], { prices, tradeMargin, openToBuy });
  if (inputs.length + outputs.length + leftovers.length === 0) return null;

  const line = (row: TileTradeRow, name: string) => (
    <div key={`${row.resource}-${row.side}`} className="flex items-center justify-between gap-2 text-[12px]">
      <div className="min-w-0">
        <div className="text-content-primary">{name}</div>
        <div className="text-[12px] font-normal text-content-muted">
          {row.locked
            ? 'рынок пока не продаёт: откройте производство'
            : `${row.side === 'import' ? 'заплатит' : 'получит'} ${formatNumber(row.energyPerUnit)} ⚡ за единицу`}
        </div>
      </div>
      <button
        type="button"
        aria-pressed={row.enabled}
        disabled={row.locked}
        className={`btn hud-touch shrink-0 px-2.5 py-1 text-[12px] ${row.enabled ? 'btn-primary' : ''}`}
        onClick={() => setTileMarketPolicy(tileKey, row.resource, { [row.side]: !row.enabled })}
      >
        {row.enabled ? 'Включено' : 'Выключено'}
      </button>
    </div>
  );

  return (
    <div className="space-y-3 border-t border-edge-subtle pt-2">
      <div className="text-sm font-semibold text-content-primary">
        Торговля за энергию
        <div className="text-[12px] font-normal text-content-muted">
          Здесь платят и получают энергию из накопителя, а не кредиты. За кредиты продаёт «Авто-продажа».
        </div>
      </div>
      {inputs.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[12px] font-normal text-content-muted">Докупать сырьё, когда его не хватает для работы</div>
          {inputs.map((row) => line(row, resourceLabel(row.resource)))}
        </div>
      )}
      {outputs.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[12px] font-normal text-content-muted">
            Менять выпуск на энергию — весь, мимо склада, пока накопитель заполнен меньше чем на 85%
          </div>
          {outputs.map((row) => line(row, resourceLabel(row.resource)))}
        </div>
      )}
      {leftovers.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[12px] font-normal text-content-muted">Осталось от прежних настроек — этому зданию не нужно, можно выключить</div>
          {leftovers.map((row) =>
            line(row, `${resourceLabel(row.resource)}: ${row.side === 'import' ? 'докупка' : 'обмен на энергию'}`),
          )}
        </div>
      )}
    </div>
  );
}
