/**
 * Модель инспектора клетки: контекст выбранного здания и расчёт того, как на клетку влияет
 * её место на карте (энергосеть, логистика). Отдельно от компонентов, чтобы вкладки «Обзор»
 * и «Соседство» брали одни и те же цифры, а не считали каждая свои.
 *
 * ГЛАВНОЕ ПРАВИЛО. Всё здесь считается ТЕМИ ЖЕ чистыми функциями, что и тик: scanGrid,
 * calculateLogisticsEfficiency, effectiveDisabledTiles. Раньше инспектор проверял покрытие
 * собственным путём (isBuildingPowered по всем зданиям, включая отключённые и строящиеся
 * генераторы), и клетка, которую тик НЕ запитывал, могла показываться «в зоне покрытия».
 */

import { useMemo } from 'react';
import { useGameStore } from '../../../features/gameStore';
import type {
  Building,
  DepositType,
  GridCoord,
  PlatformTileState,
} from '../../../core/gameTypes';
import { effectiveDisabledTiles, jobRemainingMs, type TileJob } from '../../../core/systems/construction';
import { scanGrid } from '../../../core/systems/gridScan';
import { nearestStorage, type StorageNode, type StorageTarget } from '../../../core/systems/storageNetwork';
import { activeGridDistance } from '../../../core/math/hexGeometry';
import {
  calculateDistance,
  calculateLogisticsEfficiency,
  isExtractorBuilding,
  isInLogisticsNetwork,
} from '../../../utils/logisticsHelpers';
import { calculateArtifactBonuses } from '../../../utils/artifactHelpers';
import type { ActiveGrid } from './useActiveGrid';

/** Остаток жилы под клеткой (bigplan.md, пункт 38). */
export interface DepositInfo {
  left: number;
  total: number;
  ratio: number;
  exhausted: boolean;
}

/**
 * Всё, что вкладкам нужно знать о выбранной клетке со зданием. Считается один раз в
 * BuildingInspector: иначе каждая вкладка заново выводила бы уровень, остановку и стройку,
 * и рано или поздно две вкладки разошлись бы в том, работает ли здание.
 */
export interface BuildingTileContext {
  grid: ActiveGrid;
  coord: GridCoord;
  tileKey: string;
  buildingId: string;
  /** Здание из стора: с посчитанным тиком proximityMultiplier. */
  building: Building;
  level: number;
  evolutionLevel: number;
  isDisabled: boolean;
  activeJob: TileJob | undefined;
  /** Стоит на выработанной жиле: работать не может, остаётся только снести. */
  isRuined: boolean;
  deposit: DepositType | undefined;
  depositInfo: DepositInfo | null;
  /** id активной платформы; null — главная база. */
  platformId: string | null;
  platformTileState: PlatformTileState | null;
  basePos: GridCoord;
}

/** «12с» / «1м 05с» — остаток работы человеческим текстом. */
export function formatJobRemaining(job: TileJob, now: number): string {
  const ms = jobRemainingMs(job, now);
  const totalSeconds = Math.ceil(ms / 1000);
  if (totalSeconds <= 0) return 'готово';
  if (totalSeconds < 60) return `${totalSeconds}с`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}м ${String(seconds).padStart(2, '0')}с`;
}

export interface PowerPlacement {
  /** Здание само раздаёт энергию — покрытие ему не нужно. */
  isPowerSource: boolean;
  /** Радиус раздачи, если это источник. */
  radius: number;
  /** Запитана ли клетка ровно так, как считает тик. */
  isPowered: boolean;
  /** Ближайший РАБОТАЮЩИЙ источник, если клетка не запитана: подсказка, куда тянуть сеть. */
  nearest: { name: string; distance: number; radius: number } | null;
}

export interface LogisticsPlacement {
  /** Добытчик: штрафа за дальность у него не бывает (его место выбирает жила). */
  exempt: boolean;
  /** Клетка в зоне логистического узла — штрафа нет. */
  inHubZone: boolean;
  /** Шагов до центральной базы по геометрии карты. */
  distanceToBase: number;
  /** Множитель тика 0.4..1 — то, что реально срезается с выпуска. */
  efficiency: number;
}

/**
 * Склад сети, куда здание сдаёт выпуск и откуда берёт входы (bigplan 48) — тот же выбор, что
 * у тика, когда он пишет перевозки для слоя «Потоки».
 */
export interface StoragePlacement {
  target: StorageTarget;
  isBase: boolean;
  /** «база» или «Складской Модуль (11, 8)» — подпись для вкладок. */
  label: string;
  /** Работающие склады поля: инспектор склада считает по ним, кого он обслуживает. */
  nodes: StorageNode[];
}

export interface TilePlacement {
  power: PowerPlacement;
  logistics: LogisticsPlacement;
  storage: StoragePlacement;
}

/**
 * Как на клетку действует её место: энергосеть и логистика.
 *
 * Возвращает null на платформе: у неё нет ни зон покрытия (энергосеть общая), ни
 * логистического штрафа — тик платформы (platformProduction) этих механик не знает, и
 * показывать их там значило бы объяснять игроку правила, которых нет.
 */
export function useTilePlacement(ctx: BuildingTileContext): TilePlacement | null {
  const buildings = useGameStore((s) => s.buildings);
  const artifactsDiscovered = useGameStore((s) => s.artifacts.discovered);
  const artifactsEquipped = useGameStore((s) => s.artifacts.equipped);

  const { grid, coord, buildingId, building, basePos, platformId } = ctx;

  return useMemo(() => {
    if (platformId) return null;

    const buildingsById = new Map(buildings.map((b) => [b.id, b]));
    // Ровно тот набор «не работающих» клеток, что у тика: вручную + строящиеся. Их радиусы
    // не действуют — выключенный генератор никого не питает.
    const disabled = effectiveDisabledTiles(grid.tileDisabled, grid.tileJobs);
    const scan = scanGrid({
      tiles: grid.tiles,
      buildingsById,
      tileDisabled: disabled,
      width: grid.width,
      height: grid.height,
    });

    const radius = building.powerGridRadius ?? 0;
    const isPowerSource = radius > 0;
    const isPowered = isPowerSource || scan.isPowered(coord.x, coord.y);

    let nearest: PowerPlacement['nearest'] = null;
    if (!isPowered) {
      for (const src of scan.activePowerSources) {
        const distance = activeGridDistance(src.x, src.y, coord.x, coord.y);
        if (nearest && nearest.distance <= distance) continue;
        const srcId = grid.tiles[`${src.x},${src.y}`];
        nearest = { name: buildingsById.get(srcId)?.name ?? 'Источник энергии', distance, radius: src.r };
      }
    }

    const penaltyReduction = calculateArtifactBonuses(artifactsDiscovered, artifactsEquipped)
      .logisticsPenaltyReduction;
    const logistics: LogisticsPlacement = {
      exempt: isExtractorBuilding(buildingId),
      inHubZone: isInLogisticsNetwork(coord, scan.activeLogisticsHubs),
      distanceToBase: calculateDistance(coord, basePos),
      // Тот же вызов, что в цикле производства тика, с теми же аргументами.
      efficiency: calculateLogisticsEfficiency(
        coord,
        basePos,
        scan.activeLogisticsHubs,
        buildingId,
        penaltyReduction,
      ),
    };

    const baseTarget: StorageTarget = { key: `${basePos.x},${basePos.y}`, pos: basePos };
    const target = nearestStorage(coord, baseTarget, scan.activeStorageNodes);
    const isBase = target.key === baseTarget.key;
    const storage: StoragePlacement = {
      target,
      isBase,
      label: isBase
        ? 'база'
        : `${buildingsById.get(grid.tiles[target.key])?.name ?? 'Склад'} (${target.pos.x}, ${target.pos.y})`,
      nodes: scan.activeStorageNodes,
    };

    return { power: { isPowerSource, radius, isPowered, nearest }, logistics, storage };
  }, [
    platformId,
    buildings,
    grid.tileDisabled,
    grid.tileJobs,
    grid.tiles,
    grid.width,
    grid.height,
    building.powerGridRadius,
    coord,
    buildingId,
    basePos,
    artifactsDiscovered,
    artifactsEquipped,
  ]);
}
