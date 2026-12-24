/**
 * Панель аналитики: оценка базы, мощность производства, энергия, узкие места, окупаемость, кредиты.
 *
 * «Сейчас» считается из живого графа производства (hooks/useLiveProduction.ts), история — из
 * analyticsStore, который пополняет игровой цикл. Вкладки «Потери» и «Прибыль и убытки» убраны:
 * в них никто ничего не записывал, и они вечно показывали нули (аудит 12.2026, п. 168).
 */

import React, { memo, useMemo, useState } from 'react';
import { AlertTriangle, BarChart2, Calculator, Coins, Gauge, Zap } from 'lucide-react';
import { askConfirm } from '../../../features/confirmStore';
import { useAnalyticsStore } from '../../../features/analyticsStore';
import { useLiveProduction, type LiveProduction } from '../../../hooks/useLiveProduction';
import { resourceLabel } from '../../../core/i18n/label';
import { detectBottlenecks } from '../../../utils/bottleneckDetector';
import { Badge, Panel, Tabs, type TabItem } from '../../ui';
import { ProductionHoldNote } from '../ProductionHoldNote';
import { ProductionChartsGrid } from './ProductionChart';
import { BottleneckAnalyzer } from './BottleneckAnalyzer';
import { ROICalculator } from './ROICalculator';
import { EfficiencyScore } from './EfficiencyScore';
import { ResourceDistribution } from './ResourceDistribution';
import { CreditsChart } from './CreditsChart';
import { EnergyBreakdown } from './EnergyBreakdown';
import { TIME_RANGES, TIME_RANGE_LABEL, type Bottleneck, type TimeRange } from '../../../core/gameTypes.analytics';
import type { ResourceType } from '../../../core/gameTypes';

type TabId = 'overview' | 'production' | 'energy' | 'bottlenecks' | 'roi' | 'credits';

const TAB_DEFS: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Обзор', icon: Gauge },
  { id: 'production', label: 'Производство', icon: BarChart2 },
  { id: 'energy', label: 'Энергия', icon: Zap },
  { id: 'bottlenecks', label: 'Узкие места', icon: AlertTriangle },
  { id: 'roi', label: 'Окупаемость', icon: Calculator },
  { id: 'credits', label: 'Кредиты', icon: Coins },
];

const TIME_RANGE_TABS: TabItem<TimeRange>[] = TIME_RANGES.map((id) => ({ id, label: TIME_RANGE_LABEL[id] }));

/** Мемоизирована: родитель подписан на широкие срезы стора и перерисовывается с игровым шагом. */
export const AnalyticsPanel = memo(function AnalyticsPanel() {
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const live = useLiveProduction();
  const bottlenecks = useMemo(() => detectBottlenecks(live.graph), [live.graph]);
  const critical = bottlenecks.filter((b) => b.severity === 'critical').length;

  const tabItems = useMemo<TabItem<TabId>[]>(
    () =>
      TAB_DEFS.map(({ id, label, icon: Icon }) => ({
        id,
        label,
        icon: <Icon className="h-4 w-4" />,
        badge: id === 'bottlenecks' && critical > 0 ? critical : undefined,
      })),
    [critical],
  );

  return (
    <div className="flex h-full flex-col bg-cyber-gray-900">
      <div className="flex flex-none items-center gap-2 border-b border-cyber-gray-700 p-3">
        <BarChart2 className="h-5 w-5 shrink-0 text-cyber-green-400" />
        <h2 className="text-base font-bold text-cyber-gray-100">Аналитика</h2>
        {critical > 0 && (
          <Badge tone="danger" className="whitespace-nowrap">
            {critical} критично
          </Badge>
        )}
      </div>

      {/* Шесть вкладок в 400-пиксельную панель не влезают — ряд прокручивается (scroll). */}
      <div className="flex-none overflow-x-auto p-2">
        <Tabs items={tabItems} value={activeTab} onChange={setActiveTab} size="sm" scroll />
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {activeTab === 'overview' && <OverviewTab live={live} bottlenecks={bottlenecks} />}
        {activeTab === 'production' && <ProductionTab />}
        {activeTab === 'energy' && <EnergyBreakdown />}
        {activeTab === 'bottlenecks' && <BottleneckAnalyzer hold={live.hold} bottlenecks={bottlenecks} />}
        {activeTab === 'roi' && <ROICalculator />}
        {activeTab === 'credits' && (
          <div className="space-y-3">
            <PeriodTabs />
            <CreditsChart />
          </div>
        )}
      </div>
    </div>
  );
});

/** Один столбец: `lg:grid-cols-2` смотрит на ширину ОКНА, а панель всегда ~400px. */
function OverviewTab({ live, bottlenecks }: { live: LiveProduction; bottlenecks: readonly Bottleneck[] }) {
  return (
    <div className="space-y-3">
      <ProductionHoldNote hold={live.hold} />
      <EfficiencyScore live={live} bottlenecks={bottlenecks} />
      <ResourceDistribution type="resources" />
      <ResourceDistribution type="energy" />
    </div>
  );
}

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
        <Panel
          title="Ресурсы на графиках"
          actions={
            selectedResources.length > 0 && (
              <button onClick={() => setSelectedResources([])} className="btn btn-xs">
                Сбросить выбор
              </button>
            )
          }
        >
          <div className="flex flex-wrap gap-2">
            {available.map((resource) => (
              <button
                key={resource}
                onClick={() => toggleResource(resource)}
                aria-pressed={selectedResources.includes(resource)}
                className={`btn btn-xs capitalize ${selectedResources.includes(resource) ? 'btn-primary' : ''}`}
              >
                {resourceLabel(resource)}
              </button>
            ))}
          </div>
        </Panel>
      )}
      <p className="text-2xs leading-relaxed text-cyber-gray-500">
        Мощность базы: сколько здания выпускали бы с учётом уровней, режимов, бонусов и доли энергии. Простой без сырья и
        из-за полных складов здесь не вычитается — его показывают «Узкие места» и «Цепочки».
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
