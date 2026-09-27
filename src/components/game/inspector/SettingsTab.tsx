/**
 * Вкладка «Настройки» инспектора (Scens/17, §3.8): режим, приоритеты, авто-продажа, правила
 * и политика рынка — всё, что игрок в этом здании ПЕРЕКЛЮЧАЕТ.
 *
 * Первые четыре — то, что раньше открывалось модалкой по кнопке «НАСТРОЙКИ»; теперь то же
 * содержимое (BuildingSettingsContent) рендерится прямо здесь. Политика рынка переехала сюда
 * из прокрутки инспектора: это тоже переключатели, а не сведения о ресурсах.
 */

import { useGameStore } from '../../../features/gameStore';
import { chapterPrestigeOf, isSectionUnlocked } from '../../../core/constants/chapters';
import { isBuildingDisableable } from '../../../core/constants/buildingCategories';
import type { TradeResourceType } from '../../../core/gameTypes';
import { RESOURCE_LABEL } from '../../../core/constants/labels';
import { GameIcon } from '../../ui/icons';
import { BuildingSettingsContent, type SettingsTabId } from '../building/BuildingSettingsContent';
import type { BuildingTileContext } from './model';

/** Ресурсы, которыми торгует политика клетки. Список прежний. */
const POLICY_RESOURCES: TradeResourceType[] = ['ore', 'ice', 'carbon', 'steel'];

interface SettingsTabProps {
  ctx: BuildingTileContext;
  /** С какой подвкладки открыть настройки (ссылка «Правила» из «Обзора»). */
  initialTab?: SettingsTabId;
}

export function SettingsTab({ ctx, initialTab }: SettingsTabProps) {
  const { grid, tileKey, buildingId, platformId } = ctx;
  // Политика рынка (импорт/экспорт) существует только вместе с биржей (Scens/16, §1.4).
  const marketUnlocked = useGameStore((s) => isSectionUnlocked('market', chapterPrestigeOf(s)));
  const setTileMarketPolicy = useGameStore((s) => s.setTileMarketPolicy);

  const tileMarketPolicy = grid.marketPolicy[tileKey] ?? {};

  return (
    <div className="space-y-3">
      {/*
        Настройки клетки и политика рынка пишутся в сетку ГЛАВНОЙ базы (действия стора берут
        state.grid), а тик платформы их не читает. Прятать их на платформе не стали — так
        было и с модалкой, — но молча показывать переключатели, которые здесь ничего не
        меняют, нельзя.
      */}
      {platformId && (
        <div className="text-[10px] p-2 rounded border bg-amber-900/25 border-amber-500/50 text-amber-200">
          <GameIcon icon="⚠️" /> На платформе эти настройки не действуют: тик платформы не знает
          режимов, приоритетов и правил, а переключатели пишут в клетку главной базы с теми же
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
          энергетики, складов, обороны, лабораторий и политических зданий нет режимов,
          приоритетов и правил.
        </div>
      )}

      {marketUnlocked ? (
        <div className="pt-2 border-t border-cyber-gray/50">
          <div className="text-xs text-cyber-text-dim mb-2">Политика рынка (автоторговля)</div>
          <div className="text-[10px] text-cyber-gray-light mb-2 italic">
            <GameIcon icon="💡" /> ИМП: Автоматически докупать ресурс с рынка если не хватает для производства<br/>
            <GameIcon icon="💡" /> ЭКС: Автоматически продавать излишки ресурса <GameIcon icon="→" /> конвертация в <GameIcon icon="⚡" />энергию<br/>
            <GameIcon icon="⚠️" /> Автопродажа останавливается если энергия переполнена (достигнут лимит)
          </div>
          <div className="space-y-1">
            {POLICY_RESOURCES.map((r) => {
              const p = tileMarketPolicy[r];
              const imp = Boolean(p?.import);
              const exp = Boolean(p?.export);
              return (
                <div key={r} className="flex items-center justify-between gap-2 text-xs">
                  <div className="text-cyber-text-dim">{RESOURCE_LABEL[r]}</div>
                  <div className="flex items-center gap-2">
                    <button
                      className={`cyber-button text-xs py-1 px-2 ${imp ? '' : 'opacity-50'}`}
                      onClick={() => setTileMarketPolicy(tileKey, r, { import: !imp })}
                      title="Разрешить докупать ресурс на рынке, если не хватает для работы"
                    >
                      ИМП
                    </button>
                    <button
                      className={`cyber-button text-xs py-1 px-2 ${exp ? '' : 'opacity-50'}`}
                      onClick={() => setTileMarketPolicy(tileKey, r, { export: !exp })}
                      title="Разрешить автопродажу излишков ресурса с этой клетки"
                    >
                      ЭКС
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
