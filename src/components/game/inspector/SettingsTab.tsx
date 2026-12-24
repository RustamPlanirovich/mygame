/**
 * Вкладка «Настройки» инспектора (Scens/17, §3.8): режим, приоритеты, авто-продажа, правила
 * и торговля за энергию — всё, что игрок в этом здании ПЕРЕКЛЮЧАЕТ.
 *
 * Первые четыре — то, что раньше открывалось модалкой по кнопке «НАСТРОЙКИ»; теперь то же
 * содержимое (BuildingSettingsContent) рендерится прямо здесь. Торговля за энергию (бывшая «Политика
 * рынка») переехала сюда из прокрутки инспектора: это тоже переключатели, а не сведения о ресурсах.
 */

import { useGameStore } from '../../../features/gameStore';
import { chapterPrestigeOf, isSectionUnlocked } from '../../../core/constants/chapters';
import { isBuildingDisableable } from '../../../core/constants/buildingCategories';
import { computeTradeMultiplier } from '../../../core/constants/progression';
import { resourceLabel } from '../../../core/i18n/label';
import { formatNumber } from '../../../core/math/format';
import { tileTrade, type TileTradeRow } from '../../../core/systems/tileTrade';
import { useOpenSpotGoods } from '../../../hooks/useSpotGoods';
import { GameIcon } from '../../ui/icons';
import { BuildingSettingsContent, type SettingsTabId } from '../building/BuildingSettingsContent';
import type { BuildingTileContext } from './model';

interface SettingsTabProps {
  ctx: BuildingTileContext;
  /** С какой подвкладки открыть настройки (ссылка «Правила» из «Обзора»). */
  initialTab?: SettingsTabId;
}

export function SettingsTab({ ctx, initialTab }: SettingsTabProps) {
  const { tileKey, buildingId, platformId } = ctx;
  // Торговля здания существует только вместе с биржей (Scens/16, §1.4).
  const marketUnlocked = useGameStore((s) => isSectionUnlocked('market', chapterPrestigeOf(s)));

  return (
    <div className="space-y-3">
      {/*
        Настройки клетки пишутся в сетку ГЛАВНОЙ базы (действия стора берут
        state.grid), а тик платформы их не читает. Прятать их на платформе не стали — так
        было и с модалкой, — но молча показывать переключатели, которые здесь ничего не
        меняют, нельзя.
      */}
      {platformId && (
        <div className="text-[10px] p-2 rounded border bg-amber-900/25 border-amber-500/50 text-amber-200">
          <GameIcon icon="⚠️" /> На платформе эти настройки не действуют: тик платформы не знает
          режимов и правил, а переключатели пишут в клетку главной базы с теми же
          координатами.
        </div>
      )}

      {/* ФАЗА 5: ПРОДВИНУТЫЕ НАСТРОЙКИ ЗДАНИЯ — раньше модалка, теперь прямо во вкладке. */}
      {isBuildingDisableable(buildingId) ? (
        <BuildingSettingsContent tileKey={tileKey} initialTab={initialTab} />
      ) : (
        /*
          Кнопка настроек и раньше была только у зданий, которые можно остановить: у
          энергетики, складов, обороны и лабораторий нет ни режимов, ни остановки, и правила
          им не к чему применять.
        */
        <div className="text-xs text-cyber-gray-light p-2 rounded border bg-cyber-dark/40 border-cyber-gray/30">
          <GameIcon icon="⚙️" /> Это здание нельзя остановить, и настраивать в нём нечего: у
          энергетики, складов, обороны, лабораторий и политических зданий нет режимов
          и правил.
        </div>
      )}

      {/* На платформе не показываем: переключатель включил бы торговлю зданию базы с теми же координатами. */}
      {marketUnlocked && !platformId && <TileTradeSettings ctx={ctx} />}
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
    <div key={`${row.resource}-${row.side}`} className="flex items-center justify-between gap-2 text-xs">
      <div className="min-w-0">
        <div className="text-cyber-text">{name}</div>
        <div className="text-2xs text-cyber-text-dim">
          {row.locked
            ? 'рынок пока не продаёт: откройте производство'
            : `${row.side === 'import' ? 'заплатит' : 'получит'} ${formatNumber(row.energyPerUnit)} ⚡ за единицу`}
        </div>
      </div>
      <button
        type="button"
        aria-pressed={row.enabled}
        disabled={row.locked}
        className={`btn btn-xs min-h-11 shrink-0 md:min-h-0 ${row.enabled ? 'btn-primary' : ''}`}
        onClick={() => setTileMarketPolicy(tileKey, row.resource, { [row.side]: !row.enabled })}
      >
        {row.enabled ? 'Включено' : 'Выключено'}
      </button>
    </div>
  );

  return (
    <div className="space-y-3 border-t border-cyber-gray/50 pt-2">
      <div className="text-xs text-cyber-text">
        <GameIcon icon="⚡" /> Торговля за энергию
        <div className="text-2xs text-cyber-text-dim">
          Здесь платят и получают энергию из накопителя, а не кредиты. За кредиты продаёт «Авто-продажа».
        </div>
      </div>
      {inputs.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-2xs text-cyber-text-dim">Докупать сырьё, когда его не хватает для работы</div>
          {inputs.map((row) => line(row, resourceLabel(row.resource)))}
        </div>
      )}
      {outputs.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-2xs text-cyber-text-dim">
            Менять выпуск на энергию — весь, мимо склада, пока накопитель заполнен меньше чем на 85%
          </div>
          {outputs.map((row) => line(row, resourceLabel(row.resource)))}
        </div>
      )}
      {leftovers.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-2xs text-cyber-text-dim">Осталось от прежних настроек — этому зданию не нужно, можно выключить</div>
          {leftovers.map((row) =>
            line(row, `${resourceLabel(row.resource)}: ${row.side === 'import' ? 'докупка' : 'обмен на энергию'}`),
          )}
        </div>
      )}
    </div>
  );
}
