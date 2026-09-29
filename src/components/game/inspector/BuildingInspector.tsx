/**
 * Инспектор клетки со зданием: одна панель, четыре вкладки (Scens/17, §3.8).
 *
 * Было ~1500 строк одной прокруткой — заголовок, производство, буфер, политика рынка,
 * соседство, очередь улучшений, кнопки, — плюс отдельная модалка настроек со своими
 * вкладками. Нужное действие приходилось искать скроллом, а настройки закрывали карту.
 * Теперь как в Industry Idle: одно здание — одна панель.
 *
 *  - «Обзор»     — что делает, работает ли и насколько эффективно, уровень, эволюция,
 *                  улучшить / понизить / выключить / снести, очередь работ;
 *  - «Ресурсы»   — энергия, вход и выход, откуда берётся и куда уходит, буфер клетки;
 *  - «Соседство» — энергосеть, логистика, синергия и штрафы, район, кто рядом;
 *  - «Настройки» — режим, приоритеты, авто-продажа, правила, политика рынка.
 *
 * ВКЛАДКА СБРАСЫВАЕТСЯ НА «ОБЗОР» при выборе другой клетки. Это обеспечивает не эффект, а
 * ключ: TileInspector монтирует этот компонент с key по клетке, и новое здание получает
 * свежий useState. Эффект со сбросом на один кадр показывал бы у нового здания вкладку
 * прошлого.
 */

import { useState } from 'react';
import { Tabs, type TabItem } from '../../ui';
import { getBuildingIcon } from '../../../core/constants/buildingIcons';
import { GameIcon } from '../../ui/icons';
import type { SettingsTabId } from '../building/BuildingSettingsContent';
import { useTilePlacement, type BuildingTileContext } from './model';
import { OverviewTab } from './OverviewTab';
import { ResourcesTab } from './ResourcesTab';
import { NeighborhoodTab } from './NeighborhoodTab';
import { SettingsTab } from './SettingsTab';

type InspectorTabId = 'overview' | 'resources' | 'neighborhood' | 'settings';

const INSPECTOR_TABS: TabItem<InspectorTabId>[] = [
  { id: 'overview', label: 'Обзор' },
  { id: 'resources', label: 'Ресурсы' },
  { id: 'neighborhood', label: 'Соседство' },
  { id: 'settings', label: 'Настройки' },
];

export function BuildingInspector({ ctx }: { ctx: BuildingTileContext }) {
  const [tab, setTab] = useState<InspectorTabId>('overview');
  // С какой подвкладки открыть «Настройки»: ссылка «Правила» из «Обзора» ведёт сразу туда.
  const [settingsTab, setSettingsTab] = useState<SettingsTabId | undefined>(undefined);

  // Энергосеть и логистика нужны и «Обзору» (эффективность), и «Соседству» — считаем раз.
  const placement = useTilePlacement(ctx);

  const { building, level, isRuined } = ctx;
  const PlacedBuildIcon = getBuildingIcon(building.id);

  /*
   * «!» на «Соседстве», когда клетка вне энергосети: самая частая причина «здание стоит»
   * живёт именно там, и без метки её ищут по всем вкладкам.
   */
  const items = INSPECTOR_TABS.map((item) =>
    item.id === 'neighborhood' && placement && !placement.power.isPowered ? { ...item, badge: '!' } : item,
  );

  const changeTab = (next: InspectorTabId) => {
    // Обычный клик по вкладке открывает настройки с их первой подвкладки.
    setSettingsTab(undefined);
    setTab(next);
  };

  return (
    <div className="space-y-2">
      {/* Шапка видна на всех вкладках: во «Настройках» важно не перепутать, чьи они. */}
      <div>
        <div className={`font-bold flex items-center gap-2 ${isRuined ? 'text-cyber-red' : 'text-cyber-blue'}`}>
          <PlacedBuildIcon size={16} className={isRuined ? 'text-cyber-red' : 'text-cyber-blue'} />
          <span>{building.name}</span>
          <span className="text-cyber-green text-sm">Ур. {level}</span>
          {isRuined ? <GameIcon icon="broken_image" size={14} /> : null}
        </div>
        <div className="text-xs text-cyber-text-dim">На клетке · Всего установлено: {building.count}</div>
      </div>

      <Tabs items={items} value={tab} onChange={changeTab} />

      <div className="pt-1">
        {tab === 'overview' && (
          <OverviewTab
            ctx={ctx}
            placement={placement}
            onOpenRules={() => {
              setSettingsTab('rules');
              setTab('settings');
            }}
          />
        )}
        {tab === 'resources' && <ResourcesTab ctx={ctx} placement={placement} />}
        {tab === 'neighborhood' && <NeighborhoodTab ctx={ctx} placement={placement} />}
        {tab === 'settings' && <SettingsTab ctx={ctx} initialTab={settingsTab} />}
      </div>
    </div>
  );
}
