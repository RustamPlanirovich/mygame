/**
 * ГОЛОС ИКАРА (Scens/15-Новый-сценарий.md, §§1–3).
 *
 * ПОЧЕМУ НЕ МОДАЛКА
 * Обучение в игре уже было модальным — 11 слайдов в TutorialModal, которые никто не
 * видел: компонент не смонтирован, а даже смонтированный проматывался без единого
 * действия. Здесь пролог и все объяснения идут ПОТОКОМ в лог, поверх карты: игрок
 * читает играя, а не читает вместо игры.
 *
 * ОДНА СТРОКА ПО УМОЛЧАНИЮ (Scens/17, §3.4)
 * Развёрнутый лог висел на карте всю партию, хотя читают его раз в несколько минут. Теперь
 * видна последняя реплика в одну строку и счётчик того, что пришло, пока игрок не смотрел;
 * клик раскрывает последние десять. Развёрнутость помнится в сейве слота (uiPrefs.layout).
 * Полный лог — вкладка «Реплики» раздела «Архив», плотность речи — в «Настройках»: её
 * трогают раз за игру, и держать три кнопки на плашке поверх карты незачем.
 *
 * Выключить ИКАРа совсем нельзя — только убавить плотность до «важное»: без него игрок
 * теряет сюжет и уже не возвращается.
 */

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Radio } from 'lucide-react';
import { useBackLayer } from '../../hooks/useBackLayer';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { followIcarusLink, icarusLineLink, type IcarusLink } from '../../features/icarusLinks';
import { isAdviceSettled } from '../../core/icarus/icarus';
import { canOpenSection } from '../../core/systems/sectionAccess';
import type { GameState } from '../../core/gameTypes';

type LogEntry = GameState['icarus']['log'][number];

/** Куда зовёт реплика сейчас. Исполненный совет не зовёт: «Поставить генератор» висело при работающем (bigplan 71). */
function useAdviceLink(lineId: string | undefined): IcarusLink | null {
  const link = lineId === undefined ? null : icarusLineLink(lineId);
  // Ни исполненный совет, ни дорогу в ещё закрытый раздел не предлагаем.
  const follows = useGameStore(
    (s) =>
      lineId !== undefined &&
      link !== null &&
      !isAdviceSettled(lineId, s) &&
      canOpenSection(s, link.target.kind === 'icarus' ? 'demons' : link.target.section),
  );
  return follows ? link : null;
}

/** Кнопка при реплике — или ничего, если вести некуда или уже незачем. */
export function IcarusAdvice({ lineId }: { lineId: string }) {
  const link = useAdviceLink(lineId);
  return link ? <IcarusLinkButton link={link} /> : null;
}

/**
 * Ссылка «туда, о чём говорит ИКАР». Отдельная кнопка, а не вся строка: строка свёрнутого
 * лога — это ещё и кнопка «развернуть», и два действия на одном нажатии путали бы.
 */
function IcarusLinkButton({ link }: { link: IcarusLink }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        followIcarusLink(link.target);
      }}
      className="shrink-0 rounded border border-cyber-blue/40 px-1.5 py-px text-[10px] text-cyber-blue hover:border-cyber-blue hover:bg-cyber-blue/10"
      title={`Открыть: ${link.label}`}
    >
      {link.label} ▸
    </button>
  );
}

/** Реплика развёрнутого лога: нажимается вся строка, если ей есть куда вести. */
function LogLine({ entry, isFirst, isLast }: { entry: LogEntry; isFirst: boolean; isLast: boolean }) {
  const link = useAdviceLink(entry.id);
  return (
    <p
      className={`text-[11px] leading-snug ${isLast ? 'text-cyber-text' : 'text-cyber-text-dim'} ${
        isFirst ? '' : 'mt-1.5'
      } ${link ? 'cursor-pointer hover:text-cyber-text' : ''}`}
      onClick={link ? () => followIcarusLink(link.target) : undefined}
      title={link ? `Открыть: ${link.label}` : undefined}
    >
      {/*
        Канал один на всё повествование, но говорить в нём может не только
        ИКАР — сцену торговца нельзя приписывать ему. Реплика без автора
        принадлежит ИКАРу и подписи не требует: он здесь по умолчанию.
      */}
      {entry.speaker && <span className="mr-1 text-cyber-yellow">{entry.speaker}:</span>}
      {entry.text}
      {link && (
        <span className="ml-1.5 inline-block align-baseline">
          <IcarusLinkButton link={link} />
        </span>
      )}
    </p>
  );
}

/** Сколько реплик показывает развёрнутая плашка. Остальное — в «Журнале», вкладка «Реплики». */
const VISIBLE_LINES = 10;

export function IcarusLog() {
  const log = useGameStore((s) => s.icarus.log);
  const expanded = useGameStore((s) => s.uiPrefs.layout.icarusLogExpanded);
  const setUiPrefs = useGameStore((s) => s.setUiPrefs);
  const openSection = useUiStore((s) => s.open);

  /*
   * «Прочитано» — всё, что прозвучало до монтирования (это история из сейва) и до последнего
   * раза, когда лог был развёрнут. Время, а не длина лога: лог обрезается по лимиту, и
   * длина перестаёт расти ровно тогда, когда реплик больше всего.
   */
  const [seenAt, setSeenAt] = useState(() => Date.now());
  useEffect(() => {
    if (expanded) setSeenAt(Date.now());
  }, [expanded, log.length]);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  // Новая реплика всегда видна: иначе игрок узнаёт о ней, только пролистав вручную.
  useEffect(() => {
    if (expanded) bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [log.length, expanded]);

  const small = useMediaQuery('(max-width: 767px), (max-height: 500px)');
  // «Назад» сворачивает лог, а не уводит из игры: на телефоне он закрывает половину поля (bigplan 73).
  useBackLayer(expanded && small, () => setUiPrefs({ layout: { icarusLogExpanded: false } }));

  const last: LogEntry | undefined = log[log.length - 1];
  const lastLink = useAdviceLink(last?.id);
  if (!last) return null;

  const visible = log.slice(-VISIBLE_LINES);
  const unread = expanded ? 0 : log.filter((entry) => entry.at > seenAt).length;

  const toggle = () => setUiPrefs({ layout: { icarusLogExpanded: !expanded } });

  return (
    /* Позицию задаёт левая нижняя колонка в App.tsx. */
    <div className="pointer-events-auto w-[min(24rem,calc(100vw-1.5rem))]">
      <div className="rounded border border-cyber-blue/40 bg-cyber-black/95 shadow-lg">
        <div className="flex items-center">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-1.5 text-left"
          onClick={toggle}
          title={expanded ? 'Свернуть' : 'Развернуть последние реплики'}
        >
          <Radio size={13} className="shrink-0 text-cyber-blue" />
          <span className="min-w-0 flex-1 truncate text-xs text-cyber-blue">
            {expanded ? 'ИКАР' : `${last.speaker ? `${last.speaker}: ` : ''}${last.text}`}
          </span>
          {unread > 0 && (
            <span
              className="shrink-0 rounded-full px-1.5 text-3xs font-bold tabular-nums text-ink-950"
              style={{ background: 'var(--info)' }}
              title={`Новых реплик: ${unread}`}
            >
              {unread}
            </span>
          )}
          {expanded ? (
            <ChevronDown size={13} className="shrink-0 text-cyber-text-dim" />
          ) : (
            <ChevronUp size={13} className="shrink-0 text-cyber-text-dim" />
          )}
        </button>
        {!expanded && lastLink && (
          <span className="pr-2">
            <IcarusLinkButton link={lastLink} />
          </span>
        )}
        </div>

        {expanded && (
          <>
            <div className="max-h-48 overflow-y-auto border-t border-cyber-blue/20 px-2.5 py-2">
              {visible.map((entry, index) => (
                <LogLine
                  key={`${entry.id}_${entry.at}`}
                  entry={entry}
                  isFirst={index === 0}
                  isLast={index === visible.length - 1}
                />
              ))}
              <div ref={bottomRef} />
            </div>
            <div className="flex items-center justify-between border-t border-cyber-blue/20 px-2.5 py-1">
              <button
                type="button"
                className="text-[10px] text-cyber-text-dim hover:text-cyber-text"
                onClick={() => useUiStore.getState().openJournal('lines')}
              >
                Все реплики — в «Журнале» ▸
              </button>
              <button
                type="button"
                className="text-[10px] text-cyber-text-dim hover:text-cyber-text"
                onClick={() => openSection('settings')}
                title="Плотность речи ИКАРа"
              >
                Как часто говорить ▸
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
