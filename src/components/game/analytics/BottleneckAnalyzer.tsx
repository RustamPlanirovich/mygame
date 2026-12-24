/**
 * BottleneckAnalyzer Component
 *
 * Анализ и отображение узких мест производства
 */

import { memo } from 'react';
import { AlertTriangle, AlertCircle, Info, Skull, Clock } from 'lucide-react';
import { EmptyState, Panel, Stat } from '../../ui';
import type { Bottleneck } from '../../../core/gameTypes.analytics';
import { getSeverityColor, formatDuration } from '../../../core/gameTypes.analytics';
import { formatNumber, formatRate } from '../../../core/math/format';
import { resourceLabel } from '../../../core/i18n/label';
import { GameIcon } from '../../ui/icons';
import { ProductionHoldNote } from '../ProductionHoldNote';
import type { ProductionHold } from '../../../core/systems/productionHold';
import type { FlowSource } from '../../../core/systems/productionGraph';

const SEVERITY_ICON = {
  low: Info,
  medium: AlertCircle,
  high: AlertTriangle,
  critical: Skull,
} as const;

const SEVERITY_LABEL = {
  low: 'Низкий',
  medium: 'Средний',
  high: 'Высокий',
  critical: 'Критично',
} as const;

/** Сколько зданий назвать поимённо. */
const SOURCES_SHOWN = 3;

function SourceList({ title, rows, chip }: { title: string; rows: readonly FlowSource[]; chip: string }) {
  return (
    <div>
      <span className="mb-1 block">{title}:</span>
      <div className="flex flex-wrap gap-1">
        {rows.length === 0 && <span className="text-red-400">никто</span>}
        {rows.slice(0, SOURCES_SHOWN).map((row) => (
          <span key={row.key} className={`rounded px-1.5 py-0.5 ${chip}`}>
            {row.label} ×{row.tiles}
          </span>
        ))}
        {rows.length > SOURCES_SHOWN && <span className="text-cyber-gray-500">+{rows.length - SOURCES_SHOWN}</span>}
      </div>
    </div>
  );
}

interface BottleneckCardProps {
  bottleneck: Bottleneck;
}

const BottleneckCard = memo(function BottleneckCard({ bottleneck }: BottleneckCardProps) {
  const { node } = bottleneck;
  const SeverityIcon = SEVERITY_ICON[bottleneck.severity];
  const severityColor = getSeverityColor(bottleneck.severity);

  return (
    <div className="card" style={{ borderColor: severityColor }}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <SeverityIcon className="h-4 w-4 shrink-0" style={{ color: severityColor }} />
          <span
            className="truncate text-sm font-medium capitalize"
            style={{ color: severityColor }}
          >
            {resourceLabel(bottleneck.resource)}
          </span>
        </div>
        <span
          className="shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-2xs"
          style={{
            backgroundColor: `${severityColor}20`,
            color: severityColor,
          }}
        >
          {SEVERITY_LABEL[bottleneck.severity]}
        </span>
      </div>

      <div className="mb-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
        <Stat
          label="Производство"
          tone="accent"
          value={formatRate(node.production)}
        />
        <Stat
          label="Потребление"
          tone="danger"
          value={formatRate(node.consumption)}
        />
        <Stat
          label="Дефицит"
          tone="warning"
          value={`−${formatRate(bottleneck.deficit)}`}
        />
        <Stat label="Запас" value={formatNumber(node.stock?.amount ?? 0)} />
      </div>

      <div className="mb-2 flex items-center gap-1.5 text-2xs text-yellow-400">
        <Clock className="h-3 w-3 shrink-0" />
        {bottleneck.timeToDepletion === null
          ? 'Запаса нет: потребители простаивают'
          : `Запаса хватит на ${formatDuration(bottleneck.timeToDepletion)}`}
      </div>

      {/*
        Производители и потребители — друг под другом, а не в две колонки: названия зданий
        длинные, и в половине карточки они рассыпались по одному слову на строку.
      */}
      <div className="mb-2 space-y-1.5 text-2xs text-cyber-gray-400">
        <SourceList title="Производят" rows={node.producers} chip="bg-green-900/30 text-green-400" />
        <SourceList title="Потребляют" rows={node.consumers} chip="bg-red-900/30 text-red-400" />
      </div>

      <div className="rounded bg-cyber-gray-900/50 p-2 text-2xs leading-relaxed">
        <p className="text-cyber-gray-300">{bottleneck.recommendation}</p>
      </div>
    </div>
  );
});

export const BottleneckAnalyzer = memo(function BottleneckAnalyzer({
  hold,
  bottlenecks,
}: {
  hold: ProductionHold | null;
  bottlenecks: readonly Bottleneck[];
}) {
  const criticalCount = bottlenecks.filter(b => b.severity === 'critical').length;
  const highCount = bottlenecks.filter(b => b.severity === 'high').length;
  const mediumCount = bottlenecks.filter(b => b.severity === 'medium').length;
  const lowCount = bottlenecks.filter(b => b.severity === 'low').length;

  return (
    <div className="space-y-4">
      {/* Сначала — главная причина, та же, что в шапке: ниже только сырьё (bigplan 73). */}
      <ProductionHoldNote hold={hold} />

      {/* Summary */}
      <Panel
        title="Анализ узких мест"
      >
        {bottlenecks.length === 0 ? (
          <EmptyState
            icon={<span className="text-4xl"><GameIcon icon="✅" /></span>}
            title={<span className="text-green-400">Сырья хватает всем зданиям на поле</span>}
            hint={hold ? 'Что держит выпуск, написано выше' : 'Ни сырьё, ни склады, ни энергия выпуск не держат'}
          />
        ) : (
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            <div className="min-w-0 rounded bg-red-900/20 p-1.5">
              <Stat align="center" tone="danger" label="Критичных" value={criticalCount} />
            </div>
            <div className="min-w-0 rounded bg-orange-900/20 p-1.5">
              <Stat align="center" tone="warning" label="Высоких" value={highCount} />
            </div>
            <div className="min-w-0 rounded bg-yellow-900/20 p-1.5">
              <Stat align="center" tone="warning" label="Средних" value={mediumCount} />
            </div>
            <div className="min-w-0 rounded bg-blue-900/20 p-1.5">
              <Stat align="center" tone="info" label="Низких" value={lowCount} />
            </div>
          </div>
        )}
      </Panel>

      {/* Bottleneck Cards */}
      {bottlenecks.length > 0 && (
        /* Карточки в один столбец: в половине 400-пиксельной панели они нечитаемы. */
        <div className="grid grid-cols-1 gap-3">
          {bottlenecks.map(bottleneck => (
            <BottleneckCard key={bottleneck.id} bottleneck={bottleneck} />
          ))}
        </div>
      )}
    </div>
  );
});
