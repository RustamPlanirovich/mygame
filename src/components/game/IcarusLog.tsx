/**
 * ГОЛОС ИКАРА (Scens/15-Новый-сценарий.md, §§1–3).
 *
 * ПОЧЕМУ НЕ МОДАЛКА
 * Обучение в игре уже было модальным — 11 слайдов в TutorialModal, которые никто не
 * видел: компонент не смонтирован, а даже смонтированный проматывался без единого
 * действия. Здесь пролог и все объяснения идут ПОТОКОМ в лог, поверх карты: игрок
 * читает играя, а не читает вместо игры.
 *
 * Панель узкая, свёртывается до одной строки и никогда не перехватывает клики по карте
 * вне своей рамки. Выключить ИКАРа совсем нельзя — только убавить плотность до
 * «критическое»: без него игрок теряет сюжет и уже не возвращается.
 */

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Radio } from 'lucide-react';
import { useGameStore } from '../../features/gameStore';

/** Подписи плотности — те же три позиции, что в IcarusVerbosity. */
const VERBOSITY_LABELS: { id: string; label: string; title: string }[] = [
  { id: 'all', label: 'Всё', title: 'Все реплики, включая атмосферные' },
  { id: 'new', label: 'Новое', title: 'Объяснения механик и важное' },
  { id: 'critical', label: 'Важное', title: 'Только то, без чего непонятно, что происходит' },
];

/** Сколько реплик показываем. Лог в состоянии длиннее — панели столько не нужно. */
const VISIBLE_LINES = 6;

export function IcarusLog() {
  const log = useGameStore((s) => s.icarus.log);
  const verbosity = useGameStore((s) => s.icarus.verbosity);
  const setVerbosity = useGameStore((s) => s.setIcarusVerbosity);

  const [collapsed, setCollapsed] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // Новая реплика всегда видна: иначе игрок узнаёт о ней, только пролистав вручную.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [log.length]);

  if (log.length === 0) return null;

  const visible = log.slice(-VISIBLE_LINES);
  const last = log[log.length - 1];

  return (
    /* Позицию задаёт левая нижняя колонка в App.tsx — см. комментарий в Minimap. */
    <div className="pointer-events-auto w-[min(24rem,calc(100vw-1.5rem))]">
      <div className="rounded border border-cyber-blue/40 bg-cyber-black/95 shadow-lg">
        <button
          type="button"
          className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
          onClick={() => setCollapsed(!collapsed)}
          title={collapsed ? 'Развернуть' : 'Свернуть'}
        >
          <Radio size={13} className="shrink-0 text-cyber-blue" />
          <span className="min-w-0 flex-1 truncate text-xs text-cyber-blue">
            {collapsed ? `${last.speaker ? `${last.speaker}: ` : ''}${last.text}` : 'ИКАР'}
          </span>
          {collapsed ? (
            <ChevronUp size={13} className="shrink-0 text-cyber-text-dim" />
          ) : (
            <ChevronDown size={13} className="shrink-0 text-cyber-text-dim" />
          )}
        </button>

        {!collapsed && (
          <>
            <div className="max-h-40 overflow-y-auto border-t border-cyber-blue/20 px-2.5 py-2">
              {visible.map((entry, index) => (
                <p
                  key={`${entry.id}_${entry.at}`}
                  className={`text-[11px] leading-snug ${
                    index === visible.length - 1 ? 'text-cyber-text' : 'text-cyber-text-dim'
                  } ${index > 0 ? 'mt-1.5' : ''}`}
                >
                  {/*
                    Канал один на всё повествование, но говорить в нём может не только
                    ИКАР — сцену торговца нельзя приписывать ему. Реплика без автора
                    принадлежит ИКАРу и подписи не требует: он здесь по умолчанию.
                  */}
                  {entry.speaker && (
                    <span className="mr-1 text-cyber-yellow">{entry.speaker}:</span>
                  )}
                  {entry.text}
                </p>
              ))}
              <div ref={bottomRef} />
            </div>

            {/*
              Плотность речи — три позиции, а не тумблер вкл/выкл: см. шапку файла.
            */}
            <div className="flex items-center gap-1 border-t border-cyber-blue/20 px-2.5 py-1.5">
              <span className="mr-1 text-[10px] text-cyber-text-dim">Говорить:</span>
              {VERBOSITY_LABELS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  title={option.title}
                  className={`rounded px-1.5 py-0.5 text-[10px] ${
                    verbosity === option.id
                      ? 'bg-cyber-blue/20 text-cyber-blue'
                      : 'text-cyber-text-dim hover:text-cyber-text'
                  }`}
                  onClick={() => setVerbosity(option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
