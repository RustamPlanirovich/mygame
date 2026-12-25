/**
 * ПОДКЛЮЧЕНИЕ К SSE-КАНАЛУ И РАЗВОДКА СОБЫТИЙ ПО СТОРАМ (bigplan.md, пункт 24)
 *
 * Один хук на всё приложение: он держит единственное соединение и раскладывает события по
 * назначению. Именно поэтому канал сделан общим — иначе чат, чат гильдии и уведомления о
 * заказах открыли бы по соединению каждый (или, что было бы хуже, по своему setInterval).
 */

import { useEffect, useRef, useState } from 'react';
import { connectServerStream, type ContactMessagePayload, type GuildChangedPayload, type MarketOrderPayload } from '../utils/serverStream';
import { useChatStore } from '../features/chatStore';
import { countUnread, useContactStore } from '../features/contactStore';
import { useUiStore } from '../features/uiStore';
import { useGameStore } from '../features/gameStore';
import { useMarketAlertStore } from '../features/marketAlertStore';
import { canOpenSection } from '../core/systems/sectionAccess';
import { useTileVisualStore } from '../features/tileVisualStore';
import type { TileVisual } from '../core/tiles/tileVisual';
import type { TuningValue } from '../core/tuning/tuning';
import { useOwnNameStore } from '../features/ownNameStore';
import { useServerNoticeStore } from '../features/serverNoticeStore';
import { useMarketStore } from '../features/marketStore';
import { fetchPlayerNotices, receivePlayerNotice } from '../features/playerNotices';
import { rememberSaveRevision } from '../features/saveRevision';
import { resourceLabel } from '../core/i18n/label';
import { TRADE_LABEL } from '../core/constants/labels';
import { describeGrant, measureGrant, parseGrantDeltas } from '../core/systems/adminGrant';
import { GUILD_BOOST_INFO, guildBoostStrengthText } from '../core/systems/guildBoosts';
import { noteServerBuild } from '../utils/buildWatch';
import { noteConnection } from '../utils/connection';
import { notify } from '../utils/notifications';
import { getUserId } from '../utils/settingsApi';
import type { ResourceType, TradeResourceType } from '../core/gameTypes';

export type StreamStatus = 'connecting' | 'open' | 'closed';

/**
 * Минимальный запас ресурса, при котором предложение продать имеет смысл.
 * Ниже этого порога тост был бы шумом: продавать нечего.
 */
const MIN_STOCK_TO_OFFER = 1;

/**
 * Не чаще одной плашки о заказах в этот интервал.
 *
 * Было 20 секунд, и это оказалось слишком грубо: при проверке вдвоём игрок ставит заявки
 * подряд, а видит реакцию только на первую — то есть фича выглядит сломанной. От «стены
 * уведомлений» защищают более точные вещи: плашек на экране максимум три, дубли одной
 * заявки схлопываются (см. features/marketAlertStore.ts). Здесь остаётся только защита
 * от откровенного спама заявками.
 */
const ORDER_TOAST_COOLDOWN_MS = 5_000;

/**
 * Стоит ли показывать тост об этом заказе.
 *
 * Решает КЛИЕНТ, а не сервер: инвентарь игрока лежит в его сейве, сервер его не знает.
 * Правило простое — предложение интересно, если игрок может на него откликнуться:
 *  - кто-то ПОКУПАЕТ ресурс, который у игрока есть на складе -> можно продать;
 *  - кто-то ПРОДАЁТ ресурс -> просто информируем, но только если игрок этим ресурсом
 *    вообще занимается (он есть у него на складе), иначе это шум.
 */
export function shouldNotifyAboutOrder(
  order: MarketOrderPayload,
  stock: (resource: ResourceType) => number,
): boolean {
  const have = stock(order.resource as ResourceType);
  if (!Number.isFinite(have) || have < MIN_STOCK_TO_OFFER) return false;
  // Покупателю интереснее: у него можно сразу продать излишек.
  return order.type === 'buy';
}

/** Видит ли игрок чат прямо сейчас. Вкладка «Связь» занимает его место: общий канал под ней не виден. */
const isChatOpen = () => useUiStore.getState().section === 'chat' && !useContactStore.getState().visible;

/** Личный диалог и очередь персонала: при каждом подключении, иначе бейджа не было бы до открытия панели. */
async function loadContact(canModerate: boolean, isFirstConnect: boolean): Promise<void> {
  const contact = useContactStore.getState();
  await Promise.all([contact.load(), canModerate ? contact.loadThreads() : undefined]);
  const { messages, readId, visible } = useContactStore.getState();
  // Ответили, пока игрока не было: бейдж в меню легко пропустить.
  if (isFirstConnect && !visible && countUnread(messages, readId) > 0) notifyAnswer(messages.at(-1));
}

const CONTACT = { to: 'section', section: 'contact' } as const;

/**
 * Ответа ждут часами, а плашка гасла через шесть секунд и не нажималась (bigplan 77): висит, пока не прочли или не
 * закрыли, и ведёт прямо в диалог.
 */
const notifyAnswer = (last?: ContactMessagePayload) =>
  notify.info(`Вам ответил${last?.author === 'character' ? `и: ${last.name}` : ' разработчик'}`, 6_000, {
    link: CONTACT,
    action: 'Прочитать',
    sticky: true,
    log: true,
  });

/** Гильдия или состав её усилений изменились: панель и шаг игры берут их из одного ответа (подписка в marketStore). */
export async function applyGuildChange({ boost }: GuildChangedPayload): Promise<void> {
  const refreshed = useMarketStore.getState().refreshMyGuild();
  // Купивший видит результат в панели; вкладка старой сборки может не знать нового усиления.
  if (boost && boost.buyerId !== getUserId() && Object.hasOwn(GUILD_BOOST_INFO, boost.kind)) {
    const { title, effect } = GUILD_BOOST_INFO[boost.kind];
    notify.success(`Гильдия включила «${title}»: ${effect(guildBoostStrengthText(boost.strength))}`, 8000);
  }
  await refreshed;
}

/**
 * Догнать пропущенное за разрыв связи (аудит 12.2026, п. 97).
 *
 * Поток ничего не хранит и не досылает: всё, что случилось, пока связи не было, до этой вкладки
 * не доходило до перезагрузки страницы — сообщения чата, выдачи, правки баланса, объявления.
 * У каждого из них есть обычный запрос, его и повторяем.
 */
export function catchUpAfterReconnect(): void {
  const chat = useChatStore.getState();
  const catchUp = { isChatOpen: isChatOpen() };
  // Канал, который ещё не открывали, загрузится сам при открытии панели.
  if (chat.global.length > 0) void chat.loadGlobalHistory(catchUp);
  const guildId = useMarketStore.getState().myGuild?.id;
  if (guildId && chat.guild.length > 0) void chat.loadGuildHistory(guildId, catchUp);

  void useMarketStore.getState().refreshMyGuild();
  void useGameStore.getState().drainPendingGrants();
  void fetchPlayerNotices();
  useServerNoticeStore.getState().refreshAnnouncements();

  // Несохранённую правку администратора не трогаем: он смотрит на свой черновик, а не на сервер.
  const visuals = useTileVisualStore.getState();
  const untouched =
    (visuals.draft === null || visuals.draft === visuals.entries) &&
    (visuals.tuningDraft === null || visuals.tuningDraft === visuals.tuning);
  if (untouched) void visuals.reload();
}

/** За столько поток обычно подключается; дольше — между загрузкой данных и подпиской есть щель. */
const SLOW_FIRST_CONNECT_MS = 2_000;

/**
 * Нужно ли догонять при очередном «поток готов».
 *
 * Повторное подключение — всегда. Первое — только затянувшееся: чат, объявления и настройки
 * загружены при старте страницы, и всё, что случилось после этого, но до подписки, потеряно
 * точно так же, как при обрыве (аудит 12.2026, пп. 97, 98).
 */
export function shouldCatchUp(isReconnect: boolean, connectTookMs: number): boolean {
  return isReconnect || connectTookMs > SLOW_FIRST_CONNECT_MS;
}

export function useServerStream(): StreamStatus {
  const [status, setStatus] = useState<StreamStatus>('connecting');
  const lastOrderToastAtRef = useRef(0);
  const wasConnectedRef = useRef(false);

  useEffect(() => {
    const startedAt = Date.now();
    // Усиления гильдии нужны шагу игры сразу, а не когда игрок откроет биржу.
    void useMarketStore.getState().refreshMyGuild();
    const connection = connectServerStream(
      (event) => {
        switch (event.type) {
          case 'stream.ready':
            useChatStore.getState().setCanModerate(event.payload.canModerate === true);
            // Поток снова пускает — значит блокировку сняли.
            useServerNoticeStore.getState().setBan(null);
            noteServerBuild(event.payload.entry);
            void loadContact(event.payload.canModerate === true, !wasConnectedRef.current);
            if (shouldCatchUp(wasConnectedRef.current, Date.now() - startedAt)) catchUpAfterReconnect();
            wasConnectedRef.current = true;
            break;

          case 'account.banned':
            useServerNoticeStore.getState().setBan(event.payload);
            break;

          case 'guild.changed':
            void applyGuildChange(event.payload);
            break;

          case 'announcement.changed':
            useServerNoticeStore.getState().refreshAnnouncements();
            break;

          case 'contact.message': {
            const contact = useContactStore.getState();
            contact.receive(event.payload);
            if (event.payload.author !== 'player' && !contact.visible) notifyAnswer(event.payload);
            break;
          }

          case 'contact.staff': {
            const contact = useContactStore.getState();
            void contact.loadThreads();
            const { message, playerName } = event.payload;
            if (message?.author === 'player' && !contact.visible) {
              notify.info(`Вопрос от игрока ${playerName}: ${message.message.slice(0, 80)}`, 6_000, { link: CONTACT, action: 'Ответить' });
            }
            break;
          }

          case 'chat.deleted':
            useChatStore.getState().remove(event.payload.channel, event.payload.id);
            break;

          case 'player.renamed':
            useChatStore.getState().rename(event.payload.playerId, event.payload.name);
            break;

          case 'name.removed':
            // Полоса «выберите имя» появится сама: она читает этот же стор.
            void useOwnNameStore.getState().load();
            break;

          case 'chat.message': {
            // Панель чата открыта? Тогда не растим счётчик непрочитанных.
            useChatStore.getState().receive(event.payload, isChatOpen());
            break;
          }

          case 'tiles.updated': {
            /*
             * Администратор поменял внешний вид клеток (редактор тайлов). Применяем сразу:
             * ради этого правка и рассылается — карта у всех обновляется без перезагрузки.
             * Свой черновик редактора при этом сбрасывается: сервер только что сказал, как
             * теперь выглядит мир, и держать поверх него неотправленную правку — врать себе.
             */
            useTileVisualStore.getState().applyRemote({
              version: event.payload.version,
              appliedPresetId: event.payload.appliedPresetId ?? null,
              entries: event.payload.entries as Record<string, TileVisual>,
              // Параметры игры едут тем же событием; стор приводит их к виду параметров сам.
              tuning: (event.payload.tuning ?? {}) as Record<string, TuningValue>,
            });
            break;
          }

          case 'admin.grant.pending': {
            /*
             * Администратор начислил ресурсы игроку, который сейчас в игре (bigplan.md, пункт 9).
             * Само начисление лежит в очереди на сервере — здесь только повод её забрать.
             * Уведомление и применение делает drainPendingGrants: если это событие не дойдёт,
             * всё то же самое произойдёт при следующей загрузке.
             */
            void useGameStore.getState().drainPendingGrants();
            break;
          }

          case 'admin.grant.applied': {
            /*
             * Администратор выдал ресурсы (bigplan.md, пункт 9). Сервер уже записал патч
             * в сохранение; прибавляем ту же дельту к состоянию в памяти, иначе автосохранение
             * перезапишет патч — ровно это и означало «при выдаче ресурсы не сохраняются».
             */
            const parsed = parseGrantDeltas(event.payload.deltas);
            const stock = () => {
              const { currency, grid } = useGameStore.getState();
              return { currency, base: grid.buffers.base ?? {} };
            };
            const before = stock();
            const applied = useGameStore
              .getState()
              .applyAdminGrant(event.payload.grantId, event.payload.deltas);
            if (!applied) break;

            /*
             * Дельта учтена — значит наше состояние снова соответствует записи в БД.
             * Двигаем известную версию (bigplan.md, пункт 30.3), иначе ближайшее
             * автосохранение упёрлось бы в 409 из-за изменения, которое мы уже применили.
             */
            rememberSaveRevision(event.payload.saveId, event.payload.revision);

            // Говорим о том, что изменилось на самом деле, а не о том, что просил администратор.
            const outcome = measureGrant(parsed, before, stock());
            const summary = describeGrant(parsed, outcome, resourceLabel);
            const message = `Администратор: ${summary || 'ваши ресурсы проверены'}`;
            if (outcome.clamped.length > 0) notify.warning(message, 8000);
            else notify.success(message, 8000);
            break;
          }

          case 'player.notice':
            receivePlayerNotice(event.payload);
            break;

          case 'market.order.created': {
            /*
             * Кто-то выставил заявку на материал (bigplan.md, пункт 17). Показываем плашку
             * «проверьте, не продать ли ему» — кликабельную, она ведёт прямо в раздел биржи
             * (см. components/game/MarketOfferToast.tsx).
             */
            const now = Date.now();
            if (now - lastOrderToastAtRef.current < ORDER_TOAST_COOLDOWN_MS) break;
            // Биржи для игрока ещё нет — предлагать на ней продать нечего (bigplan 71).
            if (!canOpenSection(useGameStore.getState(), 'market')) break;

            const resources = useGameStore.getState().resources;
            const stock = (resource: ResourceType) => resources[resource]?.amount.toNumber() ?? 0;
            if (!shouldNotifyAboutOrder(event.payload, stock)) break;

            /*
             * Ресурс приходит строкой. Сервер его валидирует, но плашка ведёт в форму биржи,
             * где тип обязан быть торгуемым: неизвестный id выбрал бы в селекте пустоту.
             */
            const resource = event.payload.resource;
            if (!Object.prototype.hasOwnProperty.call(TRADE_LABEL, resource)) break;

            lastOrderToastAtRef.current = now;
            useMarketAlertStore.getState().push({
              id: event.payload.id,
              playerName: event.payload.playerName,
              resource: resource as TradeResourceType,
              // Остатка нет только если сервер старее клиента — тогда берём исходный объём.
              quantity: event.payload.quantityRemaining ?? event.payload.quantity,
              pricePerUnit: event.payload.pricePerUnit,
              stock: stock(resource as ResourceType),
            });
            break;
          }
        }
      },
      (next) => {
        setStatus(next);
        if (next !== 'connecting') noteConnection(next === 'open');
      },
    );

    return () => connection.close();
  }, []);

  return status;
}
