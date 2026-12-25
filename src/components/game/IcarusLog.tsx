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
 * клик раскрывает последние десять. Тревога, причина которой не ушла, стоит целиком — до трёх строк с кнопкой (bigplan 73):
 * совет при нуле энергии обрывался на «Накопитель пуст. Здани…». Развёрнутость помнится в сейве слота (uiPrefs.layout).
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
import { isAdviceSettled, spokenBy, standingEntry } from '../../core/icarus/icarus';
import { canOpenSection } from '../../core/systems/sectionAccess';
import { activeGridOf } from '../../core/systems/activeGrid';
import { ONE_CARD_SCREEN } from '../../hooks/useMediaQuery';
import type { GameState } from '../../core/gameTypes';

type LogEntry = GameState['icarus']['log'][number];

/** Куда зовёт реплика сейчас. Исполненный совет не зовёт: «Поставить генератор» висело при работающем (bigplan 71). */
function useAdviceLink(entry: Pick<LogEntry, 'id' | 'tile'> | undefined): IcarusLink | null {
  const link = entry === undefined ? null : icarusLineLink(entry.id, entry.tile);
  // Ни исполненный совет, ни дорогу в ещё закрытый раздел, ни клетку, где здания уже нет, не предлагаем.
  const follows = useGameStore((s) => {
    if (entry === undefined || link === null || isAdviceSettled(entry.id, s)) return false;
    if (link.target.kind === 'tile') return s.grid.tiles[link.target.key] !== undefined;
    if (link.target.kind === 'warehouse') return true;
    return canOpenSection(s, link.target.kind === 'icarus' ? 'demons' : link.target.section);
  });
  return follows ? link : null;
}

/** Кнопка при реплике — или ничего, если вести некуда или уже незачем. */
export function IcarusAdvice({ entry }: { entry: Pick<LogEntry, 'id' | 'tile'> }) {
  const link = useAdviceLink(entry);
  return link ? <IcarusLinkButton link={link} /> : null;
}

const linkTitle = (link: IcarusLink) => (link.target.kind === 'tile' ? 'Показать на карте' : `Открыть: ${link.label}`);

/**
 * Ссылка «туда, о чём говорит ИКАР». Отдельная кнопка, а не вся строка: строка свёрнутого
 * лога — это ещё и кнопка «развернуть», и два действия на одном нажатии путали бы.
 * `inText` — внутри реплики: рамка высотой под палец разрывала там строки (bigplan 77).
 */
function IcarusLinkButton({ link, inText = false }: { link: IcarusLink; inText?: boolean }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        followIcarusLink(link.target);
      }}
      className={
        inText
          ? 'place-link'
          : 'hud-touch min-h-7 shrink-0 rounded border border-cyber-blue/40 px-2 text-2xs text-cyber-blue hover:border-cyber-blue hover:bg-cyber-blue/10'
      }
      title={linkTitle(link)}
    >
      {link.label} ▸
    </button>
  );
}

/** Реплика развёрнутого лога: нажимается вся строка, если ей есть куда вести. */
function LogLine({ entry, isFirst, isLast }: { entry: LogEntry; isFirst: boolean; isLast: boolean }) {
  const link = useAdviceLink(entry);
  const { name, text } = spokenBy(entry);
  return (
    <p
      className={`text-[11px] leading-snug ${isLast ? 'text-cyber-text' : 'text-cyber-text-dim'} ${
        isFirst ? '' : 'mt-1.5'
      } ${link ? 'cursor-pointer hover:text-cyber-text' : ''}`}
      onClick={link ? () => followIcarusLink(link.target) : undefined}
      title={link ? linkTitle(link) : undefined}
    >
      {/* Канал один на всё повествование, но говорить в нём может не только ИКАР: у каждой реплики — её автор. */}
      <span className={`mr-1 ${entry.speaker ? 'text-cyber-yellow' : 'text-cyber-blue'}`}>{name}:</span>
      {text}
      {link && (
        <span className="ml-1.5">
          <IcarusLinkButton link={link} inText />
        </span>
      )}
    </p>
  );
}

/** Сколько реплик показывает развёрнутая плашка. Остальное — в «Журнале», вкладка «Реплики». */
const VISIBLE_LINES = 10;

export function IcarusLog() {
  const log = useGameStore((s) => s.icarus.log);
  const savedExpanded = useGameStore((s) => s.uiPrefs.layout.icarusLogExpanded);
  /*
   * Со зданием в руке или с выделением плашка — в одну строку, даже для тревоги (bigplan 77): место внизу карты нужно
   * полосе, по которой игрок сейчас и действует. Нажал сам — раскрывается и тут.
   */
  const inHand = useGameStore((s) => Boolean(activeGridOf(s).grid.selectedBuildId));
  const selecting = useUiStore((s) => s.selectedTiles.length > 0);
  const busy = inHand || selecting;
  const [peek, setPeek] = useState(false);
  useEffect(() => setPeek(false), [busy]);
  const expanded = busy ? peek : savedExpanded;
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
  // Новая реплика видна сама — но только тому, кто внизу: кто отмотал и читает, того она с места не сдвигает (bigplan 77).
  const atBottom = useRef(true);
  useEffect(() => {
    atBottom.current = true;
  }, [expanded]);
  useEffect(() => {
    if (expanded && atBottom.current) bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [log.length, expanded]);

  const small = useMediaQuery('(max-width: 767px), (max-height: 500px)');
  // Ниже этого развёрнутая цель и развёрнутый лог вместе не помещаются: открывают одно — сворачивается другое.
  const low = useMediaQuery(ONE_CARD_SCREEN);
  // «Назад» сворачивает лог, а не уводит из игры: на телефоне он закрывает половину поля (bigplan 73).
  useBackLayer(expanded && small, () => (busy ? setPeek(false) : setUiPrefs({ layout: { icarusLogExpanded: false } })));

  const last: LogEntry | undefined = log[log.length - 1];
  /*
   * Тревога держится целиком, пока её причина не ушла, даже если после неё ИКАР сказал ещё что-то. Прочитал —
   * сверни стрелкой: спорить с ним из-за места на карте игрок не должен.
   */
  const standing = useGameStore((s) => standingEntry(s.icarus.log, s));
  const [folded, setFolded] = useState<string | null>(null);
  const keyOf = (entry: LogEntry) => `${entry.id}_${entry.at}`;
  const tall = !busy && !expanded && standing !== null && folded !== keyOf(standing);
  const shown = tall ? standing : last;
  const shownLink = useAdviceLink(shown);
  /*
   * Исполненная просьба и ушедшая беда над картой не висят: «Забрать награды» звало ещё восемь минут после того, как их
   * забрали, а «осталась без топлива» — и после подвоза (bigplan 77). Сама реплика остаётся в развёрнутом логе.
   */
  const over = useGameStore((s) => last !== undefined && isAdviceSettled(last.id, s));
  if (!shown) return null;
  const quiet = over && !tall && !expanded;
  const said = spokenBy(shown);

  const visible = log.slice(-VISIBLE_LINES);
  const unread = expanded ? 0 : log.filter((entry) => entry.at > seenAt).length;

  const toggle = () => {
    if (busy) setPeek(!expanded);
    else setUiPrefs({ layout: { icarusLogExpanded: !expanded } });
    if (!expanded && low) useGameStore.getState().setScenarioCollapsed(true);
  };

  return (
    /* Позицию задаёт левая нижняя колонка в GameApp.tsx. */
    <div className="pointer-events-auto w-[min(24rem,calc(100vw-1.5rem))]">
      <div className="rounded border border-cyber-blue/40 bg-cyber-black/95 shadow-lg">
        <div className="flex items-center">
          <button
            type="button"
            className={`flex min-w-0 flex-1 gap-2 px-2.5 py-1.5 text-left ${tall ? 'items-start' : 'items-center'}`}
            onClick={toggle}
            aria-expanded={expanded}
            title={expanded ? 'Свернуть' : 'Развернуть последние реплики'}
          >
            <Radio size={13} className={`shrink-0 text-cyber-blue ${tall ? 'mt-0.5' : ''}`} />
            <span className={`min-w-0 flex-1 text-xs text-cyber-text ${tall ? 'line-clamp-3' : 'truncate'}`}>
              <span className={shown.speaker && !expanded && !quiet ? 'text-cyber-yellow' : 'text-cyber-blue'}>
                {expanded ? 'ИКАР' : quiet ? 'ИКАР: ' : `${said.name}: `}
              </span>
              {!expanded && (quiet ? <span className="text-cyber-text-dim">на связи</span> : said.text)}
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
            {!tall &&
              (expanded ? (
                <ChevronDown size={13} className="shrink-0 text-cyber-text-dim" />
              ) : (
                <ChevronUp size={13} className="shrink-0 text-cyber-text-dim" />
              ))}
          </button>
          {/* Рука занята — на узком экране ссылка съедала бы реплику, а нажимать её сейчас незачем. */}
          {!tall && !expanded && shownLink && !(busy && small) && (
            <span className="pr-2">
              <IcarusLinkButton link={shownLink} />
            </span>
          )}
        </div>
        {tall && (
          <div className="flex items-center justify-between gap-2 px-2.5 pb-1.5">
            {shownLink ? <IcarusLinkButton link={shownLink} /> : <span />}
            <button
              type="button"
              className="hud-touch min-h-7 px-1 text-2xs text-cyber-text-dim hover:text-cyber-text"
              onClick={() => setFolded(keyOf(shown))}
            >
              Свернуть
            </button>
          </div>
        )}

        {expanded && (
          <>
            <div
              className="max-h-[min(12rem,24dvh)] overflow-y-auto border-t border-cyber-blue/20 px-2.5 py-2"
              onScroll={({ currentTarget: box }) => {
                atBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 24;
              }}
            >
              {visible.map((entry, index) => (
                <LogLine
                  key={keyOf(entry)}
                  entry={entry}
                  isFirst={index === 0}
                  isLast={index === visible.length - 1}
                />
              ))}
              <div ref={bottomRef} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 border-t border-cyber-blue/20 px-2.5 py-1">
              <button
                type="button"
                className="text-2xs text-cyber-text-dim hover:text-cyber-text"
                onClick={() => useUiStore.getState().openJournal('lines')}
              >
                Все реплики — в «Журнале» ▸
              </button>
              {/* Единственный «собеседник» на экране сам не отвечает — ведём туда, где ответят (bigplan 77). */}
              <button type="button" className="text-2xs text-cyber-text-dim hover:text-cyber-text" onClick={() => openSection('contact')}>
                Спросить ▸
              </button>
              <button
                type="button"
                className="text-2xs text-cyber-text-dim hover:text-cyber-text"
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
