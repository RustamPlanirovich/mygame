/**
 * Содержимое складского модуля (bigplan.md, пункт 48).
 *
 * Инспектор склада показывал только прибавку вместимости, и игрок не мог понять, хранит ли
 * склад хоть что-то. Запас у базы один (см. core/systems/storageNetwork), поэтому здесь — ДОЛЯ
 * общего запаса, приходящаяся на этот склад по вместимости, которую он добавил, и здания,
 * которые сдают сюда груз. Доли и маршруты считают те же функции, что тик и слой «Потоки».
 */

import { useMemo } from 'react';
import type Decimal from 'break_eternity.js';
import { useGameStore } from '../../../features/gameStore';
import { BASE_RESOURCE_MAX } from '../../../core/systems/baseStorage';
import type { ResourceType } from '../../../core/gameTypes';
import { D, formatNumber, formatPercent } from '../../../core/math/format';
import { resourceLabel } from '../../../core/i18n/label';
import {
  createStorageRouter,
  expandWarehouseProductionMultipliers,
  storageClients,
  storageShare,
  totalCapacityAdds,
} from '../../../core/systems/storageNetwork';
import { GameIcon, Meter } from '../../ui';
import type { BuildingTileContext, TilePlacement } from './model';

/** Заполненность, с которой строка краснеет: дальше добыча начнёт пропадать. */
const FULL = 0.95;
const NEAR_FULL = 0.8;

export function StorageContents({ ctx, placement }: { ctx: BuildingTileContext; placement: TilePlacement }) {
  const { grid, tileKey, building, level, basePos } = ctx;
  const resources = useGameStore((s) => s.resources);
  const buildings = useGameStore((s) => s.buildings);
  const nodes = placement.storage.nodes;

  const network = useMemo(() => {
    const byId = new Map(buildings.map((b) => [b.id, b]));
    const route = createStorageRouter({ key: `${basePos.x},${basePos.y}`, pos: basePos }, nodes);
    const node = nodes.find((n) => n.key === tileKey) ?? null;
    return {
      node,
      clients: storageClients(tileKey, grid.tiles, byId, route),
      total: totalCapacityAdds(grid.tiles, grid.tileLevels, byId, BASE_RESOURCE_MAX),
    };
  }, [buildings, basePos, nodes, tileKey, grid.tiles, grid.tileLevels]);

  const own = useMemo(() => {
    const adds = expandWarehouseProductionMultipliers(building.id, building.productionMultipliers, BASE_RESOURCE_MAX);
    const out: Partial<Record<ResourceType, Decimal>> = {};
    for (const r in adds) out[r as ResourceType] = D(adds[r as ResourceType]!).mul(level);
    return out;
  }, [building.id, building.productionMultipliers, level]);

  const rows = storageShare({
    own,
    total: network.total,
    baseCaps: BASE_RESOURCE_MAX,
    stock: (r) => resources[r],
  })
    .filter((row) => row.amount.gt(0))
    .map((row) => ({ ...row, fill: row.capacity.gt(0) ? row.amount.div(row.capacity).toNumber() : 0 }))
    // Сверху — то, что вот-вот упрётся в потолок: там добыча и начнёт пропадать.
    .sort((a, b) => b.fill - a.fill);

  const { producers, consumers } = network.clients;

  return (
    <div className="bg-cyber-dark/40 p-2 rounded border border-green-500/30">
      <div className="flex items-center justify-between mb-1">
        <div className="text-xs text-green-400 flex items-center gap-1">
          <GameIcon icon="📦" /> Содержимое склада
        </div>
        <div className="text-[10px] text-cyber-gray-light">
          {rows.length > 0 ? `ресурсов: ${rows.length}` : 'пусто'}
        </div>
      </div>

      <div className="text-[10px] text-cyber-gray-light leading-relaxed mb-1.5">
        Склады и база — одна сеть с общим запасом: стройка и биржа берут из неё напрямую. Здесь —
        доля запаса, которую держит этот склад по добавленной им вместимости.
      </div>

      {rows.length > 0 ? (
        <div className="max-h-48 overflow-y-auto space-y-1 pr-0.5">
          {rows.map((row) => (
            <div key={row.resource}>
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-cyber-text-dim">{resourceLabel(row.resource)}</span>
                <span
                  className={`font-mono ${
                    row.fill >= FULL ? 'text-cyber-red font-bold' : row.fill >= NEAR_FULL ? 'text-orange-400' : 'text-cyber-text'
                  }`}
                >
                  {formatNumber(row.amount)} / {formatNumber(row.capacity)}
                  <span className="text-cyber-gray-light"> · {formatPercent(row.fill, 0)}</span>
                </span>
              </div>
              <Meter
                value={row.fill}
                tone={row.fill >= FULL ? 'danger' : row.fill >= NEAR_FULL ? 'warning' : 'accent'}
                className="mt-0.5"
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="text-[10px] text-cyber-gray-light italic">
          На складах сети пока ничего нет — груз появится, когда здания начнут выпускать продукцию.
        </div>
      )}

      <div className="text-[10px] text-cyber-gray-light mt-1.5 pt-1.5 border-t border-green-500/20">
        {network.node ? (
          producers + consumers > 0 ? (
            <>
              <GameIcon icon="🔄" /> Сдают сюда выпуск: {producers} · берут отсюда входы: {consumers}. Это здания
              в зоне склада (радиус {network.node.radius}), которым он ближе базы и других складов.
            </>
          ) : (
            <>
              <GameIcon icon="🔄" /> Сюда пока никто не возит: в зоне склада (радиус {network.node.radius}) нет
              производств, или база и другие склады к ним ближе.
            </>
          )
        ) : (
          <>
            <GameIcon icon="⏸️" /> Склад остановлен, строится или улучшается: груз не принимает, здания его
            зоны возят в базу или в соседний склад. Вместимость он при этом держит.
          </>
        )}
      </div>
    </div>
  );
}
