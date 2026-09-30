import { useGameStore } from '../../features/gameStore';
import { useEffect, useMemo, useState } from 'react';
import { Maximize2, Minimize2, Home, Map as MapIcon, X } from 'lucide-react';
import { gameEvents, GAME_EVENTS } from '../../utils/gameEvents';
import { HEX_SIZE, hexCenter, hexPolygonPoints, hexWorldSize } from '../../core/math/hexLayout';

const MINIMAP_SIZE = 80; // фиксированный размер мини-карты в пикселях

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
  // 20 раз в секунду (новые buffers/activeTransports/lastDtSeconds), поэтому подписка на
  // слайс целиком перерисовывала мини-карту 20 раз в секунду.
  // Мини-карте нужны только tiles/width/height, а их ссылки spread'ом не меняются.
  const tiles = useGameStore(state => state.grid.tiles);
  const gridWidth = useGameStore(state => state.grid.width);
  const gridHeight = useGameStore(state => state.grid.height);
  const [isExpanded, setIsExpanded] = useState(false);
  const open = useGameStore(state => state.uiPrefs.layout.minimapOpen);
  const setUiPrefs = useGameStore(state => state.setUiPrefs);
  const viewport = useViewport();

  // Создаем карту цветов для зданий по их ID
  const getBuildingColor = (buildingId: string) => {
    // Energy buildings
    if (buildingId.includes('power') || buildingId.includes('solar') || buildingId.includes('energy')) {
      return '#ffb86c'; // yellow
    }
    // Mining
    if (buildingId.includes('mine') || buildingId.includes('well') || buildingId.includes('quarry')) {
      return '#7f849f'; // stone
    }
    // Processing
    if (buildingId.includes('refinery') || buildingId.includes('mill') || buildingId.includes('plant')) {
      return '#f39c12'; // orange
    }
    // Manufacturing
    if (buildingId.includes('factory') || buildingId.includes('assembly')) {
      return '#8be9fd'; // blue
    }
    // Research
    if (buildingId.includes('lab') || buildingId.includes('research') || buildingId.includes('computer')) {
      return '#bd93f9'; // purple
    }
    // Defense
    if (buildingId.includes('turret') || buildingId.includes('radar') || buildingId.includes('shield')) {
      return '#ff5555'; // red
    }
    // Storage
    if (buildingId.includes('warehouse') || buildingId.includes('storage')) {
      return '#2ecc71'; // green
    }
    // Special
    return '#3dc5de'; // cyan
  };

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
        result.push({ key, points: svgPoints(px, py, HEX_SIZE), color: getBuildingColor(buildingId), gridX: x, gridY: y });
      }
    }
    return result;
  }, [tiles, gridWidth, gridHeight]);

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

  const mapSize = isExpanded ? MINIMAP_SIZE * 2 : MINIMAP_SIZE;

  const world = hexWorldSize(gridWidth, gridHeight);
  const oversized = world.w > viewport.w * OVERSIZE || world.h > viewport.h * OVERSIZE;
  if (!oversized) return null;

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
      <div className="glass rounded-md border border-edge p-3 shadow-elev-3">
        <div className="flex items-center justify-between mb-2">
          <span className="stat-label">Мини-карта</span>
          <div className="flex gap-1">
            <button
              onClick={() => gameEvents.emit(GAME_EVENTS.GO_TO_BASE)}
              className="cyber-button p-1 text-[10px]"
              title="На базу"
            >
              <Home size={12} />
            </button>
            <button
              onClick={() => setIsExpanded(!isExpanded)}
              className="cyber-button p-1 text-[10px]"
              title={isExpanded ? 'Уменьшить' : 'Увеличить'}
            >
              {isExpanded ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
            </button>
            <button
              onClick={() => setOpen(false)}
              className="cyber-button p-1 text-[10px]"
              title="Свернуть в кнопку"
            >
              <X size={12} />
            </button>
          </div>
        </div>
        
        {/* Клик по самой карте сворачивает её: навигации по клику у мини-карты нет. */}
        <div 
          className="relative cursor-pointer bg-cyber-black border border-cyber-gray/50"
          onClick={() => setOpen(false)}
          title="Свернуть мини-карту"
          style={{ 
            width: `${mapSize}px`, 
            height: `${mapSize}px` 
          }}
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
          </svg>
        </div>
        {/* Легенда */}
        {isExpanded && (
          <div className="mt-2 pt-2 border-t border-cyber-gray/50">
            <div className="grid grid-cols-2 gap-1 text-[9px]">
              <div className="flex items-center gap-1">
                <div className="w-2 h-2" style={{ backgroundColor: '#ffb86c' }} />
                <span>Энергия</span>
              </div>
              <div className="flex items-center gap-1">
                <div className="w-2 h-2" style={{ backgroundColor: '#7f849f' }} />
                <span>Добыча</span>
              </div>
              <div className="flex items-center gap-1">
                <div className="w-2 h-2" style={{ backgroundColor: '#f39c12' }} />
                <span>Переработка</span>
              </div>
              <div className="flex items-center gap-1">
                <div className="w-2 h-2" style={{ backgroundColor: '#8be9fd' }} />
                <span>Производство</span>
              </div>
              <div className="flex items-center gap-1">
                <div className="w-2 h-2" style={{ backgroundColor: '#bd93f9' }} />
                <span>Наука</span>
              </div>
              <div className="flex items-center gap-1">
                <div className="w-2 h-2" style={{ backgroundColor: '#ff5555' }} />
                <span>Оборона</span>
              </div>
            </div>
          </div>
        )}

        <div className="mt-2 pt-2 border-t border-cyber-gray/50 text-[10px] text-cyber-text-dim text-center">
          Всего зданий: {cells.length}/{gridWidth * gridHeight}
        </div>
      </div>
    </div>
  );
};
