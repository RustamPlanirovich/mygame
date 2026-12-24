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
import { PlaceLink } from '../PlaceLink';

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
        <SectionTitle>Энергосеть</SectionTitle>
        {!placement ? (
          // На платформе зон покрытия нет: энергосеть общая.
          <p className="text-[12px] text-content-muted">
            У платформы сеть общая: клетку питает любая её электростанция, где бы та ни стояла.
          </p>
        ) : placement.power.isPowerSource ? (
          <p className="text-[12px] leading-snug text-content-secondary">
            Само раздаёт энергию на {placement.power.radius} {plural(placement.power.radius, 'клетку', 'клетки', 'клеток')} вокруг, пока
            работает: выключенный или строящийся источник никого не питает.
          </p>
        ) : placement.power.isPowered ? (
          <p className="text-[12px] text-accent">Клетка в энергосети</p>
        ) : (
          <div className="space-y-0.5 text-[12px] leading-snug">
            <p className="font-semibold text-danger">
              Вне энергосети:{' '}
              <PlaceLink target={{ to: 'building', buildingId: 'generator_mk1' }}>поставить генератор</PlaceLink>
            </p>
            <p className="text-content-secondary">
              {placement.power.nearest
                ? `Ближайший работающий источник — «${placement.power.nearest.name}»: до него ${placement.power.nearest.distance} кл., а достаёт он на ${placement.power.nearest.radius}.`
                : 'На карте нет ни одного работающего источника энергии.'}
            </p>
          </div>
        )}
      </div>

      {/* ── Логистика: штраф за дальность от базы ── */}
      {placement && producesGoods && (
        <div>
          <SectionTitle>Логистика</SectionTitle>
          <div className="space-y-1 text-[12px] text-content-secondary">
            <div className="flex items-center justify-between">
              <span className="text-content-muted">До базы</span>
              <span className="font-mono text-content-primary">{placement.logistics.distanceToBase} кл.</span>
            </div>
            {/* Тот же выбор склада, что у тика и слоя «Потоки» (bigplan 48). */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-content-muted">Сдаёт выпуск в</span>
              <span className="font-mono text-content-primary text-right">{placement.storage.label}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-content-muted">Выпуск после доставки</span>
              <span className={`font-mono ${placement.logistics.efficiency < 1 ? 'text-warning' : 'text-accent'}`}>
                {formatPercent(placement.logistics.efficiency, 0)}
              </span>
            </div>
            <div className="text-[12px] text-content-muted">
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
        <SectionTitle>Синергия и штрафы</SectionTitle>
        {platformId ? (
          <div className="text-[12px] text-content-muted">
            Тик платформы соседство не учитывает: бонусов и штрафов за соседей там нет.
          </div>
        ) : proximity.rules.length === 0 ? (
          <div className="text-[12px] text-content-muted">
            У этого здания нет правил соседства: соседи не дают ему ни бонусов, ни штрафов.
          </div>
        ) : (
          <div className="space-y-1">
            {proximity.bonuses.length === 0 ? (
              <div className="text-[12px] text-content-muted">Сейчас ни одно правило не срабатывает.</div>
            ) : (
              proximity.bonuses.map((b, i) => (
                <div key={i} className="flex items-center justify-between gap-2 text-[12px]">
                  <span className={b.multiplier >= 1 ? 'text-accent' : 'text-danger'}>
                    <IconText>{b.description}</IconText>
                  </span>
                  <span className="font-mono shrink-0">{formatMultiplier(b.multiplier)}</span>
                </div>
              ))
            )}
            <div className="text-[12px] text-content-muted pt-1 border-t border-edge-subtle">
              Правила здания: {proximity.rules.map((r) => ruleText(r)).join('; ')}
            </div>
          </div>
        )}
      </div>

      {/* ── Производственный район ── */}
      <div>
        <SectionTitle>Район</SectionTitle>
        {platformId ? (
          <div className="text-[12px] text-content-muted">На платформе районов нет.</div>
        ) : proximity.district ? (
          <div className="text-[12px] text-accent">
            <IconText>{proximity.district.description}</IconText>
            <div className="text-[12px] text-content-muted mt-0.5">
              В районе {proximity.district.buildings.length} {plural(proximity.district.buildings.length, 'здание', 'здания', 'зданий')}, множитель {formatMultiplier(proximity.district.bonus)}.
            </div>
          </div>
        ) : (
          <div className="text-[12px] text-content-muted">
            Клетка не входит ни в один район. Район складывается из нескольких зданий одной
            категории (от 3 до 5 — зависит от типа), стоящих не дальше 4 клеток друг от друга.
          </div>
        )}
      </div>

      {/* Что тик реально применяет: у множителя соседства одна цифра на весь тип здания. */}
      {!platformId && (
        <div className="text-[12px] text-content-muted">
          Тик применяет к выпуску этого здания множитель соседства {formatMultiplier(appliedProximity)} —
          среднее по всем клеткам, где оно стоит (бонус района входит сюда же).
        </div>
      )}

      {/* ── Кто рядом ── */}
      <div className="pt-2 border-t border-edge-subtle">
        <SectionTitle>Соседние клетки</SectionTitle>
        <div className="space-y-0.5 text-[12px]">
          {neighbors.touchesBase && (
            <div className="text-info"><GameIcon icon="🏠" /> Центральная база</div>
          )}
          {neighbors.list.map(([name, count]) => (
            <div key={name} className="flex items-center justify-between">
              <span className="text-content-primary">{name}</span>
              {count > 1 && <span className="font-mono text-content-muted">×{count}</span>}
            </div>
          ))}
          {neighbors.list.length === 0 && !neighbors.touchesBase && (
            <div className="text-content-muted">Рядом нет зданий.</div>
          )}
          {neighbors.empty > 0 && (
            <div className="text-[12px] text-content-muted">Свободных клеток рядом: {neighbors.empty}</div>
          )}
        </div>
      </div>
    </div>
  );
}
