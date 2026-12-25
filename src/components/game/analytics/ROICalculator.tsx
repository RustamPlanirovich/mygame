/**
 * Окупаемость зданий: таблица видов зданий, которые стоят на поле или уже открыты.
 *
 * Все числа — про ОДНО здание первого уровня по базовым ценам рынка (core/systems/payback.ts, формула общая с
 * «Аналитиком»): таблица отвечает на вопрос «что выгоднее поставить ещё», а не «сколько приносит база».
 */

import { memo, useCallback, useMemo, useState } from 'react';
import { TrendingUp, ArrowUp, ArrowDown, Info, ChevronDown, ChevronUp } from 'lucide-react';
import { buildingCostMultiplierOf, calculateCost, calculateCreditCost, useGameStore } from '../../../features/gameStore';
import { EmptyState, Panel, Stat } from '../../ui';
import type { DepositType } from '../../../core/gameTypes';
import { formatDuration, type BuildingROI } from '../../../core/gameTypes.analytics';
import { formatNumber, formatPrice } from '../../../core/math/format';
import { resourceLabel } from '../../../core/i18n/label';
import { buildingGateOf, isBuildingOpen } from '../../../core/systems/buildingAccess';
import { canPlaceOnGrid } from '../../../core/systems/defensePlacement';
import { energyNet } from '../../../core/systems/energyBalance';
import { fullResources } from '../../../core/systems/payback';
import { requiredDepositForBuilding } from '../../../core/systems/deposits';
import { freeDepositTypes } from '../../../core/systems/oracleAdvice';
import { calculateAllBuildingsROI, getROIColor } from '../../../utils/roiCalculator';
import { VeinNext } from '../building/VeinNext';
import { PlaceLink } from '../PlaceLink';

type SortField = 'name' | 'payback' | 'profit' | 'energy';

const COLUMNS: readonly { field: SortField; label: string }[] = [
  { field: 'name', label: 'Здание' },
  { field: 'payback', label: 'Окупится' },
  { field: 'profit', label: 'Прибыль/с' },
  { field: 'energy', label: '⚡/с' },
];

/** Сравнение «лучшее первым»: короткий срок, большая прибыль, малый расход энергии. */
const COMPARE: Record<SortField, (a: BuildingROI, b: BuildingROI) => number> = {
  name: (a, b) => a.buildingName.localeCompare(b.buildingName, 'ru'),
  // Не окупающиеся — в конец; Infinity − Infinity дал бы NaN и сломал сортировку.
  payback: (a, b) => (a.paybackSeconds ?? Number.MAX_VALUE) - (b.paybackSeconds ?? Number.MAX_VALUE),
  profit: (a, b) => b.netProfitPerSec.cmp(a.netProfitPerSec),
  energy: (a, b) => a.energyPerSec.cmp(b.energyPerSec),
};

const ROITableRow = memo(function ROITableRow({ roi, deposit, isExpanded, onToggle }: {
  roi: BuildingROI;
  /** Жила добытчика, свободных клеток которой больше нет: ставить ещё один негде. */
  deposit: DepositType | null;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const profitable = roi.netProfitPerSec.gt(0);
  const Chevron = isExpanded ? ChevronUp : ChevronDown;

  return (
    <>
      <tr className="cursor-pointer transition-colors" onClick={onToggle}>
        <td>
          {/* Имя целиком, в две строки: обрезанные «Завод Полупро…» и «Завод Полим…» не различить (bigplan 77).
              Слово переносится само: из-за «Нефтеперерабатывающего» столбец «⚡/с» уходил за край. */}
          <div className="flex items-center gap-1.5">
            <Chevron className="h-3 w-3 shrink-0 text-cyber-gray-500" />
            <span className="min-w-0 hyphens-auto text-xs text-cyber-gray-200 [hyphenate-limit-chars:16] [overflow-wrap:anywhere]">
              {roi.buildingName}
              {deposit ? (
                <span className="block text-cyber-gray-500">свободных жил нет</span>
              ) : (
                roi.count === 0 && <span className="block text-cyber-gray-500">ещё не построено</span>
              )}
            </span>
          </div>
        </td>
        <td className="text-right">
          <span className="whitespace-nowrap text-xs font-bold" style={{ color: getROIColor(roi.hourlyReturn) }}>
            {roi.paybackSeconds !== null ? formatDuration(roi.paybackSeconds) : roi.fullOutputs.length > 0 ? 'склад полон' : 'не окупится'}
          </span>
        </td>
        <td className="text-right">
          {/* Токены интерфейса, а не hex: цвета правит администратор, переменная перекрашивается на лету. */}
          <span className="whitespace-nowrap text-xs font-medium" style={{ color: profitable ? 'var(--accent)' : 'var(--danger)' }}>
            {profitable ? '+' : ''}{formatNumber(roi.netProfitPerSec)} ₡
          </span>
        </td>
        <td className="text-right">
          {roi.energyPerSec.gt(0) ? (
            <span className="whitespace-nowrap text-xs text-warning">{formatNumber(roi.energyPerSec)}</span>
          ) : (
            <span className="text-xs text-cyber-gray-600">—</span>
          )}
        </td>
      </tr>

      {isExpanded && (
        <tr className="bg-cyber-gray-900/50">
          <td colSpan={COLUMNS.length}>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 py-1">
              <Stat label="Цена здания" value={`${formatPrice(roi.totalCost)} ₡`} />
              <Stat label="Стоит на поле" value={roi.count} />
              <Stat label="Выпуск/с" tone="accent" value={`${formatNumber(roi.revenuePerSec)} ₡`} />
              <Stat label="Сырьё/с" tone="danger" value={`${formatNumber(roi.inputCostPerSec)} ₡`} />
            </div>
            {roi.fullOutputs.length > 0 && (
              <p className="whitespace-normal pb-1 text-2xs text-cyber-gray-400">
                Склад уже полон: {roi.fullOutputs.map(resourceLabel).join(', ')}. Пока его не продать и не потратить,
                новый выпуск ничего не принесёт.
              </p>
            )}
            <p className="whitespace-normal py-1 text-xs text-content-muted">
              {deposit ? (
                <VeinNext deposit={deposit} buildingId={roi.buildingId} />
              ) : (
                <PlaceLink target={{ to: 'building', buildingId: roi.buildingId }}>{roi.count > 0 ? 'Построить ещё' : 'Построить'}</PlaceLink>
              )}
            </p>
          </td>
        </tr>
      )}
    </>
  );
});

export const ROICalculator = memo(function ROICalculator() {
  // Ссылка на каталог меняется при постройке и сносе, а не на каждом шаге игры.
  const buildings = useGameStore((s) => s.buildings);
  const costMultiplier = useGameStore(buildingCostMultiplierOf);
  // Строкой, а не набором: набор каждый шаг новый, и таблица пересчитывалась бы пять раз в секунду.
  const fullKey = useGameStore((s) => [...fullResources(s.resources, energyNet(s))].sort().join(' '));
  // Открывают здание в других разделах — следить за этим на каждом шаге незачем.
  const technologies = useGameStore((s) => s.research.technologies);
  const cultureLevel = useGameStore((s) => s.culture.currentLevel);
  const rois = useMemo(() => {
    const gate = buildingGateOf(useGameStore.getState());
    return calculateAllBuildingsROI(
      buildings,
      (b) => ({ ...calculateCost(b, costMultiplier), credits: calculateCreditCost(b, costMultiplier) }),
      new Set(fullKey.split(' ')),
      (b) => isBuildingOpen(b, gate) && canPlaceOnGrid(b.id, 'base'),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- технологии и культура входят в замки через getState()
  }, [buildings, costMultiplier, fullKey, technologies, cultureLevel]);

  const [sort, setSort] = useState<{ field: SortField; reversed: boolean }>({ field: 'payback', reversed: false });
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Свободная жила пропадает, только когда на неё встали: добыча идёт под зданиями.
  const tiles = useGameStore((s) => s.grid.tiles);
  const free = useMemo(() => freeDepositTypes({ ...useGameStore.getState().grid, tiles }), [tiles]);
  const lacking = useCallback((id: string): DepositType | null => {
    const deposit = requiredDepositForBuilding(id);
    return deposit && !free.has(deposit) ? deposit : null;
  }, [free]);

  const sorted = useMemo(() => {
    const list = [...rois].sort(COMPARE[sort.field]);
    if (sort.reversed) list.reverse();
    // Лучшее по сроку, что поставить негде, занимало первую строку: такие — всегда в конец (bigplan 77).
    return [...list.filter((roi) => !lacking(roi.buildingId)), ...list.filter((roi) => lacking(roi.buildingId))];
  }, [rois, sort, lacking]);

  const toggleSort = (field: SortField) =>
    setSort((prev) => ({ field, reversed: prev.field === field && !prev.reversed }));

  return (
    <div className="space-y-3">
      <Panel title="Окупаемость зданий" icon={<TrendingUp className="h-4 w-4" />}>
        <p className="flex gap-1.5 text-2xs leading-relaxed text-cyber-gray-400">
          <Info className="mt-0.5 h-3 w-3 shrink-0" />
          <span>
            За сколько вернётся цена одного такого здания первого уровня, если продавать выпуск и покупать сырьё
            по базовым ценам рынка; единица энергии считается за кредит. Чем полон склад, то не стоит ничего. Расход
            сети — отдельный столбец, в прибыль он не входит. Так же считает и «Аналитик».
          </span>
        </p>
      </Panel>

      {sorted.length === 0 ? (
        <EmptyState
          icon={<Info className="h-8 w-8" />}
          title="Сравнивать пока нечего"
          hint="Здесь появятся открытые здания, выпуск которых покупает рынок."
        />
      ) : (
        <div className="panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="data-table [&_td]:px-1.5 [&_th]:px-1.5">
              <thead>
                <tr>
                  {COLUMNS.map(({ field, label }) => {
                    const Icon = sort.reversed ? ArrowUp : ArrowDown;
                    return (
                      <th
                        key={field}
                        className="cursor-pointer transition-colors hover:text-cyber-gray-200"
                        onClick={() => toggleSort(field)}
                      >
                        <div className={`flex items-center gap-1 ${field === 'name' ? '' : 'justify-end'}`}>
                          <span className="whitespace-nowrap">{label}</span>
                          {/* Стрелка — только у выбранного столбца: четыре значка съедали ширину последнего. */}
                          {sort.field === field && <Icon className="h-3 w-3 shrink-0" />}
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
                    deposit={lacking(roi.buildingId)}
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
