/**
 * ЧТЕНИЕ SSE-ПОТОКА С СЕРВЕРА (bigplan.md, пункт 24)
 *
 * ПОЧЕМУ НЕ EventSource
 * Браузерный EventSource не умеет ставить заголовки, поэтому токен пришлось бы передавать в
 * query-строке — а оттуда он попадает в access-логи nginx, в Referer и в историю браузера.
 * fetch + ReadableStream позволяет отправить обычный `Authorization: Bearer`, как во всех
 * остальных запросах. Ценой этого становится ручной разбор формата и ручной реконнект — но
 * реконнект с внятным backoff всё равно пришлось бы писать самому.
 *
 * ФОРМАТ SSE, КОТОРЫЙ МЫ РАЗБИРАЕМ
 *   event: <имя>\n
 *   data: <json>\n
 *   \n                  <- пустая строка = конец события
 *   : ping\n\n          <- комментарий (heartbeat), игнорируем
 * Многострочные data и поля id/retry сервер не использует, поэтому парсер их не поддерживает
 * намеренно: лишний код без применения — лишние места для ошибок.
 */

import type { GuildBoostKind } from '../core/gameTypes.market';
import type { GoalTarget } from '../core/systems/goalLinks';
import { getAuthToken } from './settingsApi';

const API_URL = import.meta.env.VITE_API_URL || '';

/** Типы событий, которые присылает сервер. */
export type ServerStreamEvent =
  /** `entry` — главный файл сборки, которая лежит на сервере (utils/buildWatch.ts). */
  | { type: 'stream.ready'; payload: { at: number; canModerate?: boolean; entry?: string | null } }
  | { type: 'chat.message'; payload: ChatMessagePayload }
  /** Модератор удалил сообщение: убираем его и с открытых экранов. */
  | { type: 'chat.deleted'; payload: { channel: 'global' | 'guild'; id: string } }
  /** Модератор сбросил чьё-то имя: прежнее убираем и с открытых экранов. */
  | { type: 'player.renamed'; payload: { playerId: string; name: string } }
  /** Сбросили имя этому игроку: пора предложить ему выбрать другое. */
  | { type: 'name.removed'; payload: Record<string, never> }
  /** Сообщение в личном диалоге игрока с разработчиком: ответ или своё — из соседней вкладки. */
  | { type: 'contact.message'; payload: ContactMessagePayload }
  /** Только персоналу: в одном из диалогов что-то изменилось (`message` пуст — прочитано или разобрано). */
  | { type: 'contact.staff'; payload: { playerId: string; playerName?: string; message: ContactMessagePayload | null } }
  /**
   * Гильдия игрока изменилась: купили усиление (`boost`) или поменялся он сам — вступил, вышел,
   * исключён. Подробности — обычным запросом.
   */
  | { type: 'guild.changed'; payload: GuildChangedPayload }
  /** Объявление создали или сняли — баннер перечитывает список. */
  | { type: 'announcement.changed'; payload: { id: number } }
  /** Аккаунт заблокировали во время игры. То же событие шлёт сам поток на ответ 403. */
  | { type: 'account.banned'; payload: AccountBannedPayload }
  | { type: 'market.order.created'; payload: MarketOrderPayload }
  /** Случилось с делами игрока на сервере: сделка, заём, гильдия (server/notices.js). Записано и ждёт, даже если он не на связи. */
  | { type: 'player.notice'; payload: PlayerNoticePayload }
  | { type: 'admin.grant.applied'; payload: AdminGrantPayload }
  /**
   * «В очереди лежит начисление» — подсказка, а не доставка. Сама выдача забирается запросом
   * (utils/grantsApi.ts), поэтому потерянное событие ничего не ломает: игрок получит начисление
   * при следующей загрузке. Payload нужен только для мгновенной реакции UI.
   */
  | { type: 'admin.grant.pending'; payload: PendingGrantPayload }
  /**
   * Администратор изменил внешний вид тайлов (редактор карты). Событие несёт ВЕСЬ набор:
   * он мал (десятки записей), а пропущенное хаб не досылает — с частичным патчем клиент
   * разъехался бы с сервером до перезагрузки страницы.
   */
  | { type: 'tiles.updated'; payload: TileVisualsPayload };

export interface PlayerNoticePayload {
  id: string;
  tone: 'success' | 'info' | 'warning';
  title: string;
  message: string;
  /** Куда ведёт нажатие — GoalTarget; сервер его хранит, но не разбирает. */
  link?: GoalTarget;
  createdAt: number;
}

export interface GuildChangedPayload {
  boost?: { kind: GuildBoostKind; strength: number; buyerId: string };
}

export interface AccountBannedPayload {
  reason: string | null;
  /** До какого времени (ISO); null — бессрочно. */
  until: string | null;
  permanent: boolean;
}

export interface TileVisualsPayload {
  version: number;
  /** Какой сохранённый набор применён — по нему редактор помечает строку в истории. */
  appliedPresetId?: number | null;
  entries: Record<string, unknown>;
  /** Параметры игры (числа, цвета, тексты). Сервер до их появления поле не присылал. */
  tuning?: Record<string, unknown>;
}

export interface PendingGrantPayload {
  grantId: string;
  slotId: number | null;
  deltas: Record<string, string>;
}

export interface ContactMessagePayload {
  id: string;
  /** `character` — персонаж сети (docs/CHARACTERS_PLAN.md), `name` — его имя. */
  author: 'player' | 'staff' | 'character';
  name?: string;
  message: string;
  createdAt: number;
  /** Только в событии с ответом персонажа: он пишет ещё один. */
  answering?: boolean;
}

export interface ChatMessagePayload {
  id: string;
  channel: 'global' | 'guild';
  guildId?: string;
  playerId: string;
  playerName: string;
  message: string;
  createdAt: number;
}

/**
 * Админская выдача, применённая на сервере (bigplan.md, пункт 9).
 * Дельты приходят плоским словарём: `{'currency.credits': '500', 'resources.ore': '100'}`.
 */
export interface AdminGrantPayload {
  grantId: string;
  saveId: number;
  slotId: number | null;
  /**
   * Версия сохранения ПОСЛЕ патча (bigplan.md, пункт 30.3). Дельту мы применили у себя,
   * значит наше состояние снова совпадает с БД — двигаем свою версию, иначе следующее
   * автосохранение получило бы 409 на изменение, которое мы уже учли.
   */
  revision?: number | null;
  deltas: Record<string, string>;
  clamped: string[];
}

export interface MarketOrderPayload {
  id: string;
  playerName: string;
  type: 'buy' | 'sell';
  resource: string;
  /** Исходный объём заявки. */
  quantity: string;
  /**
   * Сколько по заявке ещё не исполнено. Часть могла уйти встречным ордерам прямо
   * при постановке; именно этот остаток и можно продать автору заявки.
   * Может отсутствовать, если сервер старее клиента (деплой раскатывается не мгновенно).
   */
  quantityRemaining?: string;
  pricePerUnit: string;
  createdAt: number;
}

type Handler = (event: ServerStreamEvent) => void;

/*
 * Backoff при разрывах. Первое переподключение — почти сразу (обрыв мог быть случайным),
 * дальше растём до минуты, чтобы упавший сервер не получил шторм реконнектов от всех клиентов.
 */
const RECONNECT_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000, 60_000];
/*
 * К паузе добавляется случайная доля (bigplan 70). Перезапуск сервера рвёт потоки у всех в один миг, и с одинаковой
 * паузой все вкладки в один миг и возвращались: сто игроков — это семьсот запросов разом, потому что каждая ещё
 * перечитывает пропущенное (catchUpAfterReconnect). Поэтому несколько лишних секунд ничего игроку не стоят.
 */
const RECONNECT_SPREAD_MS = 3_000;

/** Сколько ждать перед очередным переподключением; `attempt` — сколько попыток подряд уже не удалось. */
export const reconnectDelay = (attempt: number, random = Math.random()): number =>
  RECONNECT_DELAYS_MS[Math.min(attempt, RECONNECT_DELAYS_MS.length - 1)] + Math.round(random * RECONNECT_SPREAD_MS);

export interface StreamConnection {
  /** Закрыть поток и прекратить попытки переподключения. */
  close: () => void;
}

/**
 * Подключиться к серверному потоку событий.
 *
 * @param onEvent вызывается на каждое событие; исключение внутри обработчика не роняет поток.
 * @param onStatus необязательный колбэк для индикации связи в интерфейсе.
 */
export function connectServerStream(
  onEvent: Handler,
  onStatus?: (status: 'connecting' | 'open' | 'closed') => void,
): StreamConnection {
  let closed = false;
  let attempt = 0;
  let controller: AbortController | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const dispatch = (eventName: string, dataRaw: string) => {
    if (!eventName || !dataRaw) return;
    let payload: unknown;
    try {
      payload = JSON.parse(dataRaw);
    } catch {
      console.warn('[stream] не удалось разобрать data:', dataRaw.slice(0, 120));
      return;
    }
    try {
      onEvent({ type: eventName, payload } as ServerStreamEvent);
    } catch (e) {
      // Ошибка в обработчике одного события не должна убивать весь канал.
      console.error('[stream] обработчик события упал:', e);
    }
  };

  const run = async () => {
    if (closed) return;

    const token = getAuthToken();
    if (!token) {
      // Не авторизованы — нет смысла долбить сервер, ждём и проверяем снова.
      scheduleRetry();
      return;
    }

    onStatus?.('connecting');
    controller = new AbortController();

    try {
      const response = await fetch(`${API_URL}/api/stream`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });

      if (response.status === 403) {
        // Блокировку могли поставить, пока связи не было: событие о ней уже не придёт.
        const refusal = await response.json().catch(() => null);
        if (refusal?.error === 'ACCOUNT_BANNED') {
          dispatch('account.banned', JSON.stringify({
            reason: refusal.reason ?? null,
            until: refusal.until ?? null,
            permanent: refusal.permanent === true,
          }));
        }
      }
      if (!response.ok || !response.body) {
        // 401 — истёкшая сессия, 429 — слишком много вкладок. И то и то лечится ожиданием.
        throw new Error(`stream HTTP ${response.status}`);
      }

      // Успешное подключение обнуляет backoff: следующий разрыв снова начнётся с секунды.
      attempt = 0;
      onStatus?.('open');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;

        // stream: true — чанк может оборваться посередине UTF-8 символа.
        buffer += decoder.decode(value, { stream: true });

        // События разделены пустой строкой. \r\n на случай прокси, переписывающего переводы.
        let sep = buffer.search(/\r?\n\r?\n/);
        while (sep !== -1) {
          const chunk = buffer.slice(0, sep);
          buffer = buffer.slice(sep + (buffer[sep] === '\r' ? 4 : 2));

          let eventName = '';
          let data = '';
          for (const line of chunk.split(/\r?\n/)) {
            if (line.startsWith(':')) continue; // heartbeat-комментарий
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) data = line.slice(5).trim();
          }
          dispatch(eventName, data);

          sep = buffer.search(/\r?\n\r?\n/);
        }
      }

      // Поток закрыт сервером (рестарт, деплой) — переподключаемся.
      throw new Error('stream closed by server');
    } catch (e) {
      if (closed) return;
      // AbortError — это наш собственный close(), логировать нечего.
      if (!(e instanceof DOMException && e.name === 'AbortError')) {
        console.warn('[stream] разрыв, переподключение:', (e as Error)?.message ?? e);
      }
      onStatus?.('closed');
      scheduleRetry();
    }
  };

  const scheduleRetry = () => {
    if (closed) return;
    retryTimer = setTimeout(run, reconnectDelay(attempt));
    attempt += 1;
  };

  void run();

  return {
    close: () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      controller?.abort();
      onStatus?.('closed');
    },
  };
}
