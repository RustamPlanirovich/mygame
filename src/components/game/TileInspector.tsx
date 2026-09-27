import { useMemo } from 'react';
import { useGameStore, getBasePos } from '../../features/gameStore';
import { getBuildingIcon } from '../../core/constants/buildingIcons';
import {
  depositLeft,
  depositRatio,
  depositTotal,
  isDepositExhausted,
  isTileRuined,
  requiredDepositForBuilding,
} from '../../core/systems/deposits';
import { useActiveGrid } from './inspector/useActiveGrid';
import { BaseTileView } from './inspector/BaseTileView';
import { EmptyTileView } from './inspector/EmptyTileView';
import { BuildingInspector } from './inspector/BuildingInspector';
import type { BuildingTileContext, DepositInfo } from './inspector/model';

/**
 * Инспектор выбранной клетки.
 *
 * Здесь только развилка по тому, ЧТО выбрано: ничего, центральная база, клетка со зданием
 * или пустая клетка. Каждая ветка — свой компонент в `inspector/`: раньше всё это жило
 * одной прокруткой на ~1500 строк (Scens/17, §3.8). Вкладки есть только у клетки со
 * зданием — у базы и пустой клетки им нечего показывать.
 */
export function TileInspector() {
  const { grid, platformId, platformTileState } = useActiveGrid();
  const buildings = useGameStore((s) => s.buildings);
  const selectBuild = useGameStore((s) => s.selectBuild);

  const selectedKey = grid.selected ? `${grid.selected.x},${grid.selected.y}` : null;
  const buildingId = selectedKey ? grid.tiles[selectedKey] : null;

  const deposit = selectedKey ? grid.deposits?.[selectedKey] : undefined;

  /*
   * Остаток жилы под клеткой (bigplan.md, пункт 38).
   *
   * Показывается и под зданием, и на пустой клетке: до постройки шахты игрок должен видеть,
   * надолго ли её хватит, а после — сколько осталось. Клетка без записи о запасе (старый
   * сейв) показывается как полная, а не как выработанная — см. depositRatio.
   */
  const depositInfo = useMemo<DepositInfo | null>(() => {
    if (!selectedKey || !deposit) return null;
    const total = depositTotal(grid.depositReserves, selectedKey);
    /*
     * Записи о запасе может не быть вовсе — так устроены космические платформы: добыча там
     * автономная и жилы не истощаются. Показывать «Запас: 0» в этом случае значило бы врать,
     * поэтому блока просто нет.
     */
    if (total <= 0) return null;
    return {
      left: depositLeft(grid.depositReserves, selectedKey),
      total,
      ratio: depositRatio(grid.depositReserves, selectedKey),
      exhausted: isDepositExhausted(grid.depositReserves, selectedKey),
    };
  }, [selectedKey, deposit, grid.depositReserves]);

  const basePos = useMemo(() => getBasePos({ width: grid.width, height: grid.height }), [grid.width, grid.height]);
  const isBaseSelected = Boolean(grid.selected && grid.selected.x === basePos.x && grid.selected.y === basePos.y);

  const building = useMemo(() => {
    if (!buildingId) return null;
    return buildings.find((b) => b.id === buildingId) ?? null;
  }, [buildingId, buildings]);

  const selectedBuild = useMemo(() => {
    if (!grid.selectedBuildId) return null;
    return buildings.find((b) => b.id === grid.selectedBuildId) ?? null;
  }, [buildings, grid.selectedBuildId]);

  const SelectedBuildIcon = selectedBuild ? getBuildingIcon(selectedBuild.id) : null;

  /*
   * Контекст клетки со зданием — считается здесь, один раз, и раздаётся вкладкам. Уровень,
   * остановка, стройка и разрушение раньше выводились по месту в каждом блоке прокрутки.
   */
  const ctx = useMemo<BuildingTileContext | null>(() => {
    if (!grid.selected || !selectedKey || !buildingId || !building) return null;
    return {
      grid,
      coord: grid.selected,
      tileKey: selectedKey,
      buildingId,
      building,
      level: grid.tileLevels[selectedKey] || 1,
      evolutionLevel: grid.tileEvolutionLevels[selectedKey] || 0,
      isDisabled: grid.tileDisabled[selectedKey] || false,
      /*
       * Незавершённая стройка/улучшение на этой клетке (bigplan.md, пункты 18–19).
       * Пока работа идёт, здание не производит, а кнопки улучшения бессмысленны.
       */
      activeJob: grid.tileJobs?.[selectedKey],
      /** Здание стоит на выработанной жиле: работать оно не может, остаётся только снести. */
      isRuined: isTileRuined(requiredDepositForBuilding(buildingId), grid.depositReserves, selectedKey),
      deposit,
      depositInfo,
      platformId,
      platformTileState,
      basePos,
    };
  }, [grid, selectedKey, buildingId, building, deposit, depositInfo, platformId, platformTileState, basePos]);

  /*
   * Заголовок «ИНСПЕКТОР — Клетка (x, y)» рисует шапка правой панели (SidePanel),
   * поэтому здесь его больше нет: раньше он дублировался и съедал первый экран.
   */
  return (
    <div className="p-3">
      <div className="cyber-panel">
        {/* Строка про режим строительства нужна только когда он включён — «выкл» первой
            строкой инспектора ничего не сообщало, но занимало место. */}
        {selectedBuild ? (
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="text-xs text-cyber-text-dim">
              Режим строительства:{' '}
              <span className="text-cyber-text inline-flex items-center gap-2">
                {SelectedBuildIcon ? <SelectedBuildIcon size={14} className="text-cyber-text" /> : null}
                <span>{selectedBuild.name}</span>
              </span>
            </div>
            <button className="cyber-button text-xs py-2 px-3" onClick={() => selectBuild(null)}>
              ОТМЕНА
            </button>
          </div>
        ) : null}

        {!grid.selected ? (
          <div className="text-sm text-cyber-text-dim">Выберите клетку на карте.</div>
        ) : isBaseSelected ? (
          <BaseTileView grid={grid} basePos={basePos} />
        ) : ctx ? (
          /*
            key по клетке (и платформе) — это и есть правило «клик по новой клетке открывает
            „Обзор“»: другая клетка монтирует инспектор заново с вкладкой по умолчанию. Та же
            клетка на базе и на платформе — разные клетки, отсюда префикс.
          */
          <BuildingInspector key={`${platformId ?? 'base'}:${ctx.tileKey}`} ctx={ctx} />
        ) : (
          <EmptyTileView
            coord={grid.selected}
            deposit={deposit}
            depositInfo={depositInfo}
            selectedBuild={selectedBuild}
          />
        )}
      </div>
    </div>
  );
}
