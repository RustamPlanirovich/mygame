/**
 * Zustand Store для глобальной торговой биржи
 * Фаза 1: Мультиплеерная торговля
 */

import { create } from 'zustand';
import type {
  MarketOrderDTO,
  MarketTradeDTO,
  MarketPricesDTO,
  OrderBookDTO,
  TraderProfileDTO,
  TradeGuildDTO,
  GuildBanDTO,
  GuildResponse,
  GuildRulesDTO,
  TradeResourceType,
  OrderType,
  VaultResource,
  VaultBalanceDTO,
  VaultWithdrawalDTO,
  VaultPendingResponse,
  VaultLedgerEntryDTO,
  DirectOfferDTO,
  CreateOfferRequest,
  TradedGoodDTO,
  PlayersTabId,
} from '../core/gameTypes.market';
import {
  VAULT_CREDITS,
  MARKET_CONSTANTS,
  calculateFeePercent,
} from '../core/gameTypes.market';
// Ради объявлений: параметры биржи должны стоять в «Редакторе игры», даже если форму ордера не открывали.
import '../core/constants/exchangeParams';
import * as api from '../utils/marketApi';
import type { PendingTransaction } from '../utils/marketApi';
import { useChatStore } from './chatStore';
import { serverErrorText } from '../core/i18n/serverError';
import { D } from '../core/math/format';
import { SANDBOX_DEPOSIT_REFUSED, isSandboxMap } from '../core/constants/maps';
import { FILE_RUN_DEPOSIT_REFUSED } from '../core/i18n/saveTexts';
import { borrowedDepositRefusal, borrowedGoodsRefusal } from '../core/systems/borrowedDeposit';
import {
  currentGuildBoosts, guildBoostsForMe, guildBoostStrength, nextGuildBoostChange, setGuildBoosts,
} from '../core/systems/guildBoosts';
import type { PricePointDTO } from '../core/gameTypes.market';
import { amountInText, orderEscrowRequirement, orderPlacedText, formatAmount } from './marketEscrow';
import { tradeResourceLabel } from '../core/i18n/label';
import {
  floorToDepositable, isKnownGameResource, legacyCreditedAt, parseAmountInput, readHeld, vaultName, withdrawRoom,
} from './vaultBridge';
import { bankFacts, registerVaultBridge } from './financeStore';
import { runVaultOp, useGameStore } from './gameStore';
import { newVaultOpId, saveProblemText, type VaultOp } from './savePolicy';
import { getSaveSession } from './saveRevision';
import type { VaultTransfer } from './saveWriter';

/** Пустой баланс: сервер не присылает нулевые строки, а UI должен что-то показать. */
const EMPTY_BALANCE = (resource: string): VaultBalanceDTO => ({
  resource,
  available: '0',
  locked: '0',
  total: '0',
  updatedAt: 0,
});

/** Ответ сервера -> карта балансов по ресурсу. */
function indexBalances(balances: VaultBalanceDTO[]): Record<string, VaultBalanceDTO> {
  const map: Record<string, VaultBalanceDTO> = {};
  for (const b of balances) map[b.resource] = b;
  return map;
}

/** Поправка к часам сервера: сроки гильдии показываем по часам игрока, а они бывают неверны. */
const clockShift = (serverNow?: number): number => (serverNow === undefined ? 0 : Date.now() - serverNow);

/** Всё, что говорит ответ «моя гильдия»: она сама, правила, а без неё — куда пока не вернуться. */
function ownGuildPatch({ guild, rules, bans = [], serverNow }: GuildResponse) {
  const shift = clockShift(serverNow);
  return {
    myGuild: guild ?? null,
    guildBans: bans.map((ban) => ({ ...ban, until: ban.until + shift })),
    ...(rules && { guildRules: rules }),
  };
}

/** Сообщение об ошибке из ответа сервера: пояснение для игрока, а код на экран не выходит (bigplan 73). */
function errorText(
  result: { error?: string; message?: string } | null | undefined,
  fallback: string,
): string {
  return serverErrorText(result, fallback);
}

// ==========================================
// ТИПЫ СТЕЙТА
// ==========================================

interface MarketState {
  // Состояние загрузки
  isLoading: boolean;
  error: string | null;
  
  // Ордера
  myOrders: MarketOrderDTO[];
  /** Свои заявки уже пришли: до этого «нет ни одной» было бы неправдой. */
  myOrdersLoaded: boolean;
  
  // Книга ордеров
  orderBook: OrderBookDTO | null;
  /** Товары, по которым сейчас есть заявки; null — ещё не спрашивали. */
  tradedGoods: TradedGoodDTO[] | null;
  selectedResource: TradeResourceType | null;
  
  // История сделок
  tradeHistory: MarketTradeDTO[];
  tradeHistoryTotal: number;
  
  // Цены
  prices: MarketPricesDTO[];
  
  // Трейдеры
  traderProfile: TraderProfileDTO | null;
  leaderboard: TraderProfileDTO[];
  leaderboardTotal: number;
  
  // Гильдии
  myGuild: TradeGuildDTO | null;
  guilds: TradeGuildDTO[];
  guildsTotal: number;
  selectedGuild: TradeGuildDTO | null;
  /** Что даёт гильдия и её уровни; null — сервер ещё не ответил. */
  guildRules: GuildRulesDTO | null;
  /** Гильдии, из которых игрока недавно исключили: туда пока не вернуться. */
  guildBans: GuildBanDTO[];
  
  // Pending транзакции
  pendingTransactions: PendingTransaction[];

  // ------------------------------------------------------------------
  // СЕЙФ БИРЖИ
  // Отдельные флаги загрузки/ошибки: сейф грузится независимо от книги
  // ордеров, и общий isLoading заставлял бы мигать обе панели сразу.
  // ------------------------------------------------------------------
  vaultCredits: VaultBalanceDTO;
  /** Только ненулевые ресурсы (сервер нулевые строки не присылает). */
  vaultBalances: Record<string, VaultBalanceDTO>;
  vaultLoadedAt: number;
  vaultLoading: boolean;
  vaultError: string | null;
  /** Идёт пополнение или вывод — на это время формы блокируются. */
  vaultBusy: boolean;
  vaultLedger: VaultLedgerEntryDTO[];
  vaultLedgerLoading: boolean;

  // Незавершённые выводы (сервер уже списал, игрок ещё не получил)
  pendingWithdrawals: VaultWithdrawalDTO[];
  withdrawalsLoading: boolean;
  withdrawalsError: string | null;

  // Прямые сделки с игроками
  offersPublic: DirectOfferDTO[];
  offersIncoming: DirectOfferDTO[];
  offersOutgoing: DirectOfferDTO[];
  offersLoading: boolean;
  offersError: string | null;
  /** id предложения, по которому сейчас идёт действие (принять/отклонить/отменить). */
  offerBusyId: string | null;

  /** Моя ставка комиссии в процентах: нужна, чтобы посчитать эскроу ДО отправки. */
  myFeePercent: number;
  /** Оборот, засчитанный для VIP. null — ещё не спрашивали. */
  myVipVolume: number | null;

  // UI состояние
  /** Вкладка «Игроков». */
  activeTab: PlayersTabId;
  orderFormType: OrderType;
  orderFormResource: TradeResourceType | null;
  orderFormQuantity: string;
  orderFormPrice: string;
  /**
   * Чем кончилась последняя заявка из формы; живёт, пока игрок не начал следующую. `bought` — купленное сразу: оно
   * легло в сейф, и забрать его на базу можно прямо из сообщения (bigplan 77).
   */
  orderPlaced: { text: string; bought: { resource: TradeResourceType; amount: string } | null } | null;
  /** Заявка отправляется. Не isLoading: тот поднимает и загрузка цен, и кнопка мигала «Отправляем…» сама собой. */
  orderSending: boolean;
}

interface MarketActions {
  // Загрузка данных
  fetchMyOrders: () => Promise<void>;
  fetchOrderBook: (resource: TradeResourceType) => Promise<void>;
  fetchTradedGoods: () => Promise<void>;
  fetchTradeHistory: () => Promise<void>;
  fetchPrices: () => Promise<void>;
  /** История цены ресурса для графика (Scens/19, этап 6); ключ — ресурс. */
  priceHistory: Record<string, PricePointDTO[]>;
  fetchPriceHistory: (resource: TradeResourceType, hours?: number) => Promise<void>;
  fetchLeaderboard: (sortBy?: 'volume' | 'trades') => Promise<void>;
  fetchTraderProfile: (playerId: string) => Promise<void>;
  
  // Ордера
  createOrder: () => Promise<boolean>;
  /** Забрать на базу то, что купила последняя заявка. */
  takeBought: () => Promise<VaultOpResult>;
  cancelOrder: (orderId: string) => Promise<boolean>;
  
  // Гильдии
  fetchMyGuild: () => Promise<void>;
  /** То же без полоски загрузки и текста ошибки: зовёт поток событий, а не игрок. */
  refreshMyGuild: () => Promise<void>;
  fetchGuilds: (search?: string) => Promise<void>;
  fetchGuild: (guildId: string) => Promise<void>;
  createGuild: (name: string, tag: string) => Promise<boolean>;
  joinGuild: (guildId: string) => Promise<boolean>;
  leaveGuild: () => Promise<boolean>;
  promoteMember: (targetPlayerId: string) => Promise<boolean>;
  demoteMember: (targetPlayerId: string) => Promise<boolean>;
  kickMember: (targetPlayerId: string) => Promise<boolean>;
  depositToTreasury: (amount: number) => Promise<boolean>;
  
  /**
   * Pending-транзакции: ТОЛЬКО ЧТЕНИЕ (bigplan.md, пункт 33). Расчёт делает сервер,
   * клиент этот список не применяет — обычно он пуст.
   */
  fetchPendingTransactions: () => Promise<PendingTransaction[]>;

  // Сейф биржи
  fetchVault: () => Promise<void>;
  fetchVaultLedger: (resource?: VaultResource) => Promise<void>;
  /** Пополнить сейф. Партия и сейф меняются одной транзакцией (см. vaultBridge). */
  depositToVault: (resource: VaultResource, amount: string) => Promise<VaultOpResult>;
  /** Вывести из сейфа и сразу начислить в игровое состояние. */
  withdrawFromVault: (resource: VaultResource, amount: string) => Promise<VaultOpResult>;
  /** Общая часть ввода, вывода и получения старых выводов. */
  runVaultTransfer: (op: VaultOp) => Promise<VaultOpResult>;
  fetchPendingWithdrawals: () => Promise<VaultPendingResponse | null>;
  /** Дочислить незавершённые выводы (восстановление после сбоя). */
  settlePendingWithdrawals: (options?: { auto?: boolean }) => Promise<{ settled: number; left: number | null }>;

  // Прямые сделки
  fetchOffers: () => Promise<void>;
  createDirectOffer: (request: CreateOfferRequest) => Promise<VaultOpResult>;
  acceptDirectOffer: (offerId: string) => Promise<VaultOpResult>;
  declineDirectOffer: (offerId: string) => Promise<VaultOpResult>;
  cancelDirectOffer: (offerId: string) => Promise<VaultOpResult>;

  /** Обновить свою ставку комиссии (нужна для расчёта эскроу в формах). */
  fetchMyFeePercent: () => Promise<void>;

  // UI
  setActiveTab: (tab: MarketState['activeTab']) => void;
  setSelectedResource: (resource: TradeResourceType | null) => void;
  setOrderFormType: (type: OrderType) => void;
  setOrderFormResource: (resource: TradeResourceType | null) => void;
  setOrderFormQuantity: (quantity: string) => void;
  setOrderFormPrice: (price: string) => void;
  /**
   * Подставить в форму строку книги ордеров — вместе с ресурсом. Раньше переносилась только
   * цена: выбрав в книге титан, игрок выставлял по его цене ордер на сталь (аудит 12.2026, п. 194).
   */
  fillOrderFormFromBook: (type: OrderType, price: string) => void;
  resetOrderForm: () => void;
  clearError: () => void;
}

type MarketStore = MarketState & MarketActions;

/**
 * Результат операции с сейфом. Компоненты показывают message рядом с формой,
 * поэтому текст всегда человеческий и на русском.
 */
export interface VaultOpResult {
  ok: boolean;
  message?: string;
  /** Предупреждение при успехе. */
  warning?: string;
  /** Не отказ, а неизвестность: сервер не ответил, исход выяснится сам. */
  pending?: boolean;
}

type OpOutcome = Exclude<VaultTransfer, { state: 'applied' }>;

/** Почему операция не прошла — или что исход пока неизвестен. */
function vaultProblemText(outcome: OpOutcome): string {
  if (outcome.state === 'pending') {
    return 'Сервер пока не ответил, прошла ли операция. Игра узнает это сама, когда вернётся связь. Повторять не нужно.';
  }
  switch (outcome.error) {
    case 'NOT_ENOUGH_IN_GAME':
      return 'В игре столько уже нет.';
    case 'VAULT_OP_LOST':
      return 'Связь прервалась, операция не прошла. Ничего не изменилось, попробуйте ещё раз.';
    case 'VAULT_UNSUPPORTED':
      return 'Сервер обновляется, сейф временно недоступен. Ничего не изменилось, попробуйте через пару минут.';
    default:
      return outcome.message ?? saveProblemText(outcome.error);
  }
}

/** Про выводы, которые некому забрать самим, говорим один раз за вход, а не каждые 10 секунд. */
let askedWhichGame = false;

// ==========================================
// СОЗДАНИЕ СТОРА
// ==========================================

export const useMarketStore = create<MarketStore>((set, get) => ({
  // Начальное состояние
  isLoading: false,
  error: null,
  
  myOrders: [],
  myOrdersLoaded: false,
  
  orderBook: null,
  tradedGoods: null,
  selectedResource: null,
  
  tradeHistory: [],
  tradeHistoryTotal: 0,
  
  prices: [],
  priceHistory: {},
  
  traderProfile: null,
  leaderboard: [],
  leaderboardTotal: 0,
  
  myGuild: null,
  guilds: [],
  guildsTotal: 0,
  selectedGuild: null,
  guildRules: null,
  guildBans: [],
  
  pendingTransactions: [],

  vaultCredits: EMPTY_BALANCE(VAULT_CREDITS),
  vaultBalances: {},
  vaultLoadedAt: 0,
  vaultLoading: false,
  vaultError: null,
  vaultBusy: false,
  vaultLedger: [],
  vaultLedgerLoading: false,

  pendingWithdrawals: [],
  withdrawalsLoading: false,
  withdrawalsError: null,

  offersPublic: [],
  offersIncoming: [],
  offersOutgoing: [],
  offersLoading: false,
  offersError: null,
  offerBusyId: null,

  myFeePercent: MARKET_CONSTANTS.BASE_FEE_PERCENT,
  myVipVolume: null,

  activeTab: 'orders',
  orderFormType: 'buy',
  orderFormResource: null,
  orderFormQuantity: '',
  orderFormPrice: '',
  orderPlaced: null,
  orderSending: false,

  // ==========================================
  // ЗАГРУЗКА ДАННЫХ
  // ==========================================
  
  /*
   * Свои заявки, книга и сводка перечитываются сами, пока открыта вкладка. Общие `isLoading` и `error` они не трогают:
   * раз в десять секунд полоска мигала, кнопка писала «Отправляем…», а прочитанная ошибка стиралась (bigplan 77).
   * Первая загрузка не удалась — говорим; дальше на экране остаётся прежнее, а следующий опрос через секунды.
   */
  fetchMyOrders: async () => {
    try {
      const result = await api.getMyOrders();
      if (result.ok) set({ myOrders: result.orders, myOrdersLoaded: true });
      else if (!get().myOrdersLoaded) set({ error: errorText(result, 'Не удалось загрузить ваши заявки') });
    } catch (e) {
      if (!get().myOrdersLoaded) set({ error: String(e) });
    }
  },
  
  fetchOrderBook: async (resource) => {
    set({ selectedResource: resource });
    const shown = () => get().orderBook?.resource === resource;
    // Пока ждали ответ, могли выбрать другой товар: его книгу прежним ответом не затираем.
    const current = () => get().selectedResource === resource;
    try {
      const result = await api.getOrderBook(resource);
      if (!current()) return;
      if (result.ok) set({ orderBook: result.orderBook });
      else if (!shown()) set({ error: errorText(result, 'Не удалось загрузить заявки игроков') });
    } catch (e) {
      if (current() && !shown()) set({ error: String(e) });
    }
  },

  fetchTradedGoods: async () => {
    try {
      const result = await api.getTradedGoods();
      if (result.ok) set({ tradedGoods: result.resources ?? [] });
    } catch {
      // Связи нет — об этом скажет книга заявок рядом; сводка останется прежней.
    }
  },
  
  fetchTradeHistory: async () => {
    set({ isLoading: true, error: null });
    try {
      const result = await api.getTradeHistory();
      if (result.ok) {
        set({ tradeHistory: result.trades, tradeHistoryTotal: result.total });
      } else {
        set({ error: errorText(result, 'Ошибка загрузки истории') });
      }
    } catch (e) {
      set({ error: String(e) });
    } finally {
      set({ isLoading: false });
    }
  },
  
  fetchPriceHistory: async (resource, hours = 24) => {
    // Без isLoading: график живёт внутри списка цен, и общий спиннер прятал бы таблицу.
    try {
      const result = await api.getPriceHistory(resource, hours);
      if (result.ok && result.points) {
        set((s) => ({ priceHistory: { ...s.priceHistory, [resource]: result.points! } }));
      }
    } catch (e) {
      set({ error: String(e) });
    }
  },

  fetchPrices: async () => {
    set({ isLoading: true, error: null });
    try {
      const result = await api.getMarketPrices();
      if (result.ok) {
        set({ prices: result.prices });
      } else {
        set({ error: errorText(result, 'Ошибка загрузки цен') });
      }
    } catch (e) {
      set({ error: String(e) });
    } finally {
      set({ isLoading: false });
    }
  },
  
  fetchLeaderboard: async (sortBy = 'volume') => {
    set({ isLoading: true, error: null });
    try {
      const result = await api.getTraderLeaderboard(50, 0, sortBy);
      if (result.ok) {
        set({ leaderboard: result.traders, leaderboardTotal: result.total });
      } else {
        set({ error: errorText(result, 'Ошибка загрузки лидерборда') });
      }
    } catch (e) {
      set({ error: String(e) });
    } finally {
      set({ isLoading: false });
    }
  },
  
  fetchTraderProfile: async (playerId) => {
    set({ isLoading: true, error: null });
    try {
      const result = await api.getTraderProfile(playerId);
      if (result.ok) {
        set({ traderProfile: result.trader });
      } else {
        set({ error: errorText(result, 'Ошибка загрузки профиля') });
      }
    } catch (e) {
      set({ error: String(e) });
    } finally {
      set({ isLoading: false });
    }
  },
  
  // ==========================================
  // ОРДЕРА
  // ==========================================
  
  createOrder: async () => {
    const { orderFormType, orderFormResource, orderFormQuantity, orderFormPrice } = get();

    if (!orderFormResource) {
      set({ error: 'Выберите ресурс' });
      return false;
    }

    const parsedQuantity = parseAmountInput(orderFormQuantity);
    if ('error' in parsedQuantity) {
      set({ error: `Количество: ${parsedQuantity.error}` });
      return false;
    }
    if (D(parsedQuantity.amount).lt(MARKET_CONSTANTS.MIN_ORDER_QUANTITY)) {
      set({ error: `Минимальное количество: ${MARKET_CONSTANTS.MIN_ORDER_QUANTITY}` });
      return false;
    }

    const parsedPrice = parseAmountInput(orderFormPrice);
    if ('error' in parsedPrice) {
      set({ error: `Цена: ${parsedPrice.error}` });
      return false;
    }

    set({ orderSending: true, error: null, orderPlaced: null });
    try {
      /*
       * ЭСКРОУ ПРОВЕРЯЕТСЯ ДО ОТПРАВКИ.
       * Сервер всё равно откажет (INSUFFICIENT_VAULT_BALANCE), но узнавать об этом
       * после нажатия кнопки — плохо: игрок не понимает, что торговать можно только
       * тем, что внесено в сейф. Сейф перечитывается свежим запросом: по устаревшему
       * снимку легко заблокировать ордер, который сервер бы принял.
       */
      await get().fetchVault();
      const requirement = orderEscrowRequirement(
        orderFormType,
        orderFormResource,
        parsedQuantity.amount,
        parsedPrice.amount,
        get().myFeePercent,
      );
      const balance =
        requirement.resource === VAULT_CREDITS
          ? get().vaultCredits
          : get().vaultBalances[requirement.resource] ?? EMPTY_BALANCE(requirement.resource);

      if (D(balance.available).lt(requirement.required)) {
        set({
          error:
            requirement.resource === VAULT_CREDITS
              ? `В сейфе биржи недостаточно кредитов: нужно ${formatAmount(requirement.required)} ` +
                `(включая комиссию ${formatAmount(requirement.fee)}), свободно ${formatAmount(balance.available)}. ` +
                'Пополните его кнопкой «Внести в сейф».'
              : `В сейфе биржи недостаточно ресурса: нужно ${formatAmount(requirement.required)}, ` +
                `свободно ${formatAmount(balance.available)}. Внесите его во вкладке «Сейф».`,
        });
        return false;
      }

      const result = await api.createOrder({
        type: orderFormType,
        resource: orderFormResource,
        quantity: parsedQuantity.amount,
        pricePerUnit: parsedPrice.amount,
      });

      if (result.ok) {
        // Сервер прислал ставку комиссии, зафиксированную в ордере — она
        // авторитетнее той, что мы вывели из профиля трейдера.
        const serverFee = result.order?.feePercent;
        if (serverFee && Number.isFinite(parseFloat(serverFee))) {
          set({ myFeePercent: parseFloat(serverFee) });
        }
        // Обновляем списки
        get().fetchMyOrders();
        get().fetchTradedGoods();
        if (get().selectedResource === orderFormResource) {
          get().fetchOrderBook(orderFormResource);
        }
        // Эскроу ушло в locked, а исполнение уже зачислено в сейф.
        get().fetchVault();
        // Чистим только количество: сброс всей формы превращал «Продать» в «Купить» и терял ресурс (bigplan 73).
        const sent = { type: orderFormType, quantity: parsedQuantity.amount, pricePerUnit: parsedPrice.amount };
        const placed = { ...sent, ...result.order };
        const filled = placed.quantityFilled ?? '0';
        set({
          orderFormQuantity: '',
          orderPlaced: {
            text: orderPlacedText(placed, tradeResourceLabel(orderFormResource)),
            bought: placed.type === 'buy' && D(filled).gt(0) ? { resource: orderFormResource, amount: filled } : null,
          },
        });
        return true;
      } else {
        set({ error: errorText(result, 'Не удалось выставить заявку') });
        return false;
      }
    } catch (e) {
      set({ error: String(e) });
      return false;
    } finally {
      set({ orderSending: false });
    }
  },

  takeBought: async () => {
    const bought = get().orderPlaced?.bought;
    if (!bought) return { ok: false, message: 'Забирать нечего.' };
    const result = await get().withdrawFromVault(bought.resource, bought.amount);
    // Не влезло на склад — остаток ждёт в сейфе, и второй раз отсюда его не забирают: в сообщении стояла бы не та сумма.
    if (result.ok) {
      set({
        orderPlaced: {
          text: result.warning ?? `На складе базы: ${tradeResourceLabel(bought.resource)}, ${amountInText(bought.amount)}.`,
          bought: null,
        },
      });
    }
    return result;
  },
  
  cancelOrder: async (orderId) => {
    set({ isLoading: true, error: null });
    try {
      const result = await api.cancelOrder(orderId);
      if (result.ok) {
        get().fetchMyOrders();
        get().fetchTradedGoods();
        // Неисполненный остаток эскроу вернулся locked -> available.
        get().fetchVault();
        return true;
      } else {
        set({ error: errorText(result, 'Не удалось отменить заявку') });
        return false;
      }
    } catch (e) {
      set({ error: String(e) });
      return false;
    } finally {
      set({ isLoading: false });
    }
  },
  
  // ==========================================
  // ГИЛЬДИИ
  // ==========================================
  
  fetchMyGuild: async () => {
    set({ isLoading: true, error: null });
    try {
      const result = await api.getMyGuild();
      if (result.ok) {
        set(ownGuildPatch(result));
      } else {
        set({ error: errorText(result, 'Ошибка загрузки гильдии') });
      }
    } catch (e) {
      set({ error: String(e) });
    } finally {
      set({ isLoading: false });
    }
  },
  
  refreshMyGuild: async () => {
    try {
      const result = await api.getMyGuild();
      if (result.ok) set(ownGuildPatch(result));
    } catch {
      // Связи нет: действующие усиления кончатся в свой срок сами, а список догрузит переподключение.
    }
  },

  fetchGuilds: async (search) => {
    set({ isLoading: true, error: null });
    try {
      const result = await api.getGuilds(50, 0, search);
      if (result.ok) {
        const shift = clockShift(result.serverNow);
        const guilds = result.guilds.map((guild) => ({
          ...guild,
          liveBoosts: guild.liveBoosts?.map((boost) => ({ ...boost, endsAt: boost.endsAt + shift })),
        }));
        set({ guilds, guildsTotal: result.total, ...(result.rules && { guildRules: result.rules }) });
      } else {
        set({ error: errorText(result, 'Ошибка загрузки гильдий') });
      }
    } catch (e) {
      set({ error: String(e) });
    } finally {
      set({ isLoading: false });
    }
  },
  
  fetchGuild: async (guildId) => {
    set({ isLoading: true, error: null });
    try {
      const result = await api.getGuild(guildId);
      if (result.ok && result.guild) {
        set({ selectedGuild: result.guild });
      } else {
        set({ error: errorText(result, 'Ошибка загрузки гильдии') });
      }
    } catch (e) {
      set({ error: String(e) });
    } finally {
      set({ isLoading: false });
    }
  },
  
  createGuild: async (name, tag) => {
    set({ isLoading: true, error: null });
    try {
      const result = await api.createGuild(name, tag);
      if (result.ok) {
        get().fetchMyGuild();
        return true;
      } else {
        set({ error: errorText(result, 'Ошибка создания гильдии') });
        return false;
      }
    } catch (e) {
      set({ error: String(e) });
      return false;
    } finally {
      set({ isLoading: false });
    }
  },
  
  joinGuild: async (guildId) => {
    set({ isLoading: true, error: null });
    try {
      const result = await api.joinGuild(guildId);
      if (result.ok) {
        get().fetchMyGuild();
        return true;
      } else {
        set({ error: errorText(result, 'Ошибка вступления в гильдию') });
        return false;
      }
    } catch (e) {
      set({ error: String(e) });
      return false;
    } finally {
      set({ isLoading: false });
    }
  },
  
  leaveGuild: async () => {
    const { myGuild } = get();
    if (!myGuild) return false;
    
    set({ isLoading: true, error: null });
    try {
      const result = await api.leaveGuild(myGuild.id);
      if (result.ok) {
        set({ myGuild: null });
        return true;
      } else {
        set({ error: errorText(result, 'Ошибка выхода из гильдии') });
        return false;
      }
    } catch (e) {
      set({ error: String(e) });
      return false;
    } finally {
      set({ isLoading: false });
    }
  },
  
  promoteMember: async (targetPlayerId) => {
    const { myGuild } = get();
    if (!myGuild) return false;
    
    set({ isLoading: true, error: null });
    try {
      const result = await api.promoteMember(myGuild.id, targetPlayerId);
      if (result.ok) {
        get().fetchGuild(myGuild.id);
        return true;
      } else {
        set({ error: errorText(result, 'Ошибка повышения') });
        return false;
      }
    } catch (e) {
      set({ error: String(e) });
      return false;
    } finally {
      set({ isLoading: false });
    }
  },
  
  demoteMember: async (targetPlayerId) => {
    const { myGuild } = get();
    if (!myGuild) return false;
    
    set({ isLoading: true, error: null });
    try {
      const result = await api.demoteMember(myGuild.id, targetPlayerId);
      if (result.ok) {
        get().fetchGuild(myGuild.id);
        return true;
      } else {
        set({ error: errorText(result, 'Ошибка понижения') });
        return false;
      }
    } catch (e) {
      set({ error: String(e) });
      return false;
    } finally {
      set({ isLoading: false });
    }
  },
  
  kickMember: async (targetPlayerId) => {
    const { myGuild } = get();
    if (!myGuild) return false;
    
    set({ isLoading: true, error: null });
    try {
      const result = await api.kickMember(myGuild.id, targetPlayerId);
      if (result.ok) {
        get().fetchGuild(myGuild.id);
        return true;
      } else {
        set({ error: errorText(result, 'Ошибка исключения') });
        return false;
      }
    } catch (e) {
      set({ error: String(e) });
      return false;
    } finally {
      set({ isLoading: false });
    }
  },
  
  depositToTreasury: async (amount) => {
    const { myGuild } = get();
    if (!myGuild) return false;
    
    set({ isLoading: true, error: null });
    try {
      const result = await api.depositToTreasury(myGuild.id, amount);
      if (result.ok) {
        get().fetchMyGuild();
        return true;
      } else {
        set({ error: errorText(result, 'Ошибка взноса') });
        return false;
      }
    } catch (e) {
      set({ error: String(e) });
      return false;
    } finally {
      set({ isLoading: false });
    }
  },
  
  // ==========================================
  // PENDING ТРАНЗАКЦИИ
  // ==========================================
  
  fetchPendingTransactions: async () => {
    try {
      const result = await api.getPendingTransactions();
      if (result.ok) {
        set({ pendingTransactions: result.transactions });
        return result.transactions;
      }
      return [];
    } catch (e) {
      console.error('Error fetching pending transactions:', e);
      return [];
    }
  },
  

  // ==========================================
  // СЕЙФ БИРЖИ
  // ==========================================

  fetchVault: async () => {
    set({ vaultLoading: true, vaultError: null });
    try {
      const result = await api.getVault();
      if (result.ok) {
        set({
          vaultCredits: result.credits ?? EMPTY_BALANCE(VAULT_CREDITS),
          vaultBalances: indexBalances(result.balances ?? []),
          vaultLoadedAt: Date.now(),
        });
      } else {
        set({ vaultError: errorText(result, 'Не удалось загрузить сейф биржи') });
      }
    } catch (e) {
      set({ vaultError: String(e) });
    } finally {
      set({ vaultLoading: false });
    }
  },

  fetchVaultLedger: async (resource) => {
    set({ vaultLedgerLoading: true });
    try {
      const result = await api.getVaultLedger(50, resource);
      if (result.ok) {
        set({ vaultLedger: result.entries ?? [] });
      } else {
        set({ vaultError: errorText(result, 'Не удалось загрузить журнал сейфа') });
      }
    } catch (e) {
      set({ vaultError: String(e) });
    } finally {
      set({ vaultLedgerLoading: false });
    }
  },

  depositToVault: async (resource, amount) => {
    // Выпуск ×10 «Творческого режима» на общую биржу не уходит (аудит 12.2026, п. 68). Вывод открыт.
    if (isSandboxMap(useGameStore.getState().maps.currentMapId)) return { ok: false, message: SANDBOX_DEPOSIT_REFUSED };
    // Партия из файла другой игры: последнее слово за сервером, здесь — чтобы ответить словами сразу (bigplan 77).
    if (getSaveSession().fileRun) return { ok: false, message: FILE_RUN_DEPOSIT_REFUSED };
    const parsed = parseAmountInput(amount);
    if ('error' in parsed) return { ok: false, message: parsed.error };
    if (!isKnownGameResource(resource)) {
      return { ok: false, message: 'Этот ресурс не найден в вашем игровом состоянии.' };
    }
    const held = readHeld(resource);
    if (held.lt(D(parsed.amount))) {
      return {
        ok: false,
        message: `На базе только ${formatAmount(held)} — внести ${formatAmount(parsed.amount)} нельзя.`,
      };
    }
    const { debt } = bankFacts();
    const borrowed =
      resource === VAULT_CREDITS
        ? borrowedDepositRefusal(held, debt, D(parsed.amount))
        : borrowedGoodsRefusal(readHeld(VAULT_CREDITS), debt);
    if (borrowed) return { ok: false, message: borrowed };
    return get().runVaultTransfer({ id: newVaultOpId(), kind: 'deposit', resource, amount: parsed.amount });
  },

  withdrawFromVault: async (resource, amount) => {
    const parsed = parseAmountInput(amount);
    if ('error' in parsed) return { ok: false, message: parsed.error };
    if (!isKnownGameResource(resource)) {
      return { ok: false, message: 'Этот ресурс не найден в вашем игровом состоянии — начислять его некуда.' };
    }
    /*
     * Выводим, сколько влезет на склад, остальное остаётся в сейфе. Раньше начислялось всё, и лишнее
     * сгорало на ближайшем шаге: из сейфа ушло, на склад не попало (аудит 12.2026, п. 206).
     */
    const room = withdrawRoom(resource);
    const fits = room === null || room.gte(parsed.amount) ? parsed.amount : floorToDepositable(room);
    const name = vaultName(resource);
    if (D(fits).lte(0)) {
      return { ok: false, message: `Склад «${name}» заполнен. Ресурс остался в сейфе — освободите место и повторите.` };
    }
    const result = await get().runVaultTransfer({ id: newVaultOpId(), kind: 'withdraw', resource, amount: fits });
    if (!result.ok || fits === parsed.amount) return result;
    const left = D(parsed.amount).sub(fits);
    return {
      ok: true,
      warning: `На склад базы: ${name}, ${formatAmount(fits)}. Ещё ${formatAmount(left)} осталось в сейфе: на складе нет места.`,
    };
  },

  runVaultTransfer: async (op) => {
    if (get().vaultBusy) return { ok: false, message: 'Операция с сейфом уже выполняется.' };
    set({ vaultBusy: true, vaultError: null });
    try {
      const outcome = await runVaultOp(op);
      await get().fetchVault();
      void get().fetchVaultLedger();
      if (outcome.state === 'applied') return { ok: true };
      return { ok: false, pending: outcome.state === 'pending', message: vaultProblemText(outcome) };
    } finally {
      set({ vaultBusy: false });
    }
  },

  fetchPendingWithdrawals: async () => {
    set({ withdrawalsLoading: true, withdrawalsError: null });
    try {
      const result = await api.getPendingWithdrawals(getSaveSession().slotId);
      if (result.ok) {
        set({ pendingWithdrawals: result.withdrawals ?? [] });
        return result;
      }
      set({ withdrawalsError: errorText(result, 'Не удалось загрузить незавершённые выводы') });
      return null;
    } catch (e) {
      set({ withdrawalsError: String(e) });
      return null;
    } finally {
      set({ withdrawalsLoading: false });
    }
  },

  /**
   * Выводы, начатые клиентом до 12.2026: из сейфа списаны, а дошло ли начисление до сейва, знал только
   * тот клиент. Новые выводы сюда не попадают.
   *
   * Он ставил отметку при начислении, а сохранял позже, поэтому смотрим на оба времени. Сейв записан
   * после отметки — ресурс в нём уже есть, осталось закрыть заявку. Отметки нет или сейв старше неё —
   * получаем вывод обычной операцией вместе с записью партии.
   *
   * Слота в заявке нет. Если игр несколько, сами не выбираем: раньше вывод доставался той, что
   * откроют первой (п. 35). `auto` — фоновая проверка, без него — игрок нажал «Забрать» в этой игре.
   */
  settlePendingWithdrawals: async ({ auto = false } = {}) => {
    const pending = await get().fetchPendingWithdrawals();
    if (!pending) return { settled: 0, left: null };
    const withdrawals = pending.withdrawals ?? [];
    if (withdrawals.length === 0) return { settled: 0, left: 0 };

    const savedAt = Math.max(getSaveSession().baseWrittenAt, pending.otherSavedAt ?? 0);
    const manyGames = (pending.slots ?? 1) > 1;
    let settled = 0;
    let unclaimed = 0;
    for (const { id, resource, amount } of withdrawals) {
      const creditedAt = legacyCreditedAt(id);
      if (creditedAt !== null && creditedAt <= savedAt) {
        const confirmed = await api.confirmWithdrawal(id).catch(() => null);
        if (confirmed?.ok) settled += 1;
      } else if (auto && manyGames) {
        unclaimed += 1;
      } else if (isKnownGameResource(resource as VaultResource)) {
        const claim: VaultOp = { id, kind: 'claim', resource: resource as VaultResource, amount };
        if ((await get().runVaultTransfer(claim)).ok) settled += 1;
      }
    }
    if (unclaimed > 0 && !askedWhichGame) {
      askedWhichGame = true;
      useGameStore.getState().addNotification({
        type: 'info',
        title: 'Есть незавершённые выводы из сейфа',
        message: 'Откройте игру, в которую их забрать, и нажмите «Забрать»: «Рынок» → «Игроки» → «Сейф».',
      });
    }
    const left = settled > 0 ? await get().fetchPendingWithdrawals() : pending;
    return { settled, left: left?.withdrawals?.length ?? null };
  },

  // ==========================================
  // ПРЯМЫЕ СДЕЛКИ С ИГРОКАМИ
  // ==========================================

  fetchOffers: async () => {
    set({ offersLoading: true, offersError: null });
    try {
      const [open, mine] = await Promise.all([api.getOffers(), api.getMyOffers()]);

      if (open.ok) {
        // Свои публичные предложения приходят и здесь — в «Доступные» им не место.
        set({ offersPublic: (open.offers ?? []).filter((o) => !o.isMine) });
      } else {
        set({ offersError: errorText(open, 'Не удалось загрузить предложения') });
      }

      if (mine.ok) {
        set({
          offersIncoming: mine.incoming ?? [],
          offersOutgoing: mine.outgoing ?? [],
        });
      } else {
        set({ offersError: errorText(mine, 'Не удалось загрузить ваши предложения') });
      }
    } catch (e) {
      set({ offersError: String(e) });
    } finally {
      set({ offersLoading: false });
    }
  },

  createDirectOffer: async (request) => {
    set({ offersLoading: true, offersError: null });
    try {
      const result = await api.createOffer(request);
      if (!result.ok) {
        const detail =
          result.required && result.available
            ? ` Нужно ${formatAmount(result.required)}, свободно ${formatAmount(result.available)}.`
            : '';
        const message = `${errorText(result, 'Не удалось создать предложение')}${detail}`;
        set({ offersError: message });
        return { ok: false, message };
      }
      await get().fetchOffers();
      // Товар ушёл в эскроу: available уменьшился, locked вырос.
      // Ждём обновления сейфа: вызвавший код (и UI) должен увидеть новый locked
      // сразу после успеха, а не через один кадр.
      await get().fetchVault();
      return { ok: true };
    } catch (e) {
      set({ offersError: String(e) });
      return { ok: false, message: String(e) };
    } finally {
      set({ offersLoading: false });
    }
  },

  acceptDirectOffer: async (offerId) => {
    set({ offerBusyId: offerId, offersError: null });
    try {
      const result = await api.acceptOffer(offerId);
      if (!result.ok) {
        const detail =
          result.required && result.available
            ? ` Нужно ${formatAmount(result.required)}, свободно ${formatAmount(result.available)}.`
            : '';
        const message = `${errorText(result, 'Не удалось принять предложение')}${detail}`;
        set({ offersError: message });
        return { ok: false, message };
      }
      await get().fetchOffers();
      await get().fetchVault();
      get().fetchVaultLedger();
      // Обмен произошёл ВНУТРИ сейфа: на базу товар попадёт только после вывода — об этом говорит панель, со ссылкой.
      return { ok: true };
    } catch (e) {
      set({ offersError: String(e) });
      return { ok: false, message: String(e) };
    } finally {
      set({ offerBusyId: null });
    }
  },

  declineDirectOffer: async (offerId) => {
    set({ offerBusyId: offerId, offersError: null });
    try {
      const result = await api.declineOffer(offerId);
      if (!result.ok) {
        const message = errorText(result, 'Не удалось отклонить предложение');
        set({ offersError: message });
        return { ok: false, message };
      }
      await get().fetchOffers();
      return { ok: true };
    } catch (e) {
      set({ offersError: String(e) });
      return { ok: false, message: String(e) };
    } finally {
      set({ offerBusyId: null });
    }
  },

  cancelDirectOffer: async (offerId) => {
    set({ offerBusyId: offerId, offersError: null });
    try {
      const result = await api.cancelOffer(offerId);
      if (!result.ok) {
        const message = errorText(result, 'Не удалось отменить предложение');
        set({ offersError: message });
        return { ok: false, message };
      }
      await get().fetchOffers();
      // Эскроу вернулось в available.
      await get().fetchVault();
      return { ok: true };
    } catch (e) {
      set({ offersError: String(e) });
      return { ok: false, message: String(e) };
    } finally {
      set({ offerBusyId: null });
    }
  },

  fetchMyFeePercent: async () => {
    const playerId = getSaveSession().userId;
    if (playerId === null) return;
    try {
      const result = await api.getTraderProfile(String(playerId));
      if (!result.ok || !result.trader) return; // новичок ещё не торговал — остаётся базовая ставка
      // Сервер прежней сборки присылает только общий оборот — тогда по нему он ставку и считает.
      const volume = parseFloat(result.trader.vipVolume ?? result.trader.totalVolume) || 0;
      const discount = guildBoostStrength(currentGuildBoosts(), 'fee', Date.now());
      set({ myFeePercent: calculateFeePercent(volume, !!result.trader.guildId, discount), myVipVolume: volume });
    } catch {
      // Ставка нужна только для предварительной оценки эскроу — молча оставляем базовую.
    }
  },

  // ==========================================
  // UI
  // ==========================================
  
  setActiveTab: (tab) => set({ activeTab: tab }),
  
  setSelectedResource: (resource) => {
    set({ selectedResource: resource });
    if (resource) {
      get().fetchOrderBook(resource);
    }
  },
  
  setOrderFormType: (type) => set({ orderFormType: type, orderPlaced: null }),
  setOrderFormResource: (resource) => set({ orderFormResource: resource, orderPlaced: null }),
  setOrderFormQuantity: (quantity) => set({ orderFormQuantity: quantity, orderPlaced: null }),
  setOrderFormPrice: (price) => set({ orderFormPrice: price }),
  fillOrderFormFromBook: (type, price) => set((state) => {
    // Ресурс берём у самой книги: пока грузится новая, на экране ещё цены прежнего.
    const resource = state.orderBook?.resource ?? state.selectedResource;
    return { orderFormType: type, orderFormPrice: price, ...(resource ? { orderFormResource: resource } : {}) };
  }),
  
  resetOrderForm: () => set({
    orderFormType: 'buy',
    orderFormResource: null,
    orderFormQuantity: '',
    orderFormPrice: '',
    orderPlaced: null,
  }),
  
  clearError: () => set({ error: null }),
}));

/*
 * Усиления гильдии приходят вместе с ней, а нужны шагу игры и предпросмотру комиссии. Подписка, а не
 * вызов в каждом действии: гильдию меняют шесть мест, и забытое оставило бы усиление ушедшему.
 */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;
let boostTimer: ReturnType<typeof setTimeout> | undefined;
let shownDiscount = 0;
useMarketStore.subscribe((state, previous) => {
  if (state.myGuild === previous.myGuild) return;
  // Вышли, исключили, распустили — переписка прежней гильдии оставалась в «Чате» до перезагрузки (bigplan 77).
  if (previous.myGuild && previous.myGuild.id !== state.myGuild?.id) useChatStore.getState().forgetGuild();
  const now = Date.now();
  const boosts = guildBoostsForMe(state.myGuild?.boosts, now);
  setGuildBoosts(boosts);
  // Прежнюю скидку помним, а не считаем заново: у кончившегося усиления она уже ноль, и форма
  // ордера так и показывала бы ставку со скидкой.
  const discount = guildBoostStrength(boosts, 'fee', now);
  if (discount !== shownDiscount) void state.fetchMyFeePercent();
  shownDiscount = discount;

  // К началу или концу усиления перечитываем: освободился слот, изменились цена и комиссия.
  clearTimeout(boostTimer);
  const next = nextGuildBoostChange(boosts, now);
  if (next !== null) {
    boostTimer = setTimeout(() => void useMarketStore.getState().refreshMyGuild(), Math.min(MAX_TIMEOUT_MS, next - now + 1000));
  }
});

// Экспортируем типы для использования в компонентах
export type { MarketState, MarketActions };

/*
 * СЕЙФ — ЧАСТЬ «ЧИСТОЙ СТОИМОСТИ» (bigplan 73). Она пишется в историю и при закрытой бирже, поэтому сейф
 * спрашиваем сами, раз в пять минут — по разу на точку истории: заявку мог исполнить, а долг вернуть другой игрок.
 */
const VAULT_RETRY_MS = 60_000;
const VAULT_REFRESH_MS = 5 * 60_000;
let vaultAskedAt = 0;

registerVaultBridge({
  credits: () => {
    const { vaultLoadedAt, vaultCredits } = useMarketStore.getState();
    return vaultLoadedAt === 0 ? null : D(vaultCredits.available).add(D(vaultCredits.locked));
  },
  refresh: () => {
    const { vaultLoadedAt, fetchVault } = useMarketStore.getState();
    const age = Date.now() - Math.max(vaultLoadedAt, vaultAskedAt);
    if (age >= 0 && age < (vaultLoadedAt === 0 ? VAULT_RETRY_MS : VAULT_REFRESH_MS)) return;
    vaultAskedAt = Date.now();
    void fetchVault();
  },
});
