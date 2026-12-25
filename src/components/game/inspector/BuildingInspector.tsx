/**
 * Инспектор клетки со зданием: одна панель, три вкладки (Scens/17, §3.8; bigplan 73).
 *
 *  - «Обзор»     — работает ли и почему нет, что выпускает и берёт, улучшение, снос;
 *  - «Соседство» — энергосеть, логистика, синергия и штрафы, район, кто рядом;
 *  - «Настройки» — режим, авто-продажа, правила, торговля за энергию.
 *
 * «Ресурсы» были четвёртой вкладкой: за выпуском и расходом — тем, ради чего здание и открывают, — ходили
 * в отдельный экран. Теперь они в «Обзоре».
 *
 * ВКЛАДКА СБРАСЫВАЕТСЯ НА «ОБЗОР» при выборе другой клетки. Это обеспечивает не эффект, а
 * ключ: TileInspector монтирует этот компонент с key по клетке, и новое здание получает
 * свежий useState. Эффект со сбросом на один кадр показывал бы у нового здания вкладку
 * прошлого.
 */

import { useMemo, useState } from 'react';
import { chapterPrestigeOf, isSectionUnlocked } from '../../../core/constants/chapters';
import { isBuildingDisableable } from '../../../core/constants/buildingCategories';
import { hasTileTrade } from '../../../core/systems/tileTrade';
import { useGameStore } from '../../../features/gameStore';
import { Tabs, type TabItem } from '../../ui';
import { useTilePlacement, type BuildingTileContext } from './model';
import { OverviewTab } from './OverviewTab';
import { NeighborhoodTab } from './NeighborhoodTab';
import { SettingsTab } from './SettingsTab';

type InspectorTabId = 'overview' | 'neighborhood' | 'settings';

const INSPECTOR_TABS: TabItem<InspectorTabId>[] = [
  { id: 'overview', label: 'Обзор' },
  { id: 'neighborhood', label: 'Соседство' },
  { id: 'settings', label: 'Настройки' },
];

export function BuildingInspector({ ctx }: { ctx: BuildingTileContext }) {
  const [tab, setTab] = useState<InspectorTabId>('overview');
  // Ссылка «Правила» из «Обзора» ведёт в «Настройки» с уже раскрытыми правилами.
  const [openRules, setOpenRules] = useState(false);

  // Энергосеть и логистика нужны и «Обзору» (эффективность), и «Соседству» — считаем раз.
  const placement = useTilePlacement(ctx);

  const { grid, buildingId, level, platformId } = ctx;
  const same = useMemo(() => Object.values(grid.tiles).filter((id) => id === buildingId).length, [grid.tiles, buildingId]);

  // У панели и библиотеки в «Настройках» была одна фраза «здесь ничего нет»: вкладки у них нет (bigplan 77).
  const marketUnlocked = useGameStore((s) => isSectionUnlocked('market', chapterPrestigeOf(s)));
  const hasSettings =
    !platformId &&
    (isBuildingDisableable(buildingId) || (marketUnlocked && hasTileTrade(ctx.building, grid.marketPolicy[ctx.tileKey])));

  /*
   * «!» на «Соседстве», когда клетка вне энергосети: самая частая причина «здание стоит»
   * живёт именно там, и без метки её ищут по всем вкладкам.
   */
  const items = INSPECTOR_TABS.map((item) =>
    item.id === 'neighborhood' && placement && !placement.power.isPowered ? { ...item, badge: '!' } : item,
    // Режимов и правил платформа не знает, а переключатели писали в здание БАЗЫ с теми же координатами.
  ).filter((item) => item.id !== 'settings' || hasSettings);

  const changeTab = (next: InspectorTabId) => {
    setOpenRules(false);
    setTab(next);
  };

  return (
    <div className="space-y-2">
      {/* Имя — в заголовке панели; строка с уровнем видна на всех вкладках. */}
      <p className="text-[12px] tabular-nums text-content-muted">
        <span className="font-semibold text-content-primary">ур. {level}</span>
        {same > 1 && ` · таких ${same}`}
      </p>

      <Tabs items={items} value={tab} onChange={changeTab} />

      <div className="pt-1">
        {tab === 'overview' && (
          <OverviewTab
            ctx={ctx}
            placement={placement}
            onOpenRules={() => {
              setOpenRules(true);
              setTab('settings');
            }}
            onOpenNeighborhood={() => changeTab('neighborhood')}
          />
        )}
        {tab === 'neighborhood' && <NeighborhoodTab ctx={ctx} placement={placement} />}
        {tab === 'settings' && <SettingsTab ctx={ctx} openRules={openRules} />}
      </div>
    </div>
  );
}
