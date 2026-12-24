/**
 * ЛЕГЕНДА СЛОЯ «ПОТОКИ» (Scens/17, §4.6).
 *
 * Кнопка слоя переключала невидимое: пока на поле не было ни одного завода со входами, стрелок
 * не было вовсе, и игрок видел «нажал — ничего не произошло». Теперь при включённом слое на
 * карте висит расшифровка цветов, а если перевозок сейчас нет — прямая фраза об этом, чтобы
 * пустое поле читалось как «нечего показать», а не как сломанная кнопка.
 *
 * Цвета — те же параметры палитры карты, которыми рисует FactoryGrid: разъедутся — легенда начнёт
 * врать. Строка `var(--c-map-…)`, а не число, взятое при загрузке модуля: цвета карты правит
 * администратор, и переменную перекрашивает features/themeTuning.ts — легенда меняется вместе с
 * картой, без перерисовки.
 */

import { X } from 'lucide-react';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { MAP_COLOR, cssColor } from '../../core/tuning/colorParams';

/** Порядок — от самого частого потока к редкому. */
const ROWS: Array<{ color: string; label: string }> = [
  { color: cssColor(MAP_COLOR.yellow), label: 'энергия в накопитель базы' },
  // «Склад» — база или складской модуль, в зоне которого стоит здание (bigplan 48).
  { color: cssColor(MAP_COLOR.purple), label: 'продукция на склад' },
  { color: cssColor(MAP_COLOR.blue), label: 'со склада в здание' },
  { color: cssColor(MAP_COLOR.green), label: 'из здания в здание' },
  { color: cssColor(MAP_COLOR.red), label: 'заводу не хватает входа' },
];

export function FlowLegend() {
  const showFlows = useUiStore((s) => s.showFlows);
  const toggleFlows = useUiStore((s) => s.toggleFlows);
  const hidden = useUiStore((s) => s.hiddenFlows);
  const onPlatform = useGameStore((s) => Boolean(s.galaxies.activePlatformId));
  // Логический флаг, а не длина: иначе подписка будила бы легенду каждый тик.
  const hasTransports = useGameStore((s) => (s.grid.activeTransports?.length ?? 0) > 0);

  if (!showFlows) return null;

  return (
    <div className="pointer-events-auto w-60 rounded border border-cyber-blue/40 bg-cyber-black/95 px-2.5 py-2 shadow-lg">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-xs font-semibold text-cyber-text">Потоки на карте</span>
        <button
          type="button"
          onClick={toggleFlows}
          className="text-cyber-text-dim hover:text-cyber-text"
          title="Скрыть потоки"
          aria-label="Скрыть потоки"
        >
          <X size={12} />
        </button>
      </div>
      {onPlatform ? (
        <p className="text-[10px] text-cyber-text-dim">На платформе потоков нет — вернитесь на базу.</p>
      ) : (
        <>
          <ul className="space-y-0.5">
            {ROWS.map((row) => (
              <li key={row.label} className="flex items-center gap-1.5 text-[10px] text-cyber-text-dim">
                <span
                  className="inline-block h-1 w-4 shrink-0 rounded-full"
                  style={{ background: row.color }}
                />
                {row.label}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[10px] text-cyber-gray-light">
            Толщина — объём в секунду за последние 3 с. Стрелка показывает, куда едет груз.
            Склад — база или складской модуль, в зоне которого стоит здание: запас у них общий.
          </p>
          {hidden > 0 && (
            <p className="mt-1 text-[10px] text-cyber-yellow">
              Показаны самые крупные потоки, ещё {hidden} не поместились. Приблизьте карту.
            </p>
          )}
          {!hasTransports && (
            <p className="mt-1 text-[10px] text-cyber-yellow">
              Сейчас ничего не перевозится: стрелки появятся, когда здания начнут выпускать продукцию.
            </p>
          )}
        </>
      )}
    </div>
  );
}
