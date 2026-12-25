/**
 * Обзор (bigplan 77): сверху — что ждёт человека, затем сегодняшний день, ниже остальное.
 *
 * Прежде экран открывался таблицей из двадцати равных чисел, и «два вопроса без ответа» на нём не было вовсе: их видел
 * только тот, кто открыл «Связь». Каждая строка наверху ведёт туда, где с этим разбираются.
 */
import type { ReactNode } from 'react';
import { ChevronRight, Coins, Handshake, RefreshCw, Users } from 'lucide-react';
import { Alert, Badge, EmptyState, Fold, Meter, Panel, SkeletonRows, Stat } from '../ui';
import { useAdminActions, useAdminStore } from '../../features/adminStore';
import { setAdminTab } from '../../features/adminWindow';
import type { AdminOverview as Overview, AdminRole, PlayerStatusFilter } from '../../utils/adminApi';
import { formatAmount, formatBytes, formatDuration, formatFull, formatInt, formatWhen } from '../../utils/adminFormat';
import { budgetLeft, LOW_BUDGET } from './aiCost';
import { Num } from './parts';
import { backupState } from './serverState';

function Row({ children, tone, onOpen }: { children: ReactNode; tone: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      className={`hud-touch flex w-full items-center gap-2 rounded border border-edge bg-surface-3 px-3 py-2 text-left text-sm hover:bg-surface-4 ${tone}`}
      onClick={onOpen}
    >
      <span className="min-w-0 flex-1">{children}</span>
      <ChevronRight size={14} className="shrink-0" aria-hidden="true" />
    </button>
  );
}

function Attention({ attention, isAdmin }: { attention: Overview['attention']; isAdmin: boolean }) {
  const { questions, ai, backup } = attention;
  const copy = backupState(backup, Date.now());
  const left = ai && budgetLeft(ai.tokens, ai.dailyTokens);
  const calm = 'text-content-secondary';
  return (
    <Panel title="Ждёт вас">
      <div className="grid gap-2 md:grid-cols-3">
        <Row tone={questions > 0 ? 'font-semibold text-warning' : calm} onOpen={() => setAdminTab('contact')}>
          {questions > 0 ? `Вопросов без ответа: ${questions}` : 'Вопросов без ответа нет'}
        </Row>
        {/* Модератору эти вкладки закрыты: вести его туда незачем. */}
        {isAdmin && left !== null && (
          <Row tone={left <= LOW_BUDGET ? 'font-semibold text-warning' : calm} onOpen={() => setAdminTab('ai')}>
            Нейросеть: запас на сегодня {left}{'\u00a0'}%
          </Row>
        )}
        {isAdmin && (
          <Row tone={copy.stale ? 'font-semibold text-danger' : calm} onOpen={() => setAdminTab('server')}>
            Копия базы: {copy.text}
          </Row>
        )}
      </div>
    </Panel>
  );
}

/** Число, которое открывает список тех, кого оно считает. */
function PlayersStat({ label, value, status, tone }: { label: string; value: number; status: PlayerStatusFilter; tone?: 'accent' | 'danger' }) {
  const actions = useAdminActions();
  return (
    <button
      type="button"
      className="hud-touch rounded px-2 py-1 text-left hover:bg-white/[0.06]"
      title="Показать этих игроков"
      onClick={() => {
        actions.setPlayersQuery({ status, search: '' });
        setAdminTab('players');
      }}
    >
      <Stat label={label} value={formatInt(value)} tone={value > 0 ? tone : 'neutral'} />
    </button>
  );
}

const ORACLE_LABELS: Record<string, string> = {
  market_prediction: 'Прогноз рынка',
  dividends: 'Дивиденды',
  recommendations: 'Советы',
};

const TABLE_LABELS: Record<string, string> = {
  game_save: 'Сохранения',
  game_save_history: 'Прежние версии сохранений',
  game_slots: 'Игры игроков',
  market_price_history: 'История цен биржи',
  market_sim_stock_history: 'История цен акций',
  market_sim_events: 'События биржи',
  market_orders: 'Заявки биржи',
  market_trades: 'Сделки биржи',
  market_vault_ledger: 'Движения по сейфу биржи',
  market_vault_ops: 'Операции сейфа биржи',
  sessions: 'Входы',
  admin_audit_log: 'Журнал администраторов',
  ai_oracle_logs: 'Запросы к нейросети биржи',
  global_chat: 'Общий чат',
  guild_chat: 'Чаты гильдий',
  contact_messages: 'Сообщения «Связи»',
  tile_visual_presets: 'История правок игры',
  player_notices: 'Уведомления игроков',
  market_sim_state: 'Состояние биржи',
  market_vault: 'Сейфы биржи',
  p2p_loans: 'Займы между игроками',
  users: 'Счета игроков',
};

export function AdminOverview({ viewerRole }: { viewerRole: AdminRole }) {
  const overview = useAdminStore((s) => s.overview);
  const meta = useAdminStore((s) => s.overviewMeta);
  const actions = useAdminActions();

  if (!overview) {
    return meta.error ? (
      <div className="space-y-3">
        <Alert tone="danger" title="Не удалось загрузить сводку">{meta.error}</Alert>
        <button type="button" className="btn" onClick={() => void actions.loadOverview(true)}>
          <RefreshCw size={14} aria-hidden="true" />
          Повторить
        </button>
      </div>
    ) : (
      <Panel title="Ждёт вас"><SkeletonRows rows={5} /></Panel>
    );
  }

  const { players, content, market, p2p, aiOracle, database } = overview;
  const largest = database.largestTables[0]?.totalBytes || 1;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-end gap-2">
        <span className="text-2xs text-content-faint" title={formatFull(overview.generatedAt)}>{formatWhen(overview.generatedAt)}</span>
        <button type="button" className="icon-btn" onClick={() => void actions.loadOverview(true)} disabled={meta.loading} aria-label="Обновить сводку" title="Обновить сводку">
          <RefreshCw size={16} className={meta.loading ? 'animate-spin' : ''} aria-hidden="true" />
        </button>
      </div>

      <Attention attention={overview.attention} isAdmin={viewerRole === 'admin'} />

      <Panel title="Сегодня">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <PlayersStat label="Играли" value={players.playedToday} status="today" />
          <PlayersStat label="Новых игроков" value={players.registeredToday} status="new" tone="accent" />
          <PlayersStat label="Сейчас в сети" value={players.onlineNow} status="online" tone="accent" />
          <PlayersStat label="Заблокированы" value={players.banned} status="banned" tone="danger" />
        </div>
      </Panel>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Panel title="Игроки" icon={<Users size={14} />}>
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Всего игроков" value={formatInt(players.total)} hint={players.characters > 0 ? `и ещё ${players.characters} — ИИ` : undefined} />
            <Stat label="Новых за 7 дней" value={formatInt(players.registered7d)} />
            <Stat label="Наиграли всего" value={formatDuration(players.totalPlayTimeSeconds)} />
            <Stat label="Гильдий с игроками" value={formatInt(content.guilds)} hint={`в них игроков: ${formatInt(content.guildMembers)}`} />
            <Stat label="Администраторов" value={formatInt(players.admins)} />
            <Stat label="Модераторов" value={formatInt(players.moderators)} />
          </div>
        </Panel>

        <Panel title="Биржа за сутки" icon={<Coins size={14} />}>
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Оборот" value={`${formatAmount(market.volume24h)} ₡`} tone="accent" />
            <Stat label="Сделок" value={formatInt(market.trades24h)} />
            <Stat label="Торговали" value={formatInt(market.distinctTraders24h)} />
            <Stat label="Заявок стоит" value={formatInt(market.openOrders)} />
          </div>

          <div className="divider" />

          <p className="stat-label mb-1">Больше всех наторговали, ₡</p>
          {market.topTraders.length === 0 ? (
            <EmptyState title="Сделок пока не было" />
          ) : (
            <ol className="space-y-0.5">
              {market.topTraders.map((trader) => (
                <li key={trader.playerId}>
                  <button
                    type="button"
                    className="hud-touch flex w-full items-center gap-2 rounded px-1 py-0.5 text-left text-xs hover:bg-white/[0.06]"
                    title={trader.email ?? undefined}
                    onClick={() => actions.selectPlayer(trader.playerId)}
                  >
                    <span className="min-w-0 truncate text-content-secondary">{trader.playerName ?? `#${trader.playerId}`}</span>
                    {trader.isCharacter && <Badge tone="warning" className="shrink-0">ИИ</Badge>}
                    <Num className="ml-auto shrink-0">{formatAmount(trader.totalVolume)}</Num>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </Panel>

        <Panel title="Займы между игроками" icon={<Handshake size={14} />}>
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Сейчас выдано" value={formatInt(p2p.activeLoans)} hint={`за всё время: ${formatInt(p2p.totalLoans)}`} />
            <Stat label="Осталось вернуть" value={`${formatAmount(p2p.outstandingPrincipal)} ₡`} />
            <Stat label="Предложений стоит" value={formatInt(p2p.openOffers)} />
            <Stat label="Просрочено" value={formatInt(p2p.overdueLoans)} tone={p2p.overdueLoans > 0 ? 'warning' : 'neutral'} />
            <Stat label="Не вернули" value={formatInt(p2p.defaultedLoans)} tone={p2p.defaultedLoans > 0 ? 'danger' : 'neutral'} />
          </div>
        </Panel>
      </div>

      <Fold title="Для разработчика" note="прогнозы биржи и размер базы">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <p className="stat-label">Прогнозы биржи</p>
            {aiOracle.length === 0 && <p className="text-xs text-content-muted">Ещё не считались.</p>}
            {aiOracle.map((entry) => (
              <div key={entry.dataType} className="flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate text-content-secondary">{ORACLE_LABELS[entry.dataType] ?? entry.dataType}</span>
                <span className="shrink-0 text-2xs text-content-faint" title={formatFull(entry.generatedAt)}>
                  {formatDuration(entry.ageSeconds)} назад{!entry.fresh && <span className="text-warning"> · устарел</span>}
                </span>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <p className="stat-label">База: {formatBytes(database.sizeBytes)}</p>
            {database.largestTables.map((table) => (
              <div key={table.table} className="space-y-1" title={table.table}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-xs text-content-secondary">{TABLE_LABELS[table.table] ?? table.table}</span>
                  <span className="shrink-0 font-mono text-2xs tabular-nums text-content-faint">
                    {formatBytes(table.totalBytes)} · ≈{formatInt(table.approxRows)} строк
                  </span>
                </div>
                <Meter value={table.totalBytes} max={largest} tone="info" />
              </div>
            ))}
          </div>
        </div>
      </Fold>
    </div>
  );
}
