/**
 * Панель аналитики: мощность производства, окупаемость зданий и кредиты по времени.
 *
 * Здесь только то, чего нет больше нигде (bigplan 73): «Узкие места» повторяли «Цепочки», «Энергия» —
 * раздел «Энергия и экология», а «Обзор» выводил из них же одну оценку в процентах. История — из
 * analyticsStore, который пополняет игровой цикл.
 */

import { memo, useMemo } from 'react';
import { BarChart2, Calculator, Coins } from 'lucide-react';
import { askConfirm } from '../../../features/confirmStore';
import { useAnalyticsStore } from '../../../features/analyticsStore';
import { useUiStore, type AnalyticsTabId } from '../../../features/uiStore';
import { resourceLabel } from '../../../core/i18n/label';
import { Fold, Tabs, type TabItem } from '../../ui';
import { PlaceLink } from '../PlaceLink';
import { ProductionChartsGrid } from './ProductionChart';
import { ROICalculator } from './ROICalculator';
import { CreditsChart } from './CreditsChart';
import { TIME_RANGES, TIME_RANGE_LABEL, type TimeRange } from '../../../core/gameTypes.analytics';
import type { ResourceType } from '../../../core/gameTypes';

const TAB_ITEMS: TabItem<AnalyticsTabId>[] = [
  { id: 'production', label: 'Производство', icon: <BarChart2 className="h-4 w-4" /> },
  { id: 'roi', label: 'Окупаемость', icon: <Calculator className="h-4 w-4" /> },
  { id: 'credits', label: 'Кредиты', icon: <Coins className="h-4 w-4" /> },
];

const TIME_RANGE_TABS: TabItem<TimeRange>[] = TIME_RANGES.map((id) => ({ id, label: TIME_RANGE_LABEL[id] }));

/** Мемоизирована: родитель подписан на широкие срезы стора и перерисовывается с игровым шагом. */
export const AnalyticsPanel = memo(function AnalyticsPanel() {
  const activeTab = useUiStore((s) => s.analyticsTab);
  const setActiveTab = useUiStore((s) => s.setAnalyticsTab);
  return (
    <div className="space-y-3 p-3">
      <Tabs items={TAB_ITEMS} value={activeTab} onChange={setActiveTab} />
      {activeTab === 'production' && <ProductionTab />}
      {activeTab === 'roi' && <ROICalculator />}
      {activeTab === 'credits' && (
        <div className="space-y-3">
          <PeriodTabs />
          <CreditsChart />
        </div>
      )}
    </div>
  );
});

/** Период нужен только там, где есть история. */
const PeriodTabs = memo(function PeriodTabs() {
  const timeRange = useAnalyticsStore((s) => s.timeRange);
  const setTimeRange = useAnalyticsStore((s) => s.setTimeRange);
  return (
    <div className="flex items-center gap-2">
      <span className="shrink-0 text-2xs text-cyber-gray-500">Период:</span>
      <Tabs items={TIME_RANGE_TABS} value={timeRange} onChange={setTimeRange} size="sm" />
    </div>
  );
});

async function confirmReset(): Promise<void> {
  const agreed = await askConfirm({
    title: 'Очистить историю?',
    message: 'Графики производства и кредитов начнутся с нуля. На саму игру это не влияет.',
    confirmText: 'Очистить',
  });
  if (agreed) useAnalyticsStore.getState().reset();
}

const ProductionTab = memo(function ProductionTab() {
  const productionHistory = useAnalyticsStore((s) => s.productionHistory);
  const selectedResources = useAnalyticsStore((s) => s.selectedResources);
  const setSelectedResources = useAnalyticsStore((s) => s.setSelectedResources);
  const toggleResource = useAnalyticsStore((s) => s.toggleResource);
  const available = useMemo(() => Object.keys(productionHistory) as ResourceType[], [productionHistory]);

  return (
    <div className="space-y-3">
      <PeriodTabs />
      {available.length > 0 && (
        // Свёрнуто: двадцать кнопок выбора отодвигали сами графики на полэкрана вниз (bigplan 73).
        <Fold
          title="Выбрать ресурсы"
          note={selectedResources.length > 0 ? `показано ${selectedResources.length} из ${available.length}` : available.length > 6 ? 'показаны первые шесть' : 'показаны все'}
        >
          <div className="flex flex-wrap gap-2">
            {available.map((resource) => (
              <button
                key={resource}
                onClick={() => toggleResource(resource)}
                aria-pressed={selectedResources.includes(resource)}
                className={`btn btn-xs hud-touch ${selectedResources.includes(resource) ? 'btn-primary' : ''}`}
              >
                {resourceLabel(resource)}
              </button>
            ))}
            {selectedResources.length > 0 && (
              <button onClick={() => setSelectedResources([])} className="btn btn-xs btn-ghost hud-touch">
                Сбросить
              </button>
            )}
          </div>
        </Fold>
      )}
      <p className="text-2xs leading-relaxed text-cyber-gray-500">
        Мощность базы: сколько здания выпускали бы с учётом уровней, режимов, бонусов и доли энергии. Простой без сырья и
        из-за полных складов здесь не вычитается — его показывают <PlaceLink target={{ to: 'section', section: 'chains' }}>«Цепочки»</PlaceLink>.
      </p>
      <ProductionChartsGrid />
      {available.length > 0 && (
        <button onClick={() => void confirmReset()} className="btn btn-xs btn-block">
          Очистить историю
        </button>
      )}
    </div>
  );
});
