/**
 * ОДНА ОЧЕРЕДЬ СООБЩЕНИЙ (Scens/17, §3.6, §4.8).
 *
 * Было четыре независимые очереди: уведомления, случайные события, бусты сигналов и предложения биржи — они ложились
 * друг на друга и на кнопки, а внутриигровые уведомления тика не показывались НИГДЕ.
 *
 * Теперь сообщения — один компонент в одном углу: правый верх свободной части карты (`.hud-free`
 * в hud.css — без открытой панели), ниже плашек, которые на ней уже стоят. На экране не больше
 * трёх, на телефоне — одна, и рядовые «здание построено» туда не попадают (bigplan 73). Кто на экране, кто ждёт и
 * сколько стоит, решает core/systems/noticeQueue.ts: срок идёт от показа, а не от появления (bigplan 77). Всё, что
 * было, — в «Журнале», вкладка «Сообщения»; туда же ведёт «ещё N».
 *
 * ПЛАШКА НЕ ЛОЖИТСЯ НА КНОПКИ (bigplan 71). Она накрывала крестик и вкладки панели, «← На базу» и
 * «ПРЕСТИЖ». На телефоне панель занимает весь экран, поэтому сообщение там одно и стоит отдельной
 * строкой ПОД разделом, а не поверх него.
 *
 * Сигнал перехвата — ещё и кнопка с таймером (§4.8): точку на карте не видно под открытой панелью. На телефоне, пока
 * карта видна, карточки нет — хватает кружка: вдвоём они занимали единственное место, и других сообщений не было
 * видно пятнадцать секунд подряд (bigplan 77).
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, X } from 'lucide-react';
import { useNotificationStore } from '../../utils/notifications';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { useContactStore } from '../../features/contactStore';
import { useMarketAlertStore } from '../../features/marketAlertStore';
import { offerText, openOffer } from '../../features/marketNavigation';
import { followGoalLink } from '../../features/goalNavigation';
import { isUiNotice, logUiNotices, markNoticesRead, uiNoticeId } from '../../features/noticeJournal';
import { SCENARIO_DONE_TITLE } from '../../core/constants/scenario';
import { canOpenSection } from '../../core/systems/sectionAccess';
import { targetSection, type GoalTarget } from '../../core/systems/goalLinks';
import { noticePlace } from '../../core/systems/noticeLog';
import { EMPTY_QUEUE, readKeys, readingMs, stepQueue } from '../../core/systems/noticeQueue';
import { boostLabel, formatBoostTimeRemaining, getBoostTypeName } from '../../utils/signalHelpers';
import { useClearTop } from '../../hooks/useClearTop';
import { useDevice } from '../../hooks/useDevice';
import { useSectionOpen } from '../../hooks/useSectionOpen';
import { useSignalText } from '../../hooks/useSignalText';
import { NoticeCard, type ToastItem } from './NoticeCard';

/** Сколько сообщений одновременно на экране. Остальные ждут или уходят в счётчик. */
const MAX_VISIBLE = 3;
/** Телефон боком: три карточки закрыли бы всё поле. */
export const LOW_SCREEN_PX = 480;
/** Сколько стоит плашка, если читать в ней нечего. */
const NOTICE_MS = 5_000;
/** Сколько ждёт места: рядовое быстро теряет смысл, отказ и новость — нет. */
const ROUTINE_WAIT_MS = 10_000;
const NOTICE_WAIT_MS = 45_000;
const STEP_MS = 250;
/** Старше — приехало из сейва или с сервера задним числом: это в журнал, а не на экран. */
const FRESH_MS = 10_000;
/** Бустов строкой; остальные — одной строкой ниже. */
const MAX_BOOSTS = 2;

/** Раздел открыт, и отчёт уже в нём: корабль вернулся на глазах — плашка повторила бы строку рядом. */
const TOLD_IN_SECTION: readonly string[] = ['expedition'];

/** Важность: 0 — сигнал и личный ответ, 1 — тревога, 2 — предупреждение и отказ, дальше — новости. */
const PRIORITY = { attack: 1, error: 1, warning: 2, success: 3, info: 3 } as const;

/** Куда ведёт сообщение — если туда уже можно. */
function openPlace(place: GoalTarget | null, opened: string | null): Pick<ToastItem, 'onClick' | 'action'> {
  // Раздел уже перед глазами: «Открыть ▸» под «Наградами» вело бы в них же.
  if (!place || (place.to === 'section' && place.section === opened)) return {};
  const section = targetSection(place);
  if (section !== null && !canOpenSection(useGameStore.getState(), section)) return {};
  return { onClick: () => followGoalLink({ target: place }), action: place.to === 'tile' ? 'Показать' : 'Открыть' };
}

export function Toasts() {
  const section = useUiStore((s) => s.section);
  const contactVisible = useContactStore((s) => s.visible);
  const openJournal = useUiStore((s) => s.openJournal);
  const journalOpen = useSectionOpen('archive');
  const { isDesktop, isMobile, screenHeight } = useDevice();
  const lowScreen = screenHeight < LOW_SCREEN_PX;
  // Телефон с открытой панелью: место под сообщение даёт сама панель.
  const panelSlot = useUiStore((s) => s.noticeSlot);
  const oneSlot = panelSlot !== null || lowScreen || isMobile;

  // Предложение биржи на большом экране живёт своей карточкой внизу справа (MarketOfferToast).
  const offers = useMarketAlertStore((s) => s.alerts);
  const dismissOffer = useMarketAlertStore((s) => s.dismiss);
  const uiNotices = useNotificationStore((s) => s.notifications);
  const removeUiNotice = useNotificationStore((s) => s.removeNotification);
  const gameNotices = useGameStore((s) => s.galaxies.notifications);
  const scenarioVisible = useGameStore((s) => !s.scenario.dismissed);
  const signal = useGameStore((s) => s.signalInterception.activeSignal);
  const signalText = useSignalText(signal);
  const boosts = useGameStore((s) => s.signalInterception.activeBoosts);
  const claimSignal = useGameStore((s) => s.claimSignal);

  const [queue, setQueue] = useState(EMPTY_QUEUE);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [hiddenBoosts, setHiddenBoosts] = useState<readonly string[]>([]);
  // Что читают прямо сейчас: раскрытое нажатием и то, на чём стоит мышь.
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [hoverKey, setHoverKey] = useState<string | null>(null);

  useEffect(() => logUiNotices(uiNotices), [uiNotices]);

  /*
   * Плашкой показываем непрочитанное и только что пришедшее. Остальное приехало из сейва или с сервера за отлучку:
   * без этой границы вход в игру начинался бы с залпа вчерашних новостей. Решаем один раз, при первой встрече.
   */
  const verdicts = useRef(new Map<string, boolean>());
  const freshNotices = useMemo(() => {
    const at = Date.now();
    const next = new Map<string, boolean>();
    const opened = useUiStore.getState().section;
    for (const n of gameNotices) {
      const told = n.section !== undefined && n.section === opened && TOLD_IN_SECTION.includes(n.section);
      const known = verdicts.current.get(n.id);
      next.set(n.id, known ?? (!told && !n.read && !isUiNotice(n) && Math.abs(at - n.timestamp) <= FRESH_MS));
    }
    verdicts.current = next;
    return gameNotices.filter((n) => next.get(n.id));
  }, [gameNotices]);

  // Отчёт раздела перед глазами — значит, прочитан.
  useEffect(() => {
    if (!section || !TOLD_IN_SECTION.includes(section)) return;
    markNoticesRead(new Set(gameNotices.filter((n) => n.section === section).map((n) => n.id)));
  }, [gameNotices, section]);

  const items = useMemo<ToastItem[]>(() => {
    const list: ToastItem[] = [];

    // Экран мал, а карта видна — сигнал уже лежит на ней кружком с тем же отсчётом (SignalOverlay).
    if (signal && !signal.claimed && (panelSlot !== null || !oneSlot)) {
      list.push({
        key: `signal_${signal.id}`,
        tone: 'signal',
        title: `Сигнал: ${getBoostTypeName(signal.type)}`,
        message: signalText,
        // Место одно — тревога и отказ на нажатие важнее; новости подождут.
        priority: oneSlot ? 2.5 : 0,
        at: signal.spawnedAt,
        showMs: null,
        onClick: () => claimSignal(signal.id),
        action: 'Перехватить',
      });
    }

    for (const n of uiNotices) {
      const go = n.link ? openPlace(n.link, section) : {};
      list.push({
        key: uiNoticeId(n.id),
        tone: n.type === 'error' ? 'danger' : n.type,
        message: n.message,
        priority: n.sticky ? 0 : PRIORITY[n.type],
        at: n.at,
        showMs: n.sticky ? null : readingMs(n.message, n.duration),
        ...(n.sticky ? {} : { waitMs: NOTICE_WAIT_MS }),
        same: n.message,
        onDismiss: () => removeUiNotice(n.id),
        ...(go.onClick && {
          onClick: () => {
            removeUiNotice(n.id);
            go.onClick!();
          },
          action: n.action ?? go.action,
        }),
      });
    }

    for (const n of freshNotices) {
      if (dismissed.has(n.id)) continue;
      // Выполненный шаг цепочки вспыхивает в самой подсказке — второй раз здесь не нужен.
      if (n.title === SCENARIO_DONE_TITLE && scenarioVisible) continue;
      // Телефон: плашка одна, и очередь построек закрывала бы собой волну и пустую жилу.
      if (n.routine && isMobile) continue;
      list.push({
        key: n.id,
        tone: n.type === 'attack' ? 'danger' : n.type,
        title: n.title,
        message: n.message,
        priority: n.routine ? 4 : PRIORITY[n.type],
        at: n.timestamp,
        showMs: readingMs(n.title + n.message, NOTICE_MS),
        waitMs: n.routine ? ROUTINE_WAIT_MS : NOTICE_WAIT_MS,
        same: `${n.title}|${n.message}`,
        onDismiss: () => setDismissed((prev) => new Set(prev).add(n.id)),
        // Уведомление со ссылкой ведёт к клетке («жила выработана») или в свой раздел (уровень культуры).
        ...openPlace(noticePlace(n), section),
      });
    }

    if (!isDesktop) {
      for (const offer of offers) {
        list.push({
          key: `offer_${offer.id}`,
          tone: 'success',
          title: 'Игрок покупает',
          message: offerText(offer),
          priority: 5,
          at: offer.shownAt,
          // Срок у предложения свой: уходит само (marketAlertStore).
          showMs: null,
          onDismiss: () => dismissOffer(offer.id),
          onClick: () => openOffer(offer),
          action: 'Открыть заявку',
        });
      }
    }
    return list;
  }, [section, signal, signalText, uiNotices, freshNotices, dismissed, scenarioVisible, claimSignal, removeUiNotice, isDesktop, isMobile, oneSlot, panelSlot, offers, dismissOffer]);

  // Личный ответ прочли и без плашки, открыв его раздел, — висеть ей больше незачем.
  useEffect(() => {
    for (const n of uiNotices) {
      if (!n.sticky || !n.link) continue;
      const place = targetSection(n.link);
      if (place === section || (place === 'contact' && contactVisible)) removeUiNotice(n.id);
    }
  }, [uiNotices, section, contactVisible, removeUiNotice]);

  const latest = useRef(items);
  latest.current = items;
  const held = openKey ?? hoverKey;
  const slots = oneSlot ? 1 : MAX_VISIBLE;
  // Часы тикают, только пока есть что отсчитывать: иначе очередь перерисовывалась бы 4 раза в секунду впустую.
  const ticking = boosts.length > 0 || queue.visible.length > 0 || queue.waiting > 0;
  useEffect(() => {
    const step = () =>
      setQueue((prev) => stepQueue(prev, latest.current, { now: Date.now(), slots, held, paused: document.hidden }));
    step();
    if (!ticking) return;
    const id = setInterval(step, STEP_MS);
    return () => clearInterval(id);
  }, [items, slots, held, ticking]);

  // Отстоявшее своё убираем из списка интерфейса, а побывавшее на экране отмечаем прочитанным.
  const markedRead = useRef(new Set<string>());
  useEffect(() => {
    const seen = readKeys(queue).filter((key) => !markedRead.current.has(key));
    if (seen.length > 0) {
      seen.forEach((key) => markedRead.current.add(key));
      // Прочитав последний отказ, игрок прочёл и такие же до него.
      const same = new Set(items.filter((item) => seen.includes(item.key)).map((item) => item.same));
      markNoticesRead(new Set([...seen, ...items.filter((item) => item.same && same.has(item.same)).map((item) => item.key)]));
    }
    for (const n of uiNotices) if (queue.done.includes(uiNoticeId(n.id))) removeUiNotice(n.id);
  }, [queue, items, uiNotices, removeUiNotice]);

  const now = queue.at;
  const visible = queue.visible.flatMap((key) => items.find((item) => item.key === key) ?? []);
  const liveBoosts = boosts.filter((b) => !hiddenBoosts.includes(b.id) && b.expiresAt > now);
  // На телефоне бусты — чип в шапке (BoostChip): он виден и при открытом разделе.
  const shownBoosts = isMobile ? [] : liveBoosts.slice(0, MAX_BOOSTS);
  const otherBoosts = isMobile ? [] : liveBoosts.slice(MAX_BOOSTS);

  const empty = visible.length === 0 && shownBoosts.length === 0;
  const { ref: columnRef, top } = useClearTop(!empty && panelSlot === null);
  if (empty) return null;

  const secondsLeft = signal ? Math.max(0, Math.ceil((signal.expiresAt - now) / 1000)) : 0;
  const cards = visible.map((item) => (
    <NoticeCard
      key={item.key}
      // Отсчёт — от часов очереди: сам список из-за каждой секунды не пересобирается.
      item={item.tone === 'signal' ? { ...item, title: `${item.title} · ${secondsLeft} с` } : item}
      open={openKey === item.key}
      onToggle={() => setOpenKey((prev) => (prev === item.key ? null : item.key))}
      onHold={(on) => setHoverKey((prev) => (on ? item.key : prev === item.key ? null : prev))}
    />
  ));

  if (panelSlot) {
    return cards.length > 0
      ? createPortal(
          <div className="border-t p-2" style={{ borderColor: 'var(--edge)' }}>
            {cards}
          </div>,
          panelSlot,
        )
      : null;
  }

  return (
    <div
      ref={columnRef}
      // Телефон боком: карточка опускалась до кнопки «К базе» у правого края — встаём левее неё.
      className={`pointer-events-none absolute z-50 flex flex-col gap-1.5 ${
        lowScreen ? 'right-16 w-[min(20rem,calc(100%-4.75rem))]' : 'right-3 w-[min(20rem,calc(100%-1.5rem))]'
      }`}
      style={{ top }}
    >
      {cards}

      {queue.waiting > 0 &&
        (journalOpen ? (
          <button
            type="button"
            className="pointer-events-auto self-end rounded px-2 py-0.5 text-2xs text-content-muted hover:text-content-primary"
            style={{ background: 'var(--surface-2)' }}
            onClick={() => openJournal('messages')}
          >
            ещё {queue.waiting} ▸ Журнал
          </button>
        ) : (
          <span
            className="self-end rounded px-2 py-0.5 text-2xs text-content-muted"
            style={{ background: 'var(--surface-2)' }}
          >
            ещё {queue.waiting}
          </span>
        ))}

      {/* Бусты — не сообщения, а состояние: компактная строка с таймером, крестик прячет строку, а не буст. */}
      {shownBoosts.map((boost) => (
        <div
          key={boost.id}
          className="pointer-events-auto flex items-center gap-2 rounded-md border px-2 py-1"
          style={{ background: 'var(--surface-2)', borderColor: 'var(--edge)' }}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate text-[11px] text-content-secondary">
            {boostLabel(boost)}
          </span>
          <span className="shrink-0 font-mono text-2xs tabular-nums text-accent">
            {formatBoostTimeRemaining(boost)}
          </span>
          <button
            type="button"
            onClick={() => setHiddenBoosts((prev) => [...prev, boost.id])}
            className="shrink-0 text-content-faint hover:text-content-primary"
            title="Скрыть строку (буст продолжит действовать)"
            aria-label="Скрыть строку буста"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ))}
      {otherBoosts.length > 0 && (
        <span
          className="self-end rounded px-2 py-0.5 text-2xs text-content-muted"
          style={{ background: 'var(--surface-2)' }}
        >
          действует ещё: {otherBoosts.map(boostLabel).join(', ')}
        </span>
      )}
    </div>
  );
}
