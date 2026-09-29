/**
 * ПЛАШКА ВИТРИНЫ АДМИНИСТРАТОРА (bigplan 47).
 *
 * Управление витриной и ответ на вопрос «что это за клетка». Для работы над иконкой нужен не
 * только вид, но и КЛЮЧ тайла: по нему иконку находят в редакторе тайлов админки. Поэтому по
 * клику плашка показывает название, состояние и ключ вида `building:miner_mk1`.
 *
 * Отдельным компонентом, как и PlatformBanner: переключатели здесь не должны перерисовывать
 * сцену, а выбор клетки — пересобирать витрину.
 */

import { useMemo } from 'react';
import { useGameStore } from '../../features/gameStore';
import { useShowcaseStore } from '../../features/showcaseStore';
import { getBuildingEmoji, getDepositEmoji } from '../../core/constants/buildingEmoji';
import { depositLabel } from '../../core/i18n/label';
import { tileVisualKey } from '../../core/tiles/tileVisual';
import type { GridType } from '../../core/gameTypes.maps';
import {
  SHOWCASE_DEFENSE_LABELS,
  SHOWCASE_STATUS_LABELS,
  type ShowcaseDefenseMode,
  type ShowcaseStatus,
} from '../../core/showcase/showcaseGrid';
import { GameIcon } from '../ui/icons';
import { Tabs, type TabItem } from '../ui';

type GeometryChoice = 'map' | GridType;

const GEOMETRY_TABS: readonly TabItem<GeometryChoice>[] = [
  { id: 'map', label: 'Как у карты' },
  { id: 'square', label: 'Квадраты' },
  { id: 'hex', label: 'Гексы' },
];

const STATUS_OPTIONS = Object.entries(SHOWCASE_STATUS_LABELS) as [ShowcaseStatus, string][];
const DEFENSE_OPTIONS = Object.entries(SHOWCASE_DEFENSE_LABELS) as [ShowcaseDefenseMode, string][];

export function ShowcaseBanner() {
  const grid = useShowcaseStore((s) => s.grid);
  const selected = useShowcaseStore((s) => s.selected);
  const catalogStatus = useShowcaseStore((s) => s.catalogStatus);
  const defense = useShowcaseStore((s) => s.defense);
  const geometry = useShowcaseStore((s) => s.geometry);
  const { close, setCatalogStatus, setDefense, setGeometry } = useShowcaseStore.getState();

  const info = useMemo(() => {
    if (!grid || !selected) return null;
    const cell = grid.cells[`${selected.x},${selected.y}`];
    if (!cell) return null;
    if (cell.kind === 'base') {
      return { glyph: '🏠', name: 'База игрока', key: tileVisualKey('special', 'base'), cell };
    }
    if (cell.kind === 'deposit') {
      return {
        glyph: getDepositEmoji(cell.id),
        name: `Месторождение: ${depositLabel(cell.id)}`,
        key: tileVisualKey('deposit', cell.id),
        cell,
      };
    }
    // Названия зданий за сессию не меняются: снимок каталога вместо подписки на каждый тик.
    const building = useGameStore.getState().buildings.find((b) => b.id === cell.id);
    return {
      glyph: getBuildingEmoji(cell.id),
      name: building?.name ?? cell.id,
      key: tileVisualKey('building', cell.id),
      cell,
    };
  }, [grid, selected]);

  if (!grid) return null;

  return (
    <div className="absolute top-4 left-1/2 z-10 w-[min(40rem,calc(100vw-1.5rem))] -translate-x-1/2">
      <div className="glass rounded-md border border-warning/60 shadow-elev-3">
        <div className="flex items-center gap-3 px-4 py-2">
          <span className="text-2xl"><GameIcon icon="palette" /></span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold text-white">Витрина карты</div>
            <div className="text-xs text-cyber-text-dim">
              Только вид: база, сейв и игра не затронуты
            </div>
          </div>
          <button type="button" onClick={close} className="btn btn-xs shrink-0">
            <GameIcon icon="←" /> К базе
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2 border-t border-cyber-gray/30 px-4 py-2 text-xs sm:grid-cols-2">
          <label className="flex items-center justify-between gap-2">
            <span className="text-cyber-text-dim">Все здания:</span>
            <select
              value={catalogStatus}
              onChange={(e) => setCatalogStatus(e.target.value as ShowcaseStatus)}
              className="min-w-0 flex-1 rounded border border-cyber-gray bg-cyber-dark px-2 py-1"
            >
              {STATUS_OPTIONS.map(([id, label]) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center justify-between gap-2">
            <span className="text-cyber-text-dim">Бой:</span>
            <select
              value={defense}
              onChange={(e) => setDefense(e.target.value as ShowcaseDefenseMode)}
              className="min-w-0 flex-1 rounded border border-cyber-gray bg-cyber-dark px-2 py-1"
            >
              {DEFENSE_OPTIONS.map(([id, label]) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </select>
          </label>
          <div className="sm:col-span-2">
            <Tabs
              items={GEOMETRY_TABS}
              value={geometry ?? 'map'}
              onChange={(id) => setGeometry(id === 'map' ? null : id)}
              size="sm"
            />
          </div>
        </div>

        <div className="border-t border-cyber-gray/30 px-4 py-2 text-xs">
          {info ? (
            <div className="flex items-start gap-3">
              <span className="text-2xl"><GameIcon icon={info.glyph} /></span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-white">{info.name}</div>
                <div className="text-cyber-text-dim">{info.cell.status}</div>
                {info.cell.unsupported && (
                  <div className="text-warning">{info.cell.unsupported}</div>
                )}
              </div>
              <code className="shrink-0 select-all rounded bg-cyber-dark px-1.5 py-0.5 font-mono text-[11px] text-cyber-text">
                {info.key}
              </code>
            </div>
          ) : (
            <div className="text-cyber-text-dim">
              Нажмите на клетку — здесь появится, что на ней, и её ключ в редакторе тайлов.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
