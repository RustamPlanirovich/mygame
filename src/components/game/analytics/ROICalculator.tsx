/**
 * Окупаемость зданий: таблица видов зданий, которые стоят на поле.
 *
 * Все числа — про ОДНО здание первого уровня по базовым ценам рынка (utils/roiCalculator.ts):
 * таблица отвечает на вопрос «что выгоднее поставить ещё», а не «сколько приносит база».
 */

import { memo, useMemo, useState } from 'react';
import { TrendingUp, ArrowUpDown, ArrowUp, ArrowDown, Zap, Info, ChevronDown, ChevronUp } from 'lucide-react';
import { useGameStore } from '../../../features/gameStore';
import { EmptyState, Panel, Stat } from '../../ui';
import { formatDuration, type BuildingROI } from '../../../core/gameTypes.analytics';
import { formatNumber } from '../../../core/math/format';
import { calculateAllBuildingsROI, getROIColor, getProfitabilityIcon } from '../../../utils/roiCalculator';
import { GameIcon } from '../../ui/icons';

type SortField = 'name' | 'payback' | 'profit' | 'energy';

const COLUMNS: readonly { field: SortField; label: string }[] = [
  { field: 'name', label: 'Здание' },
  { field: 'payback', label: 'Окупится за' },
  { field: 'profit', label: 'Прибыль/с' },
  { field: 'energy', label: 'Энергия/с' },
];

/** Сравнение «лучшее первым»: короткий срок, большая прибыль, малый расход энергии. */
const COMPARE: Record<SortField, (a: BuildingROI, b: BuildingROI) => number> = {
  name: (a, b) => a.buildingName.localeCompare(b.buildingName, 'ru'),
  // Не окупающиеся — в конец; Infinity − Infinity дал бы NaN и сломал сортировку.
  payback: (a, b) => (a.paybackSeconds ?? Number.MAX_VALUE) - (b.paybackSeconds ?? Number.MAX_VALUE),
  profit: (a, b) => b.netProfitPerSec.cmp(a.netProfitPerSec),
  energy: (a, b) => a.energyPerSec.cmp(b.energyPerSec),
};

const ROITableRow = memo(function ROITableRow({ roi, isExpanded, onToggle }: {
  roi: BuildingROI;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const profitable = roi.netProfitPerSec.gt(0);
  const Chevron = isExpanded ? ChevronUp : ChevronDown;

  return (
    <>
      <tr className="cursor-pointer transition-colors" onClick={onToggle}>
        <td>
          <div className="flex items-center gap-2">
            <span className="text-base"><GameIcon icon={getProfitabilityIcon(roi.profitability)} /></span>
            <span className="max-w-[150px] truncate text-xs text-cyber-gray-200" title={roi.buildingName}>
              {roi.buildingName}
            </span>
            <Chevron className="h-3 w-3 flex-shrink-0 text-cyber-gray-500" />
          </div>
        </td>
        <td className="text-right">
          <span className="text-xs font-bold" style={{ color: getROIColor(roi.hourlyReturn) }}>
            {roi.paybackSeconds === null ? 'не окупится' : formatDuration(roi.paybackSeconds)}
          </span>
        </td>
        <td className="text-right">
          {/* Токены интерфейса, а не hex: цвета правит администратор, переменная перекрашивается на лету. */}
          <span className="text-xs font-medium" style={{ color: profitable ? 'var(--accent)' : 'var(--danger)' }}>
            {profitable ? '+' : ''}{formatNumber(roi.netProfitPerSec)} ₡
          </span>
        </td>
        <td className="text-right">
          {roi.energyPerSec.gt(0) ? (
            <span className="flex items-center justify-end gap-1 text-xs text-yellow-400">
              <Zap className="h-3 w-3" />
              {formatNumber(roi.energyPerSec)}
            </span>
          ) : (
            <span className="text-xs text-cyber-gray-600">—</span>
          )}
        </td>
      </tr>

      {isExpanded && (
        <tr className="bg-cyber-gray-900/50">
          <td colSpan={COLUMNS.length}>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 py-1">
              <Stat label="Цена здания" value={`${formatNumber(roi.totalCost)} ₡`} />
              <Stat label="Стоит на поле" value={roi.count} />
              <Stat label="Выпуск/с" tone="accent" value={`${formatNumber(roi.revenuePerSec)} ₡`} />
              <Stat label="Сырьё/с" tone="danger" value={`${formatNumber(roi.inputCostPerSec)} ₡`} />
            </div>
          </td>
        </tr>
      )}
    </>
  );
});

export const ROICalculator = memo(function ROICalculator() {
  // Ссылка на каталог меняется при постройке и сносе, а не на каждом шаге игры.
  const buildings = useGameStore((s) => s.buildings);
  const rois = useMemo(() => calculateAllBuildingsROI(buildings), [buildings]);

  const [sort, setSort] = useState<{ field: SortField; reversed: boolean }>({ field: 'payback', reversed: false });
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const sorted = useMemo(() => {
    const list = [...rois].sort(COMPARE[sort.field]);
    return sort.reversed ? list.reverse() : list;
  }, [rois, sort]);

  const toggleSort = (field: SortField) =>
    setSort((prev) => ({ field, reversed: prev.field === field && !prev.reversed }));

  return (
    <div className="space-y-3">
      <Panel title="Окупаемость зданий" icon={<TrendingUp className="h-4 w-4" />}>
        <p className="flex gap-1.5 text-2xs leading-relaxed text-cyber-gray-400">
          <Info className="mt-0.5 h-3 w-3 shrink-0" />
          <span>
            За сколько вернётся цена ещё одного такого здания первого уровня, если продавать выпуск и покупать сырьё
            по базовым ценам рынка. Энергия в прибыль не входит: рыночной цены у неё нет.
          </span>
        </p>
      </Panel>

      {sorted.length === 0 ? (
        <EmptyState
          icon={<Info className="h-8 w-8" />}
          title="Сравнивать пока нечего"
          hint="Здесь появятся здания на поле, выпуск которых покупает рынок."
        />
      ) : (
        <div className="panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="data-table min-w-[380px] whitespace-nowrap">
              <thead>
                <tr>
                  {COLUMNS.map(({ field, label }) => {
                    const Icon = sort.field !== field ? ArrowUpDown : sort.reversed ? ArrowUp : ArrowDown;
                    return (
                      <th
                        key={field}
                        className="cursor-pointer transition-colors hover:text-cyber-gray-200"
                        onClick={() => toggleSort(field)}
                      >
                        <div className={`flex items-center gap-1 ${field === 'name' ? '' : 'justify-end'}`}>
                          {label}
                          <Icon className={`h-3 w-3 ${sort.field === field ? '' : 'opacity-30'}`} />
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {sorted.map((roi) => (
                  <ROITableRow
                    key={roi.buildingId}
                    roi={roi}
                    isExpanded={expandedId === roi.buildingId}
                    onToggle={() => setExpandedId(expandedId === roi.buildingId ? null : roi.buildingId)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
});
