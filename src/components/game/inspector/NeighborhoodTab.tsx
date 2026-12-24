/**
 * Вкладка «Соседство» инспектора (Scens/17, §3.8): как на здание действует его место на
 * карте — энергосеть, логистика (штраф за дальность от базы), синергия и штрафы соседей,
 * производственный район — и кто стоит рядом.
 *
 * Каждая цифра здесь — из тех же функций, что использует тик: покрытие и логистика из
 * useTilePlacement (scanGrid + calculateLogisticsEfficiency), соседство и районы — из
 * core/math/proximity и core/math/districts, как в updateAllProximityMultipliers. Своих
 * формул у вкладки нет: вторая копия правила молча разошлась бы с первой.
 */

import { useMemo } from 'react';
import { Zap } from 'lucide-react';
import { useGameStore } from '../../../features/gameStore';
import { formatMultiplier, formatPercent } from '../../../core/math/format';
import { calculateProximityBonus, getAdjacentBuildings, ruleText } from '../../../core/math/proximity';
import { detectDistricts, getDistrictBonusForBuilding } from '../../../core/math/districts';
import { hexNeighbors } from '../../../core/math/hexGeometry';
import { plural } from '../../../core/i18n/plural';
import { getBuildingsWithCoordinates } from '../../../utils/proximityHelpers';
import { GameIcon, IconText } from '../../ui/icons';
import type { BuildingTileContext, TilePlacement } from './model';
import { SectionTitle } from './shared';

interface NeighborhoodTabProps {
  ctx: BuildingTileContext;
  placement: TilePlacement | null;
}

export function NeighborhoodTab({ ctx, placement }: NeighborhoodTabProps) {
  const { grid, coord, building, platformId, basePos } = ctx;
  const buildings = useGameStore((s) => s.buildings);

  const buildingsWithCoords = useMemo(
    () => getBuildingsWithCoordinates(buildings, grid.tiles),
    [buildings, grid.tiles],
  );

  /*
   * Синергия и район — ровно как в updateAllProximityMultipliers: соседи в радиусе самого
   * дальнего правила, бонусы по правилам здания, район по кластеризации всей карты.
   */
  const proximity = useMemo(() => {
    const rules = building.proximityRules ?? [];
    const self = { ...building, coord };
    let bonuses: ReturnType<typeof calculateProximityBonus> = [];
    if (rules.length > 0) {
      const maxRadius = Math.max(...rules.map((r) => r.radius));
      const neighbors = getAdjacentBuildings(coord.x, coord.y, maxRadius, buildingsWithCoords);
      bonuses = calculateProximityBonus(self, neighbors, rules);
    }
    const districts = detectDistricts(buildingsWithCoords);
    const districtHit = getDistrictBonusForBuilding(self, districts);
    const district = districtHit.districtType
      ? districts.find((d) => d.type === districtHit.districtType && d.bonus === districtHit.bonus) ?? null
      : null;
    return { rules, bonuses, district };
  }, [building, coord, buildingsWithCoords]);

  // Непосредственные соседи клетки: кто стоит вплотную, сколько свободного места рядом.
  const neighbors = useMemo(() => {
    const byName = new Map<string, number>();
    let empty = 0;
    let touchesBase = false;
    for (const n of hexNeighbors(coord.x, coord.y)) {
      if (n.x < 0 || n.y < 0 || n.x >= grid.width || n.y >= grid.height) continue;
      if (!platformId && n.x === basePos.x && n.y === basePos.y) {
        touchesBase = true;
        continue;
      }
      const id = grid.tiles[`${n.x},${n.y}`];
      if (!id) {
        empty++;
        continue;
      }
      const name = buildings.find((b) => b.id === id)?.name ?? 'Неизвестное здание';
      byName.set(name, (byName.get(name) ?? 0) + 1);
    }
    return { list: [...byName.entries()], empty, touchesBase };
  }, [coord, grid.tiles, grid.width, grid.height, buildings, platformId, basePos]);

  const producesGoods = Object.keys(building.production ?? {}).some((r) => r !== 'energy');
  const appliedProximity = building.proximityMultiplier ?? 1;

  return (
    <div className="space-y-3">
      {/* ── Энергосеть ── */}
      <div>
        <SectionTitle><GameIcon icon="⚡" /> Энергосеть</SectionTitle>
        {!placement ? (
          // На платформе зон покрытия нет: энергосеть общая.
          <div className="text-xs p-2 rounded border bg-cyber-dark/40 border-cyber-gray/30 text-cyber-text-dim">
            <GameIcon icon="🛰️" /> Энергосеть платформы общая: зон покрытия нет, клетку питает любая
            электростанция платформы.
          </div>
        ) : (
          <div className={`text-xs p-2 rounded border ${
            placement.power.isPowerSource
              ? 'bg-cyan-900/20 border-cyan-500/30 text-cyan-300'
              : placement.power.isPowered
              ? 'bg-green-900/20 border-green-500/30 text-green-300'
              : 'bg-red-900/30 border-red-500/50 text-red-300'
          }`}>
            <div className="flex items-center gap-2 font-bold">
              <Zap size={14} className={placement.power.isPowerSource ? 'text-cyan-400' : placement.power.isPowered ? 'text-green-400' : 'text-red-400'} />
              {placement.power.isPowerSource ? (
                <span><GameIcon icon="⚡" /> Источник энергии (радиус: {placement.power.radius} {plural(placement.power.radius, 'клетка', 'клетки', 'клеток')})</span>
              ) : placement.power.isPowered ? (
                <span><GameIcon icon="✅" /> В зоне энергопокрытия</span>
              ) : (
                <span><GameIcon icon="⚠️" /> ВНЕ ЗОНЫ ЭНЕРГОПОКРЫТИЯ</span>
              )}
            </div>
            {!placement.power.isPowerSource && !placement.power.isPowered && (
              <div className="text-[10px] text-red-200/80 mt-1 space-y-0.5">
                <div><GameIcon icon="💡" /> Постройте электростанцию или подстанцию поблизости!</div>
                <div>
                  {placement.power.nearest
                    ? `Ближайший работающий источник — ${placement.power.nearest.name}: ${placement.power.nearest.distance} кл. отсюда при радиусе ${placement.power.nearest.radius}.`
                    : 'На карте нет ни одного работающего источника энергии.'}
                </div>
              </div>
            )}
            {placement.power.isPowerSource && (
              <div className="text-[10px] opacity-80 mt-1">
                Питает клетки в радиусе, пока само работает: отключённый или строящийся источник
                никого не питает.
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Логистика: штраф за дальность от базы ── */}
      {placement && producesGoods && (
        <div>
          <SectionTitle><GameIcon icon="🚚" /> Логистика</SectionTitle>
          <div className="text-xs p-2 rounded border bg-cyber-dark/40 border-cyber-gray/30 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-cyber-text-dim">До базы</span>
              <span className="font-mono text-cyber-text">{placement.logistics.distanceToBase} кл.</span>
            </div>
            {/* Тот же выбор склада, что у тика и слоя «Потоки» (bigplan 48). */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-cyber-text-dim">Сдаёт выпуск в</span>
              <span className="font-mono text-cyber-text text-right">{placement.storage.label}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-cyber-text-dim">Выпуск после доставки</span>
              <span className={`font-mono ${placement.logistics.efficiency < 1 ? 'text-orange-400' : 'text-cyber-green'}`}>
                {formatPercent(placement.logistics.efficiency, 0)}
              </span>
            </div>
            <div className="text-[10px] text-cyber-gray-light">
              {placement.logistics.exempt
                ? 'Добывающее здание: штрафа за дальность нет — его место выбирает жила.'
                : placement.logistics.inHubZone
                ? 'Клетка в зоне склада или логистического центра: штрафа за дальность нет.'
                : placement.logistics.efficiency < 1
                ? 'Слишком далеко от базы: часть выпуска теряется в пути. Склад или логистический центр рядом снимает штраф.'
                : 'Близко к базе: штрафа за дальность нет.'}
            </div>
          </div>
        </div>
      )}

      {/* ── Синергия и штрафы соседей ── */}
      <div>
        <SectionTitle><GameIcon icon="🔗" /> Синергия и штрафы</SectionTitle>
        {platformId ? (
          <div className="text-xs text-cyber-gray-light">
            Тик платформы соседство не учитывает: бонусов и штрафов за соседей там нет.
          </div>
        ) : proximity.rules.length === 0 ? (
          <div className="text-xs text-cyber-gray-light">
            У этого здания нет правил соседства: соседи не дают ему ни бонусов, ни штрафов.
          </div>
        ) : (
          <div className="space-y-1">
            {proximity.bonuses.length === 0 ? (
              <div className="text-xs text-cyber-gray-light">Сейчас ни одно правило не срабатывает.</div>
            ) : (
              proximity.bonuses.map((b, i) => (
                <div key={i} className="flex items-center justify-between gap-2 text-xs">
                  <span className={b.multiplier >= 1 ? 'text-green-300' : 'text-red-300'}>
                    <IconText>{b.description}</IconText>
                  </span>
                  <span className="font-mono shrink-0">{formatMultiplier(b.multiplier)}</span>
                </div>
              ))
            )}
            <div className="text-[10px] text-cyber-gray-light pt-1 border-t border-cyber-gray/30">
              Правила здания: {proximity.rules.map((r) => ruleText(r)).join('; ')}
            </div>
          </div>
        )}
      </div>

      {/* ── Производственный район ── */}
      <div>
        <SectionTitle><GameIcon icon="location_city" /> Район</SectionTitle>
        {platformId ? (
          <div className="text-xs text-cyber-gray-light">На платформе районов нет.</div>
        ) : proximity.district ? (
          <div className="text-xs p-2 rounded border bg-green-900/20 border-green-500/30 text-green-300">
            <IconText>{proximity.district.description}</IconText>
            <div className="text-[10px] text-cyber-gray-light mt-0.5">
              В районе {proximity.district.buildings.length} {plural(proximity.district.buildings.length, 'здание', 'здания', 'зданий')}, множитель {formatMultiplier(proximity.district.bonus)}.
            </div>
          </div>
        ) : (
          <div className="text-xs text-cyber-gray-light">
            Клетка не входит ни в один район. Район складывается из нескольких зданий одной
            категории (от 3 до 5 — зависит от типа), стоящих не дальше 4 клеток друг от друга.
          </div>
        )}
      </div>

      {/* Что тик реально применяет: у множителя соседства одна цифра на весь тип здания. */}
      {!platformId && (
        <div className="text-[10px] text-cyber-gray-light">
          Тик применяет к выпуску этого здания множитель соседства {formatMultiplier(appliedProximity)} —
          среднее по всем клеткам, где оно стоит (бонус района входит сюда же).
        </div>
      )}

      {/* ── Кто рядом ── */}
      <div className="pt-2 border-t border-cyber-gray/50">
        <SectionTitle><GameIcon icon="hexagon" /> Соседние клетки</SectionTitle>
        <div className="space-y-0.5 text-xs">
          {neighbors.touchesBase && (
            <div className="text-cyber-blue"><GameIcon icon="🏠" /> Центральная база</div>
          )}
          {neighbors.list.map(([name, count]) => (
            <div key={name} className="flex items-center justify-between">
              <span className="text-cyber-text">{name}</span>
              {count > 1 && <span className="font-mono text-cyber-text-dim">×{count}</span>}
            </div>
          ))}
          {neighbors.list.length === 0 && !neighbors.touchesBase && (
            <div className="text-cyber-gray-light">Рядом нет зданий.</div>
          )}
          {neighbors.empty > 0 && (
            <div className="text-[10px] text-cyber-gray-light">Свободных клеток рядом: {neighbors.empty}</div>
          )}
        </div>
      </div>
    </div>
  );
}
