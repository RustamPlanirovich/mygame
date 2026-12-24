/**
 * P2PLending - P2P Кредитование
 * Глобальный рынок кредитов между игроками
 */

import { memo, useState, useEffect, useRef } from 'react';
import { useAdvisorStore } from '../../../features/advisorStore';
import { useMarketStore } from '../../../features/marketStore';
import { VAULT_CREDITS } from '../../../core/gameTypes.market';
import { formatNumber, D } from '../../../core/math/format';
import { plural } from '../../../core/i18n/plural';
import { P2P_LENDING_CONFIG } from '../../../core/gameTypes.ai';
import type { P2PLoanOffer, P2PLoan } from '../../../core/gameTypes.ai';
import { EmptyState, Field, Panel, Stat, Tabs, type TabItem } from '../../ui';
import { GameIcon } from '../../ui/icons';
import { p2pBorrowMessage, p2pBorrowTerms } from '../../../core/systems/p2pTerms';
import { askConfirm } from '../../../features/confirmStore';
import { notify } from '../../../utils/notifications';
import { p2pPaidText } from './p2pPayment';

type P2PTab = 'market' | 'my-offers' | 'as-lender' | 'as-borrower' | 'create' | 'requests';

// memo: родительская FinancePanel рендерится на каждый тик, пропсов у компонента нет.
export const P2PLending = memo(P2PLendingImpl);

function P2PLendingImpl() {
  const [activeTab, setActiveTab] = useState<P2PTab>('market');
  const [createForm, setCreateForm] = useState({
    amount: '10000',
    interestRate: 10,
    termDays: 30,
    minCreditScore: 500,
    requiresCollateral: false,
  });

  const {
    p2pRequests, fetchP2PRequests, fundP2PRequest,
    p2pOffers,
    myP2POffers,
    myLoansAsLender,
    myLoansAsBorrower,
    p2pStats,
    fetchP2POffers,
    fetchMyP2PData,
    fetchP2PStats,
    createP2POffer,
    cancelP2POffer,
    borrowP2P,
    payP2PLoan,
  } = useAdvisorStore();

  const creditScore = useAdvisorStore(s => s.p2pCreditScore);
  const vaultAvailable = useMarketStore(s => s.vaultCredits.available);
  const fetchVault = useMarketStore(s => s.fetchVault);
  const depositToVault = useMarketStore(s => s.depositToVault);
  const withdrawFromVault = useMarketStore(s => s.withdrawFromVault);
  const availableCredits = D(vaultAvailable);
  const [transferAmount, setTransferAmount] = useState('1000');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const perform = async (action: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try { await action(); } finally {
      await fetchVault(); busyRef.current = false; setBusy(false);
    }
  };

  // Загрузка данных
  useEffect(() => {
    fetchP2POffers();
    fetchMyP2PData();
    fetchP2PStats();
    fetchP2PRequests();
    fetchVault();
    const timer = setInterval(() => { fetchP2POffers(); fetchMyP2PData(); fetchP2PRequests(); fetchVault(); }, 30_000);
    return () => clearInterval(timer);
  }, [fetchP2POffers, fetchMyP2PData, fetchP2PStats, fetchP2PRequests, fetchVault]);

  const handleCreateOffer = async () => {
    // Проверяем баланс
    const amount = D(createForm.amount);
    if (amount.gt(availableCredits)) {
      notify.error('Недостаточно кредитов в сейфе');
      return;
    }

    const result = await createP2POffer(
      createForm.amount,
      createForm.interestRate / 100,
      createForm.termDays,
      createForm.minCreditScore,
      createForm.requiresCollateral
    );

    if (result.success) {
      notify.success(`Предложение создано: ${formatNumber(amount)} ₡ заморожено, пока заём не возьмут или вы не отмените.`);
      setActiveTab('my-offers');
    } else {
      notify.error(result.error ?? 'Не удалось создать предложение');
    }
  };

  const handleCancelOffer = async (offer: P2PLoanOffer) => {
    const success = await cancelP2POffer(offer.id);
    if (success) {
      notify.success(`Предложение отменено: ${formatNumber(D(offer.amount))} ₡ вернулось в сейф биржи.`);
    } else {
      notify.error('Не удалось отменить предложение');
    }
  };

  const handleBorrow = async (offer: P2PLoanOffer) => {
    if (creditScore < offer.minCreditScore) {
      notify.error(`Кредитору нужна репутация от ${offer.minCreditScore}, у вас ${creditScore}`);
      return;
    }
    const { collateral } = p2pBorrowTerms(offer, Date.now());
    if (collateral.gt(availableCredits)) {
      notify.error(`Для залога нужно ${formatNumber(collateral)} ₡ в сейфе, а в нём ${formatNumber(availableCredits)} ₡`);
      return;
    }
    // Раньше деньги брались с одного касания, без суммы возврата, срока и залога (bigplan 71).
    const agreed = await askConfirm({
      title: `Взять ${formatNumber(D(offer.amount))} ₡ в долг?`,
      message: p2pBorrowMessage(offer, Date.now()),
      confirmText: 'Взять заём',
    });
    if (!agreed) return;

    const result = await borrowP2P(offer.id, creditScore);
    if (result.success) {
      notify.success(`Заём получен: ${formatNumber(D(result.amountReceived || '0'))} ₡ в сейфе биржи.`);
      setActiveTab('as-borrower');
    } else {
      notify.error(result.error ?? 'Не удалось взять заём');
    }
  };

  const handlePayLoan = async (loan: P2PLoan, amount: string) => {
    // Больше остатка долга сервер не спишет — и проверять, и показывать надо столько же.
    const payAmount = D(amount).min(D(loan.remainingBalance));
    if (payAmount.gt(availableCredits)) {
      notify.error('Недостаточно кредитов в сейфе');
      return;
    }

    const result = await payP2PLoan(loan.id, amount);
    if (result.success) {
      notify.success(p2pPaidText(loan, payAmount));
    } else {
      notify.error(result.error ?? 'Платёж не прошёл');
    }
  };

  const openOffersCount = myP2POffers.filter((o) => o.status === 'open').length;
  const activeAsLenderCount = myLoansAsLender.filter((l) => l.status === 'active').length;
  const activeAsBorrowerCount = myLoansAsBorrower.filter((l) => l.status === 'active').length;

  // Две строки, а не одна с прокруткой: «Я кредитор» и «Я заёмщик» прятались за краем (bigplan 71).
  const marketTabs: TabItem<P2PTab>[] = [
    { id: 'market', label: 'Рынок', icon: <span aria-hidden="true"><GameIcon icon="🏪" /></span> },
    { id: 'requests', label: 'Запросы финансирования' },
    { id: 'create', label: 'Создать', icon: <span aria-hidden="true"><GameIcon icon="➕" /></span> },
  ];
  const myTabs: TabItem<P2PTab>[] = [
    {
      id: 'my-offers',
      label: 'Мои офферы',
      icon: <span aria-hidden="true"><GameIcon icon="📋" /></span>,
      badge: openOffersCount > 0 ? openOffersCount : undefined,
    },
    {
      id: 'as-lender',
      label: 'Я кредитор',
      icon: <span aria-hidden="true"><GameIcon icon="💰" /></span>,
      badge: activeAsLenderCount > 0 ? activeAsLenderCount : undefined,
    },
    {
      id: 'as-borrower',
      label: 'Я заёмщик',
      icon: <span aria-hidden="true"><GameIcon icon="📝" /></span>,
      badge: activeAsBorrowerCount > 0 ? activeAsBorrowerCount : undefined,
    },
  ];

  const formatDate = (timestamp: number) => {
    return new Date(timestamp).toLocaleDateString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
    });
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'open':
        return 'text-blue-400';
      case 'active':
        return 'text-yellow-400';
      case 'paid':
        return 'text-green-400';
      case 'defaulted':
        return 'text-red-400';
      case 'cancelled':
      case 'expired':
        return 'text-slate-400';
      default:
        return '';
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case 'open':
        return 'Открыт';
      case 'active':
        return 'Активен';
      case 'paid':
        return 'Погашен';
      case 'defaulted':
        return 'Дефолт';
      case 'cancelled':
        return 'Отменён';
      case 'expired':
        return 'Истёк';
      default:
        return status;
    }
  };

  return (
    <div className="space-y-4">
      <Panel title="Сейф кредитования">
        <p className="text-sm mb-2">Доступно: {formatNumber(availableCredits)} ₡. Выдача, погашение и возврат займов проходят через сейф биржи, в том числе когда вы офлайн.</p>
        <div className="flex flex-wrap gap-2">
          <input aria-label="Сумма перевода" type="number" min="0.000001" step="0.000001" value={transferAmount} onChange={e => setTransferAmount(e.target.value)} />
          <button className="btn-primary" disabled={busy} onClick={() => perform(async () => {
            const result = await depositToVault(VAULT_CREDITS, transferAmount);
            if (!result.ok) notify.error(result.message ?? 'Операция с сейфом не прошла');
            else if (result.warning) notify.warning(result.warning);
          })}>Пополнить из колонии</button>
          <button className="btn" disabled={busy} onClick={() => perform(async () => {
            const result = await withdrawFromVault(VAULT_CREDITS, transferAmount);
            if (!result.ok) notify.error(result.message ?? 'Операция с сейфом не прошла');
            else if (result.warning) notify.warning(result.warning);
          })}>Вывести в колонию</button>
        </div>
        <p className="text-xs text-slate-400 mt-2">Комиссия выдачи — 1% суммы займа. По новым займам комиссия возврата — 1% процентов; основной долг возвращается полностью. Старые займы сохраняют прежнюю комиссию 1% платежа.</p>
      </Panel>
      {/* Статистика рынка */}
      {p2pStats && (
        <Panel title="💱 P2P Кредитный рынок">
          {/* Две колонки: «Всего сделок» и «Ср. ставка» в четверть панели не влезали */}
          <div className="grid grid-cols-2 gap-2">
            <div className="card">
              <Stat label="Офферов" value={p2pStats.openOffers} tone="info" align="center" />
            </div>
            <div className="card">
              <Stat
                label="Доступно"
                value={`${formatNumber(D(p2pStats.availableAmount))} ₡`}
                tone="accent"
                align="center"
              />
            </div>
            <div className="card">
              <Stat
                label="Ср. ставка"
                value={`${(p2pStats.averageRate * 100).toFixed(1)}%`}
                tone="warning"
                align="center"
              />
            </div>
            <div className="card">
              <Stat label="Всего сделок" value={p2pStats.totalLoans} align="center" />
            </div>
          </div>
        </Panel>
      )}

      <div className="space-y-1">
        <Tabs items={marketTabs} value={activeTab} onChange={setActiveTab} size="sm" />
        <Tabs items={myTabs} value={activeTab} onChange={setActiveTab} size="sm" />
      </div>

      {/* Контент */}
      <Panel>
        {/* Рынок офферов */}
        {activeTab === 'market' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between mb-2">
              <h4 className="font-bold">Доступные кредиты</h4>
              <div className="text-sm text-slate-400">
                Ваша репутация заёмщика: <span className="font-mono tabular-nums">{creditScore}</span>
              </div>
            </div>
            {/* Рядом, в «Кредитах», стоит банковский рейтинг: два разных числа звались одинаково (bigplan 71). */}
            <p className="text-xs text-slate-400">
              Репутация — у игроков, банковский рейтинг на неё не влияет. Начинается с 500, каждый возвращённый заём — +10,
              просрочка снижает.
            </p>

            {p2pOffers.length === 0 ? (
              <EmptyState title="Нет доступных офферов" />
            ) : (
              <div className="space-y-2">
                {p2pOffers.map((offer) => (
                  <div key={offer.id} className="card">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-3">
                        <div className="font-mono font-bold text-lg tabular-nums">{formatNumber(D(offer.amount))} ₡</div>
                        <div className="font-mono tabular-nums text-green-400">{(offer.interestRate * 100).toFixed(1)}% годовых</div>
                        <div className="text-slate-400"><span className="font-mono tabular-nums">{offer.termDays}</span> {plural(offer.termDays, 'день', 'дня', 'дней')}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => perform(() => handleBorrow(offer))}
                        disabled={busy || creditScore < offer.minCreditScore}
                        className="btn-primary"
                      >
                        Взять
                      </button>
                    </div>
                    <div className="flex items-center gap-4 text-sm text-slate-400">
                      <span>Кредитор: {offer.lenderName}</span>
                      {offer.requiresCollateral && <span>Залог кредитами на всю сумму долга</span>}
                      <span>Репутация от: <span className="font-mono tabular-nums">{offer.minCreditScore}</span></span>
                      <span>До: <span className="font-mono tabular-nums">{formatDate(offer.expiresAt)}</span></span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'requests' && (
          <div className="space-y-3">
            {p2pRequests.length === 0 && <EmptyState title="Сейчас нет запросов финансирования" />}
            {p2pRequests.map(request => (
              <div className="card space-y-2" key={request.id}>
                <p className="font-bold">{request.borrowerName}</p>
                <p>{request.purpose}</p>
                <p>{formatNumber(D(request.amount))} ₡ · {(request.interestRate * 100).toFixed(1)}% годовых · {request.termDays} {plural(request.termDays, 'день', 'дня', 'дней')}</p>
                <p className="text-xs text-slate-400">Возврат обеспечен резервом гильдии. Предложение до {formatDate(request.expiresAt)}.</p>
                <button className="btn-primary" disabled={busy || D(request.amount).gt(availableCredits)} onClick={() => perform(async () => {
                  const result = await fundP2PRequest(request.id);
                  if (!result.success) notify.error(result.error ?? 'Не удалось выдать заём');
                  else setActiveTab('as-lender');
                })}>Предоставить заём</button>
              </div>
            ))}
          </div>
        )}

        {/* Создание оффера */}
        {activeTab === 'create' && (
          <div className="space-y-4">
            <h4 className="font-bold">Выставить кредит</h4>
            <p className="text-sm text-slate-400">
              Укажите условия кредита. Деньги будут заблокированы до взятия кредита или отмены оффера.
            </p>

            <div className="grid grid-cols-2 gap-4">
              <Field label="Сумма (₡)">
                <input
                  type="number"
                  value={createForm.amount}
                  onChange={(e) => setCreateForm({ ...createForm, amount: e.target.value })}
                  min={P2P_LENDING_CONFIG.MIN_LOAN_AMOUNT}
                  max={P2P_LENDING_CONFIG.MAX_LOAN_AMOUNT}
                  className="w-full px-3 py-2"
                />
              </Field>

              <Field label="Ставка (% годовых)">
                <input
                  type="number"
                  value={createForm.interestRate}
                  onChange={(e) => setCreateForm({ ...createForm, interestRate: parseFloat(e.target.value) })}
                  min={P2P_LENDING_CONFIG.MIN_INTEREST_RATE * 100}
                  max={P2P_LENDING_CONFIG.MAX_INTEREST_RATE * 100}
                  step={0.5}
                  className="w-full px-3 py-2"
                />
              </Field>

              <Field label="Срок (дней)">
                <input
                  type="number"
                  value={createForm.termDays}
                  onChange={(e) => setCreateForm({ ...createForm, termDays: parseInt(e.target.value) })}
                  min={P2P_LENDING_CONFIG.MIN_TERM_DAYS}
                  max={P2P_LENDING_CONFIG.MAX_TERM_DAYS}
                  className="w-full px-3 py-2"
                />
              </Field>

              <Field label="Мин. репутация заёмщика">
                <input
                  type="number"
                  value={createForm.minCreditScore}
                  onChange={(e) => setCreateForm({ ...createForm, minCreditScore: parseInt(e.target.value) })}
                  min={300}
                  max={850}
                  className="w-full px-3 py-2"
                />
              </Field>
            </div>

            <label className="flex gap-2 text-sm">
              <input type="checkbox" checked={createForm.requiresCollateral} onChange={e => setCreateForm({ ...createForm, requiresCollateral: e.target.checked })} />
              Залог кредитами на полную сумму долга; резерв возвращается после оплаты или используется в срок погашения.
            </label>
            {/* Предварительный расчёт */}
            <div className="card">
              <div className="stat-label mb-2">Ожидаемый доход:</div>
              <div className="flex items-center justify-between">
                <span>Сумма к возврату:</span>
                <span className="font-mono font-bold tabular-nums text-green-400">
                  {formatNumber(
                    D(createForm.amount).mul(1 + (createForm.interestRate / 100) * (createForm.termDays / 365))
                  )}{' '}
                  ₡
                </span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span>Прибыль (до комиссии):</span>
                <span className="font-mono tabular-nums text-green-400">
                  +
                  {formatNumber(
                    D(createForm.amount).mul((createForm.interestRate / 100) * (createForm.termDays / 365))
                  )}{' '}
                  ₡
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <div className="text-sm text-slate-400">
                Кредиты в сейфе: <span className="font-mono tabular-nums">{formatNumber(availableCredits)}</span> ₡
              </div>
              <button
                type="button"
                onClick={() => perform(handleCreateOffer)}
                disabled={busy || D(createForm.amount).gt(availableCredits)}
                className="btn-info"
              >
                Создать оффер
              </button>
            </div>
          </div>
        )}

        {/* Мои офферы */}
        {activeTab === 'my-offers' && (
          <div className="space-y-3">
            <h4 className="font-bold">Мои офферы</h4>

            {myP2POffers.length === 0 ? (
              <EmptyState title="Вы ещё не создавали офферов" />
            ) : (
              <div className="space-y-2">
                {myP2POffers.map((offer) => (
                  <div key={offer.id} className="card">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-3">
                        <div className="font-mono font-bold tabular-nums">{formatNumber(D(offer.amount))} ₡</div>
                        <div className="font-mono tabular-nums text-green-400">{(offer.interestRate * 100).toFixed(1)}%</div>
                        <div className="text-slate-400"><span className="font-mono tabular-nums">{offer.termDays}</span> {plural(offer.termDays, 'день', 'дня', 'дней')}</div>
                        <span className={`text-sm ${getStatusColor(offer.status)}`}>
                          {getStatusText(offer.status)}
                        </span>
                      </div>
                      {offer.status === 'open' && (
                        <button
                          type="button"
                          disabled={busy} onClick={() => perform(() => handleCancelOffer(offer))}
                          className="btn-danger btn-xs"
                        >
                          Отменить
                        </button>
                      )}
                    </div>
                    <div className="text-sm text-slate-400">
                      Создан: <span className="font-mono tabular-nums">{formatDate(offer.createdAt)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Я кредитор */}
        {activeTab === 'as-lender' && (
          <div className="space-y-3">
            <h4 className="font-bold">Выданные кредиты</h4>

            {myLoansAsLender.length === 0 ? (
              <EmptyState title="Вы ещё не выдавали кредитов" />
            ) : (
              <div className="space-y-2">
                {myLoansAsLender.map((loan) => (
                  <div key={loan.id} className="card">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-3">
                        <div className="font-mono font-bold tabular-nums">{formatNumber(D(loan.principal))} ₡</div>
                        <span className={`text-sm ${getStatusColor(loan.status)}`}>
                          {getStatusText(loan.status)}
                        </span>
                      </div>
                      <div className="text-sm">
                        Остаток: <span className="font-mono tabular-nums text-yellow-400">{formatNumber(D(loan.remainingBalance))} ₡</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 text-sm text-slate-400">
                      <span>Заёмщик: {loan.borrowerName}</span>
                      <span>Ставка: <span className="font-mono tabular-nums">{(loan.interestRate * 100).toFixed(1)}%</span></span>
                      <span>До: <span className="font-mono tabular-nums">{formatDate(loan.dueDate)}</span></span>
                      {loan.daysOverdue > 0 && (
                        <span className="text-red-400">Просрочка: <span className="font-mono tabular-nums">{loan.daysOverdue}</span> дн.</span>
                      )}
                    </div>
                    <div className="mt-2 text-sm">
                      Получено процентов: <span className="font-mono tabular-nums text-green-400">+{formatNumber(D(loan.interestPaid))} ₡</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Я заёмщик */}
        {activeTab === 'as-borrower' && (
          <div className="space-y-3">
            <h4 className="font-bold">Взятые кредиты</h4>

            {myLoansAsBorrower.length === 0 ? (
              <EmptyState title="Вы не брали кредитов" />
            ) : (
              <div className="space-y-2">
                {myLoansAsBorrower.map((loan) => (
                  <LoanPaymentCard key={loan.id} loan={loan} onPay={(loan, amount) => { void perform(() => handlePayLoan(loan, amount)); }} available={availableCredits} />
                ))}
              </div>
            )}
          </div>
        )}
      </Panel>
    </div>
  );
}

// Компонент для погашения кредита
function LoanPaymentCard({
  loan,
  onPay,
  available,
}: {
  loan: P2PLoan;
  onPay: (loan: P2PLoan, amount: string) => void;
  /** Свободные кредиты серверного сейфа. */
  available: ReturnType<typeof D>;
}) {
  const [payAmount, setPayAmount] = useState('');

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active':
        return 'text-yellow-400';
      case 'paid':
        return 'text-green-400';
      case 'defaulted':
        return 'text-red-400';
      default:
        return '';
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case 'active':
        return 'Активен';
      case 'paid':
        return 'Погашен';
      case 'defaulted':
        return 'Дефолт';
      default:
        return status;
    }
  };

  const formatDate = (timestamp: number) => {
    return new Date(timestamp).toLocaleDateString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
    });
  };

  return (
    <div className="card">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-3">
          <div className="font-mono font-bold tabular-nums">{formatNumber(D(loan.principal))} ₡</div>
          <span className={`text-sm ${getStatusColor(loan.status)}`}>{getStatusText(loan.status)}</span>
        </div>
        <div className="text-sm">
          Остаток: <span className="font-mono tabular-nums text-orange-400">{formatNumber(D(loan.remainingBalance))} ₡</span>
        </div>
      </div>

      <div className="flex items-center gap-4 text-sm text-slate-400 mb-2">
        <span>Кредитор: {loan.lenderName}</span>
        <span>Ставка: <span className="font-mono tabular-nums">{(loan.interestRate * 100).toFixed(1)}%</span></span>
        <span>До: <span className="font-mono tabular-nums">{formatDate(loan.dueDate)}</span></span>
        {loan.daysOverdue > 0 && <span className="text-red-400">Просрочка: <span className="font-mono tabular-nums">{loan.daysOverdue}</span> дн.</span>}
      </div>

      {(loan.status === 'active' || loan.status === 'defaulted') && D(loan.remainingBalance).gt(0) && (
        <div className="flex items-center gap-2 mt-2">
          <input
            type="number"
            value={payAmount}
            onChange={(e) => setPayAmount(e.target.value)}
            placeholder="Сумма платежа"
            className="flex-1 px-3 py-1 text-sm"
          />
          <button
            type="button"
            onClick={() => setPayAmount(loan.remainingBalance)}
            className="btn btn-xs"
          >
            Всё
          </button>
          <button
            type="button"
            onClick={() => onPay(loan, payAmount)}
            disabled={!payAmount || D(payAmount).lte(0) || D(payAmount).gt(available)}
            className="btn-primary"
          >
            Погасить
          </button>
        </div>
      )}
    </div>
  );
}
