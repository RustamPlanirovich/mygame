/**
 * Состояние админ-панели.
 *
 * Разделы (обзор / игроки / карточка игрока / журнал / объявления / обслуживание)
 * держат собственные { loading, error, loadedAt }, поэтому вкладка грузится лениво —
 * при первом открытии — и не перезагружается лишний раз.
 *
 * Каждая мутация освежает РОВНО то, что испортила: заново читает затронутые списки
 * и помечает устаревшими те разделы, которые пользователь сейчас не смотрит
 * (loadedAt = null → следующий вход на вкладку перечитает данные).
 *
 * ВАЖНО для компонентов: подписывайтесь узкими селекторами —
 *   const players = useAdminStore((s) => s.players);
 *   const actions = useAdminActions();
 * Деструктуризация всего стора (`const { a, b } = useAdminStore()`) перерисовывает
 * компонент на любое изменение любого поля.
 */

import { create } from 'zustand';
import * as adminApi from '../utils/adminApi';
import { describeGrant, parseGrantDeltas, type GrantOutcome } from '../core/systems/adminGrant';
import { describeApplied } from '../core/systems/grantForm';
import { resourceLabel } from '../core/i18n/label';
import type { VaultChange } from './savePolicy';
import {
  AdminApiError,
  type AdminAnnouncement,
  type AdminOverview,
  type AuditEntry,
  type CreateAnnouncementRequest,
  type GrantRequest,
  type PlayerDetailResponse,
  type PlayerListItem,
  type PlayerPatch,
  type PlayerSortField,
  type PlayerStatusFilter,
  type SortOrder,
} from '../utils/adminApi';

// ============================================================================
// Типы состояния
// ============================================================================

export interface SectionState {
  loading: boolean;
  error: string | null;
  /** Метка успешной загрузки. null — данных нет или они устарели. */
  loadedAt: number | null;
}

export interface PlayersQueryState {
  search: string;
  status: PlayerStatusFilter;
  sort: PlayerSortField;
  order: SortOrder;
  limit: number;
  offset: number;
}

export interface AuditFiltersState {
  action: string;
  /** Почта или имя: кого касалась запись и кто её сделал. Пустая строка — фильтр не задан. */
  target: string;
  admin: string;
  limit: number;
  offset: number;
}

/** Состояние последней мутации: одна за раз, поэтому одного слота достаточно. */
export interface ActionState {
  /** Имя выполняемого действия либо null. */
  pending: string | null;
  error: string | null;
  /** Код ошибки сервера — по нему UI предлагает, например, force для выдачи. */
  code: string | null;
  /** Человеческий результат успешного действия. */
  result: string | null;
}

export type MaintenanceKind = 'expire-orders' | 'cleanup-sessions' | 'oracle-refresh';

interface AdminActions {
  // --- обзор ---
  loadOverview: (force?: boolean) => Promise<void>;

  // --- список игроков ---
  loadPlayers: (force?: boolean) => Promise<void>;
  setPlayersQuery: (patch: Partial<PlayersQueryState>) => void;
  setPlayersPage: (offset: number) => void;
  toggleSort: (field: PlayerSortField) => void;

  // --- карточка игрока ---
  selectPlayer: (id: number | null) => void;
  loadDetail: (force?: boolean) => Promise<void>;
  clearActionState: () => void;

  // --- мутации над игроком ---
  banPlayer: (reason: string, days: number | null) => Promise<boolean>;
  unbanPlayer: () => Promise<boolean>;
  /**
   * isSelf — карточка принадлежит самому оператору. Сервер это разрешает и гасит
   * в том числе текущий токен, поэтому обновлять списки после успеха бессмысленно:
   * вместо этого сессия помечается мёртвой (см. noteAdminAuthLost).
   */
  logoutAll: (isSelf?: boolean) => Promise<boolean>;
  /** Убрать имя, которое выбрал игрок: он снова «Игрок-…». */
  resetName: () => Promise<boolean>;
  resetPassword: (newPassword: string, isSelf?: boolean) => Promise<boolean>;
  /** Ссылка сброса пароля для игрока; null — отказ (текст ошибки в action). */
  issueResetLink: () => Promise<adminApi.ResetLinkResponse | null>;
  grant: (payload: GrantRequest) => Promise<boolean>;
  /** Вернуть игроку прежнюю версию. `askVault` — согласие на откат его сейфа, `shortText` — почему откатить нельзя. */
  restoreSave: (
    historyId: number,
    when: string,
    askVault: (changes: readonly VaultChange[]) => Promise<boolean>,
    shortText: (changes: readonly VaultChange[]) => string,
  ) => Promise<boolean>;
  cancelOrders: () => Promise<boolean>;
  patchPlayer: (patch: PlayerPatch) => Promise<boolean>;
  deletePlayer: (confirmEmail: string) => Promise<boolean>;

  // --- журнал ---
  loadAudit: (force?: boolean) => Promise<void>;
  setAuditFilters: (patch: Partial<AuditFiltersState>) => void;
  setAuditPage: (offset: number) => void;

  // --- объявления ---
  loadAnnouncements: (force?: boolean) => Promise<void>;
  /** `id` — правка существующего, без него — новое. */
  saveAnnouncement: (payload: CreateAnnouncementRequest, id?: number) => Promise<boolean>;
  removeAnnouncement: (id: number) => Promise<boolean>;

  // --- обслуживание ---
  runMaintenance: (kind: MaintenanceKind) => Promise<boolean>;

  /** Полный сброс — вызывается при закрытии панели, чтобы не показывать старые данные. */
  reset: () => void;
}

export interface AdminStoreState {
  overview: AdminOverview | null;
  overviewMeta: SectionState;

  players: PlayerListItem[];
  playersTotal: number;
  playersQuery: PlayersQueryState;
  playersMeta: SectionState;

  selectedPlayerId: number | null;
  detail: PlayerDetailResponse | null;
  detailMeta: SectionState;
  action: ActionState;

  audit: AuditEntry[];
  auditTotal: number;
  auditFilters: AuditFiltersState;
  auditMeta: SectionState;

  announcements: AdminAnnouncement[];
  announcementsMeta: SectionState;

  maintenanceMeta: SectionState;
  maintenanceResults: Record<MaintenanceKind, string | null>;

  /** Действия. Объект стабилен: подписка на него не вызывает перерисовок. */
  actions: AdminActions;
}

// ============================================================================
// Вспомогательное
// ============================================================================

const idleSection = (): SectionState => ({ loading: false, error: null, loadedAt: null });
const busySection = (prev: SectionState): SectionState => ({ ...prev, loading: true, error: null });
const doneSection = (): SectionState => ({ loading: false, error: null, loadedAt: Date.now() });
const failedSection = (message: string): SectionState => ({
  loading: false,
  error: message,
  loadedAt: null,
});

const idleAction = (): ActionState => ({ pending: null, error: null, code: null, result: null });

function errText(error: unknown): string {
  if (error instanceof AdminApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Неизвестная ошибка.';
}

function errCode(error: unknown): string | null {
  return error instanceof AdminApiError ? error.code : null;
}

/**
 * Счётчики запросов на раздел: ответ, пришедший после более нового запроса,
 * отбрасывается. Без этого «дребезг» поиска мог показать результат старой строки.
 */
let playersSeq = 0;
let detailSeq = 0;
let auditSeq = 0;

const DEFAULT_PLAYERS_QUERY: PlayersQueryState = {
  search: '',
  status: 'all',
  // Кто играет сейчас, нужнее того, кто давно завёл счёт (bigplan 77).
  sort: 'last_seen_at',
  order: 'desc',
  limit: 25,
  offset: 0,
};

const DEFAULT_AUDIT_FILTERS: AuditFiltersState = {
  action: '',
  target: '',
  admin: '',
  limit: 25,
  offset: 0,
};

/** Когда спросить, чем кончилась выдача игроку в игре: применяет её его вкладка, обычно за три-четыре секунды. */
const GRANT_REPORT_DELAYS_MS = [4_000, 6_000, 15_000];
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const initialState = () => ({
  overview: null,
  overviewMeta: idleSection(),

  players: [] as PlayerListItem[],
  playersTotal: 0,
  playersQuery: { ...DEFAULT_PLAYERS_QUERY },
  playersMeta: idleSection(),

  selectedPlayerId: null,
  detail: null,
  detailMeta: idleSection(),
  action: idleAction(),

  audit: [] as AuditEntry[],
  auditTotal: 0,
  auditFilters: { ...DEFAULT_AUDIT_FILTERS },
  auditMeta: idleSection(),

  announcements: [] as AdminAnnouncement[],
  announcementsMeta: idleSection(),

  maintenanceMeta: idleSection(),
  maintenanceResults: {
    'expire-orders': null,
    'cleanup-sessions': null,
    'oracle-refresh': null,
  } as Record<MaintenanceKind, string | null>,
});

// ============================================================================
// Стор
// ============================================================================

export const useAdminStore = create<AdminStoreState>((set, get) => {
  /** Помечает раздел устаревшим — вкладка перечитает его при следующем открытии. */
  const invalidate = (...sections: Array<'overview' | 'audit' | 'announcements'>) => {
    set((state) => {
      const patch: Partial<AdminStoreState> = {};
      if (sections.includes('overview')) {
        patch.overviewMeta = { ...state.overviewMeta, loadedAt: null };
      }
      if (sections.includes('audit')) {
        patch.auditMeta = { ...state.auditMeta, loadedAt: null };
      }
      if (sections.includes('announcements')) {
        patch.announcementsMeta = { ...state.announcementsMeta, loadedAt: null };
      }
      return patch;
    });
  };

  /**
   * Обвязка мутации: занятость, нормализация ошибки, текст результата.
   * Само обновление данных делает каждый вызов сам — ровно то, что испортил.
   */
  async function runAction<T>(
    name: string,
    call: () => Promise<T>,
    describe: (result: T) => string,
    afterSuccess?: (result: T) => Promise<void> | void,
  ): Promise<boolean> {
    set({ action: { pending: name, error: null, code: null, result: null } });
    try {
      const result = await call();
      set({ action: { pending: null, error: null, code: null, result: describe(result) || null } });
      await afterSuccess?.(result);
      return true;
    } catch (error) {
      set({
        action: { pending: null, error: errText(error), code: errCode(error), result: null },
      });
      return false;
    }
  }

  /**
   * Чем кончилась выдача на самом деле. Склад игрока в игре знает только его вкладка: «отправлено» ещё не значит, что
   * влезло. Она пишет итог в журнал, оттуда и берём; не ответила — остаётся прежнее «отправлено».
   */
  async function reportGrant(playerId: number, grantId: string): Promise<void> {
    for (const delay of GRANT_REPORT_DELAYS_MS) {
      await wait(delay);
      if (get().selectedPlayerId !== playerId) return;
      await get().actions.loadDetail(true);
      const report = get().detail?.auditLog.find((entry) => entry.action === 'player.grant_applied' && entry.details?.grantId === grantId)
        ?.details as (Partial<GrantOutcome> & { requested?: Record<string, string> }) | undefined;
      if (!report) continue;
      const { action } = get();
      if (!report.applied || action.pending !== null || action.error !== null) return;
      const text = describeGrant(parseGrantDeltas(report.requested), { applied: report.applied, clamped: report.clamped ?? [] }, resourceLabel);
      set({ action: { ...idleAction(), result: `Применено у игрока. ${text || 'Запасы не изменились.'}` } });
      return;
    }
  }

  const actions: AdminActions = {
    // ------------------------------------------------------------------ обзор
    async loadOverview(force = false) {
      const meta = get().overviewMeta;
      if (meta.loading) return;
      if (!force && meta.loadedAt !== null) return;
      set({ overviewMeta: busySection(meta) });
      try {
        const overview = await adminApi.getOverview();
        set({ overview, overviewMeta: doneSection() });
      } catch (error) {
        set({ overviewMeta: failedSection(errText(error)) });
      }
    },

    // --------------------------------------------------------------- игроки
    async loadPlayers(force = false) {
      const state = get();
      if (state.playersMeta.loading && !force) return;
      if (!force && state.playersMeta.loadedAt !== null) return;

      const seq = ++playersSeq;
      set({ playersMeta: busySection(state.playersMeta) });
      const { search, status, sort, order, limit, offset } = state.playersQuery;
      try {
        const response = await adminApi.getPlayers({
          search: search.trim() === '' ? undefined : search.trim(),
          status,
          sort,
          order,
          limit,
          offset,
        });
        if (seq !== playersSeq) return; // пришёл ответ на устаревший запрос
        set({
          players: response.players,
          playersTotal: response.total,
          playersMeta: doneSection(),
        });
      } catch (error) {
        if (seq !== playersSeq) return;
        set({ players: [], playersTotal: 0, playersMeta: failedSection(errText(error)) });
      }
    },

    setPlayersQuery(patch) {
      // Смена фильтра/сортировки делает текущую страницу бессмысленной.
      const resetsPage =
        patch.search !== undefined ||
        patch.status !== undefined ||
        patch.sort !== undefined ||
        patch.order !== undefined ||
        patch.limit !== undefined;
      set((state) => ({
        playersQuery: {
          ...state.playersQuery,
          ...patch,
          offset: patch.offset ?? (resetsPage ? 0 : state.playersQuery.offset),
        },
        playersMeta: { ...state.playersMeta, loadedAt: null },
      }));
      void get().actions.loadPlayers(true);
    },

    setPlayersPage(offset) {
      get().actions.setPlayersQuery({ offset: Math.max(0, offset) });
    },

    toggleSort(field) {
      const { sort, order } = get().playersQuery;
      const nextOrder: SortOrder = sort === field ? (order === 'asc' ? 'desc' : 'asc') : 'desc';
      get().actions.setPlayersQuery({ sort: field, order: nextOrder });
    },

    // ------------------------------------------------------- карточка игрока
    selectPlayer(id) {
      if (id === null) {
        detailSeq += 1; // отменяем ответ на запрос закрытой карточки
        set({ selectedPlayerId: null, detail: null, detailMeta: idleSection(), action: idleAction() });
        return;
      }
      set({
        selectedPlayerId: id,
        detail: null,
        detailMeta: idleSection(),
        action: idleAction(),
      });
      void get().actions.loadDetail(true);
    },

    async loadDetail(force = false) {
      const state = get();
      const id = state.selectedPlayerId;
      if (id === null) return;
      if (state.detailMeta.loading && !force) return;
      if (!force && state.detailMeta.loadedAt !== null) return;

      const seq = ++detailSeq;
      set({ detailMeta: busySection(state.detailMeta) });
      try {
        const detail = await adminApi.getPlayer(id);
        if (seq !== detailSeq || get().selectedPlayerId !== id) return;
        set({ detail, detailMeta: doneSection() });
      } catch (error) {
        if (seq !== detailSeq || get().selectedPlayerId !== id) return;
        set({ detailMeta: failedSection(errText(error)) });
      }
    },

    clearActionState() {
      set({ action: idleAction() });
    },

    // --------------------------------------------------------------- мутации
    async banPlayer(reason, days) {
      const id = get().selectedPlayerId;
      if (id === null) return false;
      return runAction(
        'ban',
        () => adminApi.banPlayer(id, reason, days),
        (r) =>
          `Блокировка применена (${r.permanent ? 'бессрочно' : 'на срок'}), погашено сессий: ${
            r.sessionsRevoked
          }`,
        async () => {
          // Изменились: карточка, строка в списке (бан + сессии), сводка по банам.
          await Promise.all([get().actions.loadDetail(true), get().actions.loadPlayers(true)]);
          invalidate('overview', 'audit');
        },
      );
    },

    async unbanPlayer() {
      const id = get().selectedPlayerId;
      if (id === null) return false;
      return runAction(
        'unban',
        () => adminApi.unbanPlayer(id),
        (r) => `Блокировка снята, удалено сессий: ${r.sessionsPurged}`,
        async () => {
          await Promise.all([get().actions.loadDetail(true), get().actions.loadPlayers(true)]);
          invalidate('overview', 'audit');
        },
      );
    },

    async resetName() {
      const id = get().selectedPlayerId;
      if (id === null) return false;
      return runAction(
        'reset-name',
        () => adminApi.resetPlayerName(id),
        (r) => `Имя «${r.before}» убрано, теперь игрок — ${r.name}`,
        async () => {
          await Promise.all([get().actions.loadDetail(true), get().actions.loadPlayers(true)]);
          invalidate('overview', 'audit');
        },
      );
    },

    async logoutAll(isSelf = false) {
      const id = get().selectedPlayerId;
      if (id === null) return false;
      return runAction(
        'logout-all',
        () => adminApi.logoutAllSessions(id),
        (r) =>
          isSelf
            ? `Сессий завершено: ${r.sessionsRevoked}. Ваш вход больше не действует — войдите заново.`
            : `Сессий завершено: ${r.sessionsRevoked}`,
        async () => {
          // Своя сессия убита вместе с остальными: перечитывать нечем, любой
          // запрос вернёт 401. Сообщаем о мёртвом токене и на этом всё.
          if (isSelf) {
            adminApi.noteAdminAuthLost('SELF_SESSION_ENDED');
            return;
          }
          // Сессии видны и в карточке, и в списке (онлайн / число сессий).
          await Promise.all([get().actions.loadDetail(true), get().actions.loadPlayers(true)]);
          invalidate('overview', 'audit');
        },
      );
    },

    async resetPassword(newPassword, isSelf = false) {
      const id = get().selectedPlayerId;
      if (id === null) return false;
      return runAction(
        'password',
        () => adminApi.setPlayerPassword(id, newPassword),
        (r) =>
          isSelf
            ? `Пароль изменён, погашено сессий: ${r.sessionsRevoked}. Войдите заново с новым паролем.`
            : `Пароль изменён, погашено сессий: ${r.sessionsRevoked}`,
        async () => {
          // Смена своего пароля тоже гасит текущий токен — см. logoutAll.
          if (isSelf) {
            adminApi.noteAdminAuthLost('SELF_SESSION_ENDED');
            return;
          }
          await Promise.all([get().actions.loadDetail(true), get().actions.loadPlayers(true)]);
          invalidate('overview', 'audit');
        },
      );
    },

    async issueResetLink() {
      const id = get().selectedPlayerId;
      if (id === null) return null;
      let issued: adminApi.ResetLinkResponse | null = null;
      const ok = await runAction(
        'reset-link',
        () => adminApi.issueResetLink(id),
        () => 'Ссылка выдана. Передайте её игроку: она действует 24 часа и срабатывает один раз.',
        (r) => {
          issued = r;
          invalidate('audit');
        },
      );
      return ok ? issued : null;
    },

    async grant(payload) {
      const id = get().selectedPlayerId;
      if (id === null) return false;
      return runAction(
        'grant',
        () => adminApi.grantToPlayer(id, payload),
        /*
         * Две ветки ответа (bigplan.md, пункт 9). «В очереди» — сейв ещё без начисления, и принять это за готовый
         * результат администратор не должен. «Изменено полей: 2» при полном складе тоже врало: теперь — что было и стало.
         */
        (r) => (r.queued ? r.message ?? 'Начисление поставлено в очередь.' : describeApplied(r, resourceLabel)),
        // Меняется только сохранение — список игроков и сводка не затронуты.
        async (r) => {
          await get().actions.loadDetail(true);
          invalidate('audit');
          if (r.queued && r.streamConnected && r.grantId) void reportGrant(id, r.grantId);
        },
      );
    },

    async restoreSave(historyId, when, askVault, shortText) {
      const id = get().selectedPlayerId;
      if (id === null) return false;
      return runAction(
        'restore-save',
        async () => {
          try {
            return await adminApi.restorePlayerSave(id, historyId);
          } catch (e) {
            const changes = e instanceof AdminApiError ? (e.details.changes as VaultChange[] | undefined) : undefined;
            if (!changes) throw e;
            if (errCode(e) !== 'VAULT_ROLLBACK_CONFIRM') throw new Error(shortText(changes));
            // Отказался — это не ошибка: ничего не произошло, и говорить не о чем.
            return (await askVault(changes)) ? adminApi.restorePlayerSave(id, historyId, changes) : null;
          }
        },
        (r) => (r ? `Возвращена версия: ${when}. То, что было до возврата, — первой строкой в прежних версиях.` : ''),
        async (r) => {
          if (!r) return;
          await get().actions.loadDetail(true);
          invalidate('audit');
        },
      );
    },

    async cancelOrders() {
      const id = get().selectedPlayerId;
      if (id === null) return false;
      return runAction(
        'cancel-orders',
        () => adminApi.cancelAllOrders(id),
        (r) =>
          r.cancelled === 0 ? 'Открытых заявок не было.' : `Снято заявок: ${r.cancelled}. Деньги и товары из них вернутся игроку в сейф биржи в течение минуты.`,
        async () => {
          // Открытые ордера показаны и в карточке, и в списке.
          await Promise.all([get().actions.loadDetail(true), get().actions.loadPlayers(true)]);
          invalidate('overview', 'audit');
        },
      );
    },

    async patchPlayer(patch) {
      const id = get().selectedPlayerId;
      if (id === null) return false;
      return runAction(
        'patch',
        () => adminApi.updatePlayer(id, patch),
        (r) => `Сохранено: ${Object.keys(r.changes).join(', ') || 'без изменений'}`,
        async () => {
          await Promise.all([get().actions.loadDetail(true), get().actions.loadPlayers(true)]);
          // Роли попадают в сводку (админы/модераторы), e-mail и заметки — нет.
          if (patch.role !== undefined) invalidate('overview');
          invalidate('audit');
        },
      );
    },

    async deletePlayer(confirmEmail) {
      const id = get().selectedPlayerId;
      if (id === null) return false;
      return runAction(
        'delete',
        () => adminApi.deletePlayer(id, confirmEmail),
        (r) => `Игрок ${r.deleted.email} удалён`,
        async () => {
          // Карточки больше нет — закрываем её и перечитываем список.
          detailSeq += 1;
          set({ selectedPlayerId: null, detail: null, detailMeta: idleSection() });
          await get().actions.loadPlayers(true);
          invalidate('overview', 'audit');
        },
      );
    },

    // ---------------------------------------------------------------- журнал
    async loadAudit(force = false) {
      const state = get();
      if (state.auditMeta.loading && !force) return;
      if (!force && state.auditMeta.loadedAt !== null) return;

      const seq = ++auditSeq;
      set({ auditMeta: busySection(state.auditMeta) });
      try {
        const response = await adminApi.getAudit({
          action: state.auditFilters.action || undefined,
          target: state.auditFilters.target.trim(),
          admin: state.auditFilters.admin.trim(),
          limit: state.auditFilters.limit,
          offset: state.auditFilters.offset,
        });
        if (seq !== auditSeq) return;
        set({ audit: response.entries, auditTotal: response.total, auditMeta: doneSection() });
      } catch (error) {
        if (seq !== auditSeq) return;
        set({ audit: [], auditTotal: 0, auditMeta: failedSection(errText(error)) });
      }
    },

    setAuditFilters(patch) {
      const resetsPage = patch.offset === undefined;
      set((state) => ({
        auditFilters: {
          ...state.auditFilters,
          ...patch,
          offset: patch.offset ?? (resetsPage ? 0 : state.auditFilters.offset),
        },
        auditMeta: { ...state.auditMeta, loadedAt: null },
      }));
      void get().actions.loadAudit(true);
    },

    setAuditPage(offset) {
      get().actions.setAuditFilters({ offset: Math.max(0, offset) });
    },

    // ------------------------------------------------------------ объявления
    async loadAnnouncements(force = false) {
      const meta = get().announcementsMeta;
      if (meta.loading) return;
      if (!force && meta.loadedAt !== null) return;
      set({ announcementsMeta: busySection(meta) });
      try {
        const response = await adminApi.getAdminAnnouncements();
        set({ announcements: response.announcements, announcementsMeta: doneSection() });
      } catch (error) {
        set({ announcementsMeta: failedSection(errText(error)) });
      }
    },

    async saveAnnouncement(payload, id) {
      return runAction(
        'announcement-save',
        () => (id === undefined ? adminApi.createAnnouncement(payload) : adminApi.updateAnnouncement(id, payload)),
        (r) => `Объявление «${r.announcement.title}» ${id === undefined ? 'опубликовано' : 'исправлено'}`,
        async () => {
          await get().actions.loadAnnouncements(true);
          invalidate('overview', 'audit');
        },
      );
    },

    async removeAnnouncement(id) {
      return runAction(
        `announcement-delete-${id}`,
        () => adminApi.deleteAnnouncement(id),
        (r) => `Объявление «${r.deleted.title}» удалено`,
        async () => {
          await get().actions.loadAnnouncements(true);
          invalidate('overview', 'audit');
        },
      );
    },

    // ----------------------------------------------------------- обслуживание
    async runMaintenance(kind) {
      const state = get();
      if (state.maintenanceMeta.loading) return false;
      set({ maintenanceMeta: busySection(state.maintenanceMeta) });
      try {
        let text: string;
        if (kind === 'expire-orders') {
          const r = await adminApi.maintenanceExpireOrders();
          text = `Закрыто заявок: ${r.expiredCount}`;
        } else if (kind === 'cleanup-sessions') {
          const r = await adminApi.maintenanceCleanupSessions();
          text = `Удалено записей: ${r.removedCount}`;
        } else {
          const r = await adminApi.maintenanceOracleRefresh();
          text = `Прогнозы обновлены за ${(r.durationMs / 1000).toFixed(1)} с`;
        }
        set((s) => ({
          maintenanceMeta: doneSection(),
          maintenanceResults: { ...s.maintenanceResults, [kind]: text },
        }));
        // Обслуживание меняет ордера, сессии и оракул — всё это в сводке.
        invalidate('overview', 'audit');
        return true;
      } catch (error) {
        set({ maintenanceMeta: failedSection(errText(error)) });
        return false;
      }
    },

    reset() {
      playersSeq += 1;
      detailSeq += 1;
      auditSeq += 1;
      set(initialState());
    },
  };

  return { ...initialState(), actions };
});

/** Действия стора. Объект стабилен, поэтому эта подписка не вызывает перерисовок. */
export const useAdminActions = (): AdminActions => useAdminStore((state) => state.actions);
