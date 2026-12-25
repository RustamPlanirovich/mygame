/**
 * ОДНА ОЧЕРЕДЬ СООБЩЕНИЙ (Scens/17, §3.6, §4.8).
 *
 * Было четыре независимые очереди: уведомления (правый верх, z-200), случайные события (тот же
 * угол, z-50 — при одновременном событии и уведомлении они ложились друг на друга), бусты
 * сигналов (top-20 right-4, поверх правой панели — кнопки под ними не нажимались) и предложения
 * биржи (правый низ). А внутриигровые уведомления тика — «цель выполнена», волны, пройденная
 * карта, престиж — писались в `galaxies.notifications` и не показывались НИГДЕ.
 *
 * Теперь сообщения — один компонент в одном углу: правый верх свободной части карты (`.hud-free`
 * в hud.css — без открытой панели), ниже плашек, которые на ней уже стоят. На экране не больше
 * трёх, на телефоне — одна, и рядовые «здание построено» туда не попадают (bigplan 73); что не поместилось — счётчиком со ссылкой на «События». Приоритет: сигнал (на него 15
 * секунд) → ошибка/тревога → событие → предупреждение → остальное → предложение биржи.
 *
 * ПЛАШКА НЕ ЛОЖИТСЯ НА КНОПКИ (bigplan 71). Она накрывала крестик и вкладки панели, «← На базу» и
 * «ПРЕСТИЖ». На телефоне панель занимает весь экран, поэтому сообщение там одно и стоит отдельной
 * строкой ПОД разделом, а не поверх него.
 *
 * Сигнал перехвата — ещё и кнопка с таймером (§4.8): точку на карте не видно на телефоне и под
 * открытой панелью, и 15 секунд уходили на её поиски.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Info, CheckCircle, AlertTriangle, XCircle, Radio, Sparkles } from 'lucide-react';
import { useNotificationStore } from '../../utils/notifications';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { SCENARIO_DONE_TITLE } from '../../core/constants/scenario';
import {
  boostLabel,
  formatBoostTimeRemaining,
  getBoostTypeName,
  getSignalRewardDescription,
} from '../../utils/signalHelpers';
import { GameIcon, IconText } from '../ui/icons';
import { useDevice } from '../../hooks/useDevice';
import { canOpenSection } from '../../core/systems/sectionAccess';
import { useClearTop } from '../../hooks/useClearTop';
import { useSectionOpen } from '../../hooks/useSectionOpen';
import { useMarketAlertStore } from '../../features/marketAlertStore';
import { offerText, openOffer } from '../../features/marketNavigation';
import { showBaseTile } from '../../features/mapNavigation';
import { followGoalLink } from '../../features/goalNavigation';
import { targetSection } from '../../core/systems/goalLinks';

/** Сколько сообщений одновременно на экране. Остальные ждут или уходят в счётчик. */
const MAX_VISIBLE = 3;
/** Телефон боком: три карточки закрыли бы всё поле. */
const LOW_SCREEN_PX = 480;
/** Сколько живёт внутриигровое уведомление тика. */
const GAME_NOTICE_MS = 5000;
/** Сколько живёт карточка случайного события (само событие ждёт решения дольше). */
const EVENT_TOAST_MS = 10000;

type Tone = 'danger' | 'warning' | 'success' | 'info' | 'event' | 'signal';

interface ToastItem {
  key: string;
  tone: Tone;
  title?: string;
  message: string;
  /** Меньше — важнее. */
  priority: number;
  at: number;
  onDismiss: () => void;
  onClick?: () => void;
  /** Что сделает нажатие. Без этой строки по карточке не видно, что она куда-то ведёт. */
  action?: string;
  icon?: string;
}

const TONE_STYLE: Record<Tone, { border: string; icon: React.ReactNode }> = {
  danger: { border: 'var(--danger)', icon: <XCircle className="h-4 w-4 text-danger" /> },
  warning: { border: 'var(--warning)', icon: <AlertTriangle className="h-4 w-4 text-warning" /> },
  success: { border: 'var(--accent)', icon: <CheckCircle className="h-4 w-4 text-accent" /> },
  info: { border: 'var(--info)', icon: <Info className="h-4 w-4 text-info" /> },
  event: { border: 'var(--warning)', icon: <AlertTriangle className="h-4 w-4 text-warning" /> },
  signal: { border: 'var(--accent)', icon: <Radio className="h-4 w-4 text-accent" /> },
};

/** Тикающие часы для таймеров: сигнал и бусты считают оставшееся время. */
function useNow(active: boolean, intervalMs = 250) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    // Сразу, а не через первый интервал: часы стояли с прошлого раза, и сигнал на 15 секунд
    // первую четверть секунды показывал минуты (bigplan 71).
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [active, intervalMs]);
  return now;
}

export function Toasts() {
  const openSection = useUiStore((s) => s.open);
  const openJournal = useUiStore((s) => s.openJournal);
  const eventsOpen = useSectionOpen('archive');
  const { isDesktop, isMobile, screenHeight } = useDevice();
  // Телефон с открытой панелью: место под сообщение даёт сама панель.
  const panelSlot = useUiStore((s) => s.noticeSlot);

  // Предложение биржи на большом экране живёт своей карточкой внизу справа (MarketOfferToast).
  const offers = useMarketAlertStore((s) => s.alerts);
  const dismissOffer = useMarketAlertStore((s) => s.dismiss);

  // ——— 1. Уведомления интерфейса (notify.*) ———
  const uiNotices = useNotificationStore((s) => s.notifications);
  const removeUiNotice = useNotificationStore((s) => s.removeNotification);

  // ——— 2. Внутриигровые уведомления тика ———
  /*
   * Только пришедшие после монтирования: в сейве лежат последние 50, и без этой границы вход
   * в игру начинался бы с залпа вчерашних «волна отбита».
   */
  const mountedAt = useRef(Date.now());
  const gameNotices = useGameStore((s) => s.galaxies.notifications);
  const scenarioVisible = useGameStore((s) => !s.scenario.dismissed);
  const [dismissedGame, setDismissedGame] = useState<Set<string>>(() => new Set());

  // ——— 3. Случайные события ———
  const activeEvents = useGameStore((s) => s.randomEvents.activeEvents);
  const [eventToasts, setEventToasts] = useState<{ id: string; title: string; description: string; icon: string; at: number }[]>([]);
  const shownEvents = useRef<Set<string>>(new Set());
  useEffect(() => {
    const fresh = activeEvents.filter((e) => e.status === 'pending' && !shownEvents.current.has(e.id));
    if (fresh.length === 0) return;
    fresh.forEach((e) => shownEvents.current.add(e.id));
    const now = Date.now();
    setEventToasts((prev) => [
      ...prev,
      ...fresh.map((e) => ({ id: e.id, title: e.title, description: e.description, icon: e.icon, at: now })),
    ]);
  }, [activeEvents]);

  // ——— 4. Сигнал перехвата и бусты ———
  const signal = useGameStore((s) => s.signalInterception.activeSignal);
  const boosts = useGameStore((s) => s.signalInterception.activeBoosts);
  const claimSignal = useGameStore((s) => s.claimSignal);
  const [hiddenBoosts, setHiddenBoosts] = useState<string[]>([]);
  const liveSignal = signal && !signal.claimed ? signal : null;

  // Часы тикают, только пока есть что отсчитывать: иначе очередь перерисовывалась бы 4 раза в секунду впустую.
  const hasFreshGameNotice = gameNotices.some(
    (n) => n.timestamp >= mountedAt.current && Date.now() - n.timestamp < GAME_NOTICE_MS,
  );
  const now = useNow(Boolean(liveSignal) || boosts.length > 0 || eventToasts.length > 0 || hasFreshGameNotice);

  // Истёкшие карточки событий убираем из состояния, чтобы список не рос.
  useEffect(() => {
    setEventToasts((prev) => {
      const alive = prev.filter((t) => now - t.at < EVENT_TOAST_MS);
      return alive.length === prev.length ? prev : alive;
    });
  }, [now]);

  const items = useMemo<ToastItem[]>(() => {
    const list: ToastItem[] = [];

    if (liveSignal) {
      const left = Math.max(0, Math.ceil((liveSignal.expiresAt - now) / 1000));
      list.push({
        key: `signal_${liveSignal.id}`,
        tone: 'signal',
        title: `Сигнал: ${getBoostTypeName(liveSignal.type)} · ${left} с`,
        message: getSignalRewardDescription(liveSignal.reward),
        priority: 0,
        at: liveSignal.expiresAt,
        onDismiss: () => undefined,
        onClick: () => claimSignal(liveSignal.id),
        action: 'Перехватить',
      });
    }

    for (const n of uiNotices) {
      list.push({
        key: `ui_${n.id}`,
        tone: n.type === 'error' ? 'danger' : n.type,
        message: n.message,
        priority: n.type === 'error' ? 1 : n.type === 'warning' ? 3 : 4,
        at: Number.parseInt(n.id, 10) || 0,
        onDismiss: () => removeUiNotice(n.id),
      });
    }

    for (const e of eventToasts) {
      list.push({
        key: `event_${e.id}`,
        tone: 'event',
        title: e.title,
        message: e.description,
        icon: e.icon,
        priority: 2,
        at: e.at,
        onDismiss: () => setEventToasts((prev) => prev.filter((t) => t.id !== e.id)),
        ...(eventsOpen ? { onClick: () => openJournal('events'), action: 'Решить' } : {}),
      });
    }

    for (const n of gameNotices) {
      // «Из будущего» — записаны, когда часы компьютера спешили: висели бы, пока их не догонит время.
      if (n.timestamp < mountedAt.current || Math.abs(now - n.timestamp) > GAME_NOTICE_MS) continue;
      if (dismissedGame.has(n.id)) continue;
      // Выполненный шаг цепочки вспыхивает в самой подсказке — второй раз здесь не нужен.
      if (n.title === SCENARIO_DONE_TITLE && scenarioVisible) continue;
      // Телефон: плашка одна, и очередь построек закрывала бы собой волну и пустую жилу.
      if (n.routine && isMobile) continue;
      const { tile, link } = n;
      const linkSection = link ? targetSection(link) : null;
      const linkOpen = link && (linkSection === null || canOpenSection(useGameStore.getState(), linkSection));
      list.push({
        key: `game_${n.id}`,
        tone: n.type === 'attack' ? 'danger' : n.type,
        title: n.title,
        message: n.message,
        priority: n.type === 'attack' ? 1 : n.type === 'warning' ? 3 : 4,
        at: n.timestamp,
        onDismiss: () => setDismissedGame((prev) => new Set(prev).add(n.id)),
        // Уведомление со ссылкой ведёт к клетке («жила выработана») или в свой раздел (уровень культуры).
        ...(linkOpen
          ? { onClick: () => followGoalLink({ target: link }), action: 'Открыть' }
          : tile
          ? { onClick: () => showBaseTile(tile), action: 'Показать' }
          : n.section && canOpenSection(useGameStore.getState(), n.section)
            ? { onClick: () => openSection(n.section!), action: 'Открыть' }
            : {}),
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
          onDismiss: () => dismissOffer(offer.id),
          onClick: () => openOffer(offer),
          action: 'Открыть заявку',
        });
      }
    }

    // Важнее — выше; при равной важности — новее выше.
    return list.sort((a, b) => a.priority - b.priority || b.at - a.at);
  }, [liveSignal, now, uiNotices, eventToasts, gameNotices, dismissedGame, scenarioVisible, claimSignal, removeUiNotice, openSection, openJournal, eventsOpen, isDesktop, isMobile, offers, dismissOffer]);

  const lowScreen = screenHeight < LOW_SCREEN_PX;
  const visible = items.slice(0, panelSlot || lowScreen || isMobile ? 1 : MAX_VISIBLE);
  const overflow = items.length - visible.length;
  const shownBoosts = boosts.filter((b) => !hiddenBoosts.includes(b.id) && b.expiresAt > now).slice(0, 2);

  const empty = visible.length === 0 && shownBoosts.length === 0;
  const { ref: columnRef, top } = useClearTop(!empty && !panelSlot);

  const cards = visible.map((item) => {
    const style = TONE_STYLE[item.tone];
    const Tag = item.onClick ? 'button' : 'div';
    return (
      <div
        key={item.key}
        className="pointer-events-auto flex animate-slide-in-right items-start gap-2 rounded-md border-y border-r border-l-2 p-2 shadow-elev-3"
        style={{ background: 'var(--surface-2)', borderColor: 'var(--edge)', borderLeftColor: style.border }}
        role="status"
      >
        <span className="mt-0.5 shrink-0">
          {item.icon ? <GameIcon icon={item.icon} size={16} /> : style.icon}
        </span>
        <Tag
          type={item.onClick ? 'button' : undefined}
          onClick={item.onClick}
          className={`min-w-0 flex-1 text-left ${item.onClick ? 'cursor-pointer' : ''}`}
        >
          {item.title && (
            <div className="truncate text-xs font-semibold text-content-primary">
              <IconText>{item.title}</IconText>
            </div>
          )}
          <div className="line-clamp-3 text-[11px] leading-snug text-content-secondary">
            <IconText>{item.message}</IconText>
          </div>
          {item.action && (
            <div className="mt-1 text-[11px] font-semibold text-accent">{item.action} ▸</div>
          )}
        </Tag>
        {item.tone !== 'signal' && (
          <button
            type="button"
            onClick={item.onDismiss}
            className="hud-touch shrink-0 text-content-faint transition-colors hover:text-content-primary"
            aria-label="Скрыть"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    );
  });

  if (empty) return null;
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

      {overflow > 0 &&
        (eventsOpen ? (
          <button
            type="button"
            className="pointer-events-auto self-end rounded px-2 py-0.5 text-2xs text-content-muted hover:text-content-primary"
            style={{ background: 'var(--surface-2)' }}
            onClick={() => openJournal('events')}
          >
            ещё {overflow} ▸ Журнал
          </button>
        ) : (
          <span
            className="self-end rounded px-2 py-0.5 text-2xs text-content-muted"
            style={{ background: 'var(--surface-2)' }}
          >
            ещё {overflow}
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
    </div>
  );
}
