import { useGameStore } from '../../features/gameStore';
import { useEffect, useMemo, useState } from 'react';
import { moveCameraTo, useCameraView } from '../../features/cameraView';
import { BUILD_CATEGORY_TABS, buildingCategory, type BuildingCategory } from '../../core/constants/buildCategories';
import { activeGridOf } from '../../core/systems/activeGrid';
import { Maximize2, Minimize2, Home, Map as MapIcon, X } from 'lucide-react';
import { gameEvents, GAME_EVENTS } from '../../utils/gameEvents';
import { HEX_SIZE, hexCenter, hexPolygonPoints, hexWorldSize } from '../../core/math/hexLayout';
import { UI_COLOR, cssColor } from '../../core/tuning/colorParams';

/** Сторона мини-карты, px. На 80 px рамка «где я» закрывала собой то, что обводит (bigplan 73). */
const MINIMAP_SIZE = 132;
const MINIMAP_SIZE_LARGE = 240;

/*
 * Цвета категорий — ссылки на палитру интерфейса (CSS-переменные), а не hex: цвета правит
 * администратор (core/tuning/colorParams.ts). `var(...)` в fill соты и в фоне легенды
 * перекрашивается сам, а соты мемоизированы по клеткам — hex в них застрял бы до следующей
 * стройки. Категории — те же, что во вкладках каталога: по кускам id генератор попадал в «особые».
 */
const CATEGORY_COLOR: Record<BuildingCategory, string> = {
  energy: cssColor(UI_COLOR.amber[300]),
  mining: cssColor(UI_COLOR.ink[400]),
  processing: cssColor(UI_COLOR.azure[300]),
  storage: cssColor(UI_COLOR.mint[500]),
  defense: cssColor(UI_COLOR.rose[400]),
  science: cssColor(UI_COLOR.violet[400]),
  culture: cssColor(UI_COLOR.amber[500]),
  other: cssColor(UI_COLOR.azure[500]),
};

const LEGEND = BUILD_CATEGORY_TABS.filter((tab): tab is { id: BuildingCategory; label: string } => tab.id !== 'all');

/*
 * Контуры всех сот рисуются только на полях до этого числа клеток. Мини-карта появляется,
 * когда поле не влезает в окно, и на творческой карте 200×200 это 40 000 многоугольников в
 * SVG — ради сетки, которую в 160 пикселях всё равно не различить.
 */
const MAX_OUTLINED_CELLS = 2500;

/** Строка `points` для SVG из плоского массива вершин. */
function svgPoints(cx: number, cy: number, radius: number): string {
  const flat = hexPolygonPoints(cx, cy, radius);
  const pairs: string[] = [];
  for (let i = 0; i < flat.length; i += 2) pairs.push(`${flat[i].toFixed(1)},${flat[i + 1].toFixed(1)}`);
  return pairs.join(' ');
}

/*
 * МИНИ-КАРТА — КНОПКА, А НЕ ОКНО (Scens/17, §3.5).
 *
 * Развёрнутая мини-карта висела в углу всю партию и дублировала то, что и так видно: стартовое
 * поле 18×18 на 1440px помещается целиком. Теперь по умолчанию это квадратная кнопка, раскрытое
 * состояние помнится в сейве (uiPrefs.layout.minimapOpen), а сама кнопка появляется, только
 * когда поле заметно больше окна: с запасом в четверть — поле, которое чуть-чуть не влезает,
 * видно одним движением камеры, и мини-карта ему не нужна.
 */
const OVERSIZE = 1.25;

function useViewport() {
  const [size, setSize] = useState(() => ({
    w: typeof window === 'undefined' ? 1440 : window.innerWidth,
    h: typeof window === 'undefined' ? 900 : window.innerHeight,
  }));
  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return size;
}

export const Minimap = () => {
  // ВАЖНО: НЕ подписываемся на весь `state.grid`. tick() возвращает новый объект grid
  // каждый шаг (новые buffers/activeTransports/lastDtSeconds), поэтому подписка на
  // слайс целиком перерисовывала бы мини-карту вместе с ним.
  // Мини-карте нужны только tiles/width/height, а их ссылки spread'ом не меняются.
  // Поле — то, что на экране: на платформе мини-карта показывала базу.
  const tiles = useGameStore((state) => activeGridOf(state).grid.tiles);
  const gridWidth = useGameStore((state) => activeGridOf(state).grid.width);
  const gridHeight = useGameStore((state) => activeGridOf(state).grid.height);
  const [isExpanded, setIsExpanded] = useState(false);
  const open = useGameStore(state => state.uiPrefs.layout.minimapOpen);
  const setUiPrefs = useGameStore(state => state.setUiPrefs);
  const viewport = useViewport();

  const colorOf = useMemo(() => {
    const byId = new Map(useGameStore.getState().buildings.map((b) => [b.id, CATEGORY_COLOR[buildingCategory(b)]]));
    return (id: string) => byId.get(id) ?? CATEGORY_COLOR.other;
  }, []);

  /*
   * Соты мини-карты — в МИРОВЫХ координатах, те же, что у FactoryGrid: масштаб до размера
   * мини-карты делает viewBox. Раньше клетки раскладывались квадратиками x*cellSize, и
   * мини-карта гексового поля показывала чужую форму.
   */
  const cells = useMemo(() => {
    const result = [];
    for (let y = 0; y < gridHeight; y++) {
      for (let x = 0; x < gridWidth; x++) {
        const key = `${x},${y}`;
        const buildingId = tiles[key];
        if (!buildingId) continue;
        const { px, py } = hexCenter(x, y);
        result.push({ key, points: svgPoints(px, py, HEX_SIZE), color: colorOf(buildingId), gridX: x, gridY: y });
      }
    }
    return result;
  }, [tiles, gridWidth, gridHeight, colorOf]);

  // Контуры пустых сот — один path на всё поле, а не многоугольник на клетку.
  const outline = useMemo(() => {
    if (gridWidth * gridHeight > MAX_OUTLINED_CELLS) return null;
    const parts: string[] = [];
    for (let y = 0; y < gridHeight; y++) {
      for (let x = 0; x < gridWidth; x++) {
        const { px, py } = hexCenter(x, y);
        parts.push(`M${svgPoints(px, py, HEX_SIZE).replace(/ /g, 'L')}Z`);
      }
    }
    return parts.join('');
  }, [gridWidth, gridHeight]);

  const mapSize = isExpanded ? MINIMAP_SIZE_LARGE : MINIMAP_SIZE;

  const world = hexWorldSize(gridWidth, gridHeight);
  const oversized = world.w > viewport.w * OVERSIZE || world.h > viewport.h * OVERSIZE;
  if (!oversized) return null;

  /** Точка мини-карты → точка поля. Поле вписано в квадрат с сохранением пропорций и стоит по центру. */
  const goTo = (e: React.PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const scale = Math.min(box.width / world.w, box.height / world.h);
    moveCameraTo(
      (e.clientX - box.left - (box.width - world.w * scale) / 2) / scale,
      (e.clientY - box.top - (box.height - world.h * scale) / 2) / scale,
    );
  };

  const setOpen = (minimapOpen: boolean) => setUiPrefs({ layout: { minimapOpen } });

  if (!open) {
    return (
      <button
        type="button"
        className="pointer-events-auto flex h-9 w-9 items-center justify-center rounded-md border transition-colors hover:bg-white/[0.08]"
        style={{ background: 'var(--surface-2)', borderColor: 'var(--edge)', color: 'var(--text-muted)' }}
        onClick={() => setOpen(true)}
        title="Мини-карта"
        aria-label="Показать мини-карту"
      >
        <MapIcon size={17} />
      </button>
    );
  }

  return (
    /*
     * Позиция задаётся снаружи: мини-карта лежит в левой нижней КОЛОНКЕ вместе с логом
     * ИКАРа (App.tsx). Пока у обоих было своё `absolute bottom-3 left-3`, они стояли по
     * одному адресу и перекрывали друг друга — а высота мини-карты ещё и меняется при
     * разворачивании, так что подобрать смещение константой было нельзя.
     */
    <div className="pointer-events-auto animate-scale-in">
      <div className="glass rounded-md border border-edge p-1.5 shadow-elev-3">
        <div className="mb-1 flex justify-end gap-1">
          <button type="button" className="icon-btn" onClick={() => gameEvents.emit(GAME_EVENTS.GO_TO_BASE)} title="На базу" aria-label="На базу">
            <Home size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setIsExpanded(!isExpanded)}
            title={isExpanded ? 'Уменьшить' : 'Увеличить'}
            aria-label={isExpanded ? 'Уменьшить' : 'Увеличить'}
          >
            {isExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button type="button" className="icon-btn" onClick={() => setOpen(false)} title="Свернуть" aria-label="Свернуть мини-карту">
            <X size={14} />
          </button>
        </div>

        {/* Нажал или провёл — камера идёт туда: сворачивает её крестик, а не сама карта (bigplan 73). */}
        <div
          className="relative cursor-crosshair touch-none border border-edge bg-surface-base"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            goTo(e);
          }}
          onPointerMove={(e) => {
            if (e.buttons & 1) goTo(e);
          }}
          title="Показать это место на карте"
          style={{ width: `${mapSize}px`, height: `${mapSize}px` }}
        >
          {/* Сетка и здания: одна SVG в мировых координатах, пропорции поля сохраняются. */}
          <svg
            width={mapSize}
            height={mapSize}
            viewBox={`0 0 ${world.w} ${world.h}`}
            className="absolute inset-0"
          >
            {outline && (
              <path
                d={outline}
                fill="none"
                stroke="rgba(100, 100, 100, 0.35)"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            )}
            {cells.map((cell) => (
              <polygon key={cell.key} points={cell.points} fill={cell.color} opacity={0.8}>
                <title>{`Здание на (${cell.gridX}, ${cell.gridY})`}</title>
              </polygon>
            ))}
            <ViewFrame world={world} />
          </svg>
        </div>
        {isExpanded && (
          <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-0.5 border-t border-edge pt-2 text-3xs">
            {LEGEND.map(({ id, label }) => (
              <span key={id} className="flex items-center gap-1">
                <i className="h-2 w-2" style={{ backgroundColor: CATEGORY_COLOR[id] }} />
                {label}
              </span>
            ))}
          </div>
        )}

      </div>
    </div>
  );
};

/** Что сейчас на экране. Своя подписка: камера двигается каждый кадр, а соты под ней — нет. */
function ViewFrame({ world }: { world: { w: number; h: number } }) {
  const visible = useCameraView((s) => s.visible);
  if (!visible) return null;
  // За краем поля рамку обрезало бы вместе с её линией — и она читалась бы как незаконченная.
  const inset = world.w / 100;
  const left = Math.max(inset, visible.x);
  const top = Math.max(inset, visible.y);
  const right = Math.min(world.w - inset, visible.x + visible.w);
  const bottom = Math.min(world.h - inset, visible.y + visible.h);
  if (right <= left || bottom <= top) return null;
  return (
    <rect
      x={left}
      y={top}
      width={right - left}
      height={bottom - top}
      fill="none"
      stroke="var(--info)"
      strokeWidth={1.5}
      vectorEffect="non-scaling-stroke"
      pointerEvents="none"
    />
  );
}
