/**
 * EnergyBreakdown Component
 *
 * Кто сейчас даёт и кто берёт энергию: вклад зданий из энергобаланса тика.
 */

import { memo, useMemo } from 'react';
import { Zap, TrendingUp, TrendingDown } from 'lucide-react';
import { useGameStore } from '../../../features/gameStore';
import { Alert, EmptyState, Meter, Panel, Stat } from '../../ui';
import { D, formatNumber } from '../../../core/math/format';
import { energyByBuilding, energyNet } from '../../../core/systems/energyBalance';
import type Decimal from 'break_eternity.js';

interface EnergyUsage {
  buildingName: string;
  buildingId: string;
  count: number;
  perBuilding: Decimal; // Среднее производство/потребление на здание
  total: Decimal;
  percentage: number;
}

/** Строка списка производителя/потребителя — вынесена, чтобы мемоизироваться отдельно. */
const UsageRow = memo(function UsageRow({
  usage,
  tone,
}: {
  usage: EnergyUsage;
  tone: 'accent' | 'danger';
}) {
  const sign = tone === 'accent' ? '+' : '-';
  const valueClass = tone === 'accent' ? 'text-green-400' : 'text-red-400';

  return (
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between text-xs">
          <span className="truncate text-cyber-gray-300">{usage.buildingName}</span>
          <span className={`ml-2 font-mono ${valueClass}`}>
            {sign}{formatNumber(usage.total)}/с
          </span>
        </div>
        <div className="mt-1 flex items-center gap-2">
          <Meter value={usage.percentage} max={100} tone={tone} className="flex-1" />
          <span className="w-12 text-right text-[10px] text-cyber-gray-500">
            {usage.percentage.toFixed(1)}%
          </span>
        </div>
        <div className="mt-0.5 text-[10px] text-cyber-gray-600">
          {usage.count > 0 ? `${usage.count}× ~${formatNumber(usage.perBuilding)}/с (в среднем)` : 'не здания на поле'}
        </div>
      </div>
    </div>
  );
});

/** Доли в процентах и средний вклад здания; крупные первыми. */
function toUsages(rows: Array<{ id: string; name: string; tiles: number; total: number }>, total: number): EnergyUsage[] {
  return rows
    .filter((r) => r.total > 1e-6)
    .sort((a, b) => b.total - a.total)
    .map((r) => ({
      buildingId: r.id,
      buildingName: r.name,
      count: r.tiles,
      perBuilding: D(r.tiles > 0 ? r.total / r.tiles : r.total),
      total: D(r.total),
      percentage: total > 0 ? (r.total / total) * 100 : 0,
    }));
}

/*
 * Числа — из энергобаланса тика, того же, что в шапке (аудит 12.2026, п. 56). Своя формула
 * паспорт × уровень не знала режимов, ускорений и энергосети и выбрасывала каждое здание, у
 * которого игрок хоть раз менял настройки.
 */
export const EnergyBreakdown = memo(function EnergyBreakdown() {
  const buildings = useGameStore((s) => s.buildings);
  const tiles = useGameStore((s) => s.grid.tiles);
  const flows = useGameStore((s) => s.energyFlow.tiles);
  const energyProduction = useGameStore((s) => s.energyProduction);
  const energyConsumption = useGameStore((s) => s.energyConsumption);
  const energyDemonRent = useGameStore((s) => s.energyDemonRent);
  const energyOther = useGameStore((s) => s.energyOther);

  const { consumers, producers } = useMemo(() => {
    const rows = energyByBuilding(tiles, flows, buildings);
    const production = energyProduction.toNumber();
    const consumption = energyConsumption.toNumber();
    const byStations = rows.reduce((sum, r) => sum + r.output, 0);
    const byBuildings = rows.reduce((sum, r) => sum + r.demand, 0);
    const rent = energyDemonRent.toNumber();
    const other = energyOther.toNumber();
    return {
      producers: toUsages(
        [
          ...rows.map((r) => ({ id: r.id, name: r.name, tiles: r.tiles, total: r.output })),
          { id: '@mega', name: 'Мегаструктуры', tiles: 0, total: production - byStations },
          { id: '@export', name: 'Выручка экспорта', tiles: 0, total: -other },
        ],
        production + Math.max(0, -other),
      ),
      consumers: toUsages(
        [
          ...rows.map((r) => ({ id: r.id, name: r.name, tiles: r.tiles, total: r.demand })),
          { id: '@combat', name: 'Оборона в бою', tiles: 0, total: consumption - byBuildings },
          { id: '@rent', name: 'Аренда подпрограмм', tiles: 0, total: rent },
          { id: '@other', name: 'Закупки и работа подпрограмм', tiles: 0, total: other },
        ],
        consumption + rent + Math.max(0, other),
      ),
    };
  }, [buildings, tiles, flows, energyProduction, energyConsumption, energyDemonRent, energyOther]);

  const balance = energyNet({ energyProduction, energyConsumption, energyDemonRent, energyOther });
  const totalProduction = energyProduction.add(energyOther.lt(0) ? energyOther.neg() : 0);
  const totalConsumption = totalProduction.sub(balance);
  const isDeficit = balance.lt(0);

  return (
    <div className="space-y-4">
      {/* Сводка */}
      <Panel title="Энергобаланс" icon={<Zap className="h-5 w-5 text-yellow-400" />}>
        <div className="grid grid-cols-3 gap-1.5">
          <div className="min-w-0 rounded border border-green-500/30 bg-green-900/30 p-1.5">
            <Stat
              align="center"
              tone="accent"
              label="Произв./с"
              value={`+${formatNumber(totalProduction)}`}
            />
          </div>
          <div className="min-w-0 rounded border border-red-500/30 bg-red-900/30 p-1.5">
            <Stat
              align="center"
              tone="danger"
              label="Потребл./с"
              value={`-${formatNumber(totalConsumption)}`}
            />
          </div>
          <div
            className={`min-w-0 rounded p-1.5 ${
              isDeficit
                ? 'border border-red-500/50 bg-red-900/40'
                : 'border border-cyan-500/30 bg-cyan-900/30'
            }`}
          >
            <Stat
              align="center"
              tone={isDeficit ? 'danger' : 'info'}
              label="Баланс/с"
              value={`${balance.gte(0) ? '+' : ''}${formatNumber(balance)}`}
            />
          </div>
        </div>

        {isDeficit && (
          <div className="mt-2">
            <Alert tone="danger" title="⚠️ Дефицит энергии! Постройте больше электростанций." />
          </div>
        )}
      </Panel>

      {/* Производители */}
      <Panel
        title="Производители энергии"
        icon={<TrendingUp className="h-4 w-4 text-green-400" />}
        actions={<span className="text-xs text-cyber-gray-500">({producers.length})</span>}
      >
        {producers.length === 0 ? (
          <EmptyState title="Нет электростанций" />
        ) : (
          <div className="space-y-2">
            {producers.map(p => (
              <UsageRow key={p.buildingId} usage={p} tone="accent" />
            ))}
          </div>
        )}
      </Panel>

      {/* Потребители */}
      <Panel
        title="Потребители энергии"
        icon={<TrendingDown className="h-4 w-4 text-red-400" />}
        actions={<span className="text-xs text-cyber-gray-500">({consumers.length})</span>}
      >
        {consumers.length === 0 ? (
          <EmptyState title="Нет зданий, потребляющих энергию" />
        ) : (
          <div className="max-h-[300px] space-y-2 overflow-y-auto">
            {consumers.map(c => (
              <UsageRow key={c.buildingId} usage={c} tone="danger" />
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
});
