/**
 * Займы между игроками (bigplan 73): «У игроков» — взять, «Я дал в долг» — дать.
 *
 * Было шесть вкладок в два ряда и своя форма перевода в сейф. Взять и дать разведены по двум вкладкам «Займов»,
 * долги стоят над ними (`MyDebts`), а деньги в сейф переводит общее окно «Перевести».
 */
import { useState } from 'react';
import { useAdvisorStore } from '../../../features/advisorStore';
import { extraIncomePerHour, incomeSummary } from '../../../features/financeStore';
import { useMarketStore } from '../../../features/marketStore';
import { askConfirm } from '../../../features/confirmStore';
import { useUiStore } from '../../../features/uiStore';
import { P2P_LENDING_CONFIG, type P2PLoanOffer } from '../../../core/gameTypes.ai';
import { amountFromText, amountProblem } from '../../../core/math/amountDraft';
import { D, formatNumber } from '../../../core/math/format';
import { p2pBorrowMessage, p2pBorrowTerms, p2pOverpay } from '../../../core/systems/p2pTerms';
import { notify } from '../../../utils/notifications';
import { ActionButton, EmptyState, Field, Fold, Switch } from '../../ui';
import { daysText, dueText, loanStatus, overpayText, shortDate, vaultShortText } from './loanTexts';
import { ToVaultButton } from './ToVaultButton';
import type { TransferPreset } from './TransferModal';

/** Только для того, кто даёт: он ставку и назначает. Заёмщику цена названа переплатой — её можно сравнить с банком. */
const terms = (rate: number, days: number) => `${(rate * 100).toFixed(1)} % годовых · ${daysText(days)}`;

/** Одно действие с сейфом за раз: второе нажатие до ответа — это второй заём. */
function useVaultAction() {
  const fetchVault = useMarketStore((s) => s.fetchVault);
  const [busy, setBusy] = useState(false);
  const perform = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } finally {
      await fetchVault();
      setBusy(false);
    }
  };
  return { busy, perform };
}

function MarketSummary() {
  const stats = useAdvisorStore((s) => s.p2pStats);
  if (!stats) return null;
  return (
    <Fold title="Сводка по займам игроков">
      <p className="text-xs text-content-muted">
        Предложений: {stats.openOffers}, в них {formatNumber(D(stats.availableAmount))} ₡. Средняя ставка{' '}
        {(stats.averageRate * 100).toFixed(1)} % годовых. Всего сделок: {stats.totalLoans}. Комиссия выдачи — 1 % суммы, возврата —
        1 % процентов; сам долг возвращается полностью.
      </p>
    </Fold>
  );
}

/** «У игроков»: взять. */
export function BorrowFromPlayers({ onTransfer }: { onTransfer: (preset: TransferPreset) => void }) {
  const allOffers = useAdvisorStore((s) => s.p2pOffers);
  const ownIds = new Set(useAdvisorStore((s) => s.myP2POffers).map((offer) => offer.id));
  const setLoansTab = useUiStore((s) => s.setLoansTab);
  const reputation = useAdvisorStore((s) => s.p2pCreditScore);
  const borrowP2P = useAdvisorStore((s) => s.borrowP2P);
  const history = useAdvisorStore((s) => s.myLoansAsBorrower).filter((l) => l.status === 'paid');
  const vaultFree = D(useMarketStore((s) => s.vaultCredits.available));
  const { busy, perform } = useVaultAction();

  // Своё предложение стояло здесь с живой «Взять» и отказывало уже после вопроса.
  const offers = allOffers.filter((offer) => !ownIds.has(offer.id));
  const collateralOf = (offer: P2PLoanOffer) => p2pBorrowTerms(offer, 0).collateral;
  const refusal = (offer: P2PLoanOffer): string | null => {
    if (busy) return 'Ждём ответа…';
    if (reputation < offer.minCreditScore) return `Нужна репутация от ${offer.minCreditScore}, у вас ${reputation}.`;
    const collateral = collateralOf(offer);
    return collateral.gt(vaultFree) ? vaultShortText(collateral, vaultFree, ' для залога') : null;
  };

  const borrow = async (offer: P2PLoanOffer) => {
    // Залог — свои деньги, запертые в сейфе: таким долгом доход вклада не уменьшается. Без залога — уменьшается.
    const debt = offer.requiresCollateral ? D(0) : p2pBorrowTerms(offer, 0).total;
    const loss = incomeSummary(debt).debtCostPerHour.sub(incomeSummary().debtCostPerHour);
    // Сумма возврата, срок и залог — до нажатия «Взять заём», а не после (bigplan 71).
    const agreed = await askConfirm({
      title: `Взять ${formatNumber(D(offer.amount))} ₡ в долг?`,
      message: p2pBorrowMessage(offer, Date.now(), loss),
      confirmText: 'Взять заём',
    });
    if (!agreed) return;
    const result = await borrowP2P(offer.id, reputation);
    if (result.success) notify.success(`Заём получен: ${formatNumber(D(result.amountReceived || '0'))} ₡ в сейфе биржи`);
    else notify.error(result.error ?? 'Не удалось взять заём');
  };

  return (
    <div className="space-y-3">
      <h3 className="text-xs font-semibold text-content-secondary">Предложения займов</h3>
      {offers.length === 0 ? (
        <EmptyState title="Сейчас никто не даёт в долг" hint="Предложения появляются и уходят сами: список обновляется, пока вкладка открыта. Быстрее — кредит в банке." />
      ) : (
        <ul className="space-y-2">
          {offers.map((offer) => {
            const { total, collateral } = p2pBorrowTerms(offer, 0);
            const price = p2pOverpay(offer);
            return (
              <li key={offer.id} className="space-y-1.5 rounded-md border border-edge p-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <span className="font-mono text-sm font-semibold tabular-nums text-content-primary">{formatNumber(D(offer.amount))} ₡</span>
                  <span className="text-xs text-content-secondary">{overpayText(price.sum, price.percent, offer.termDays)}</span>
                </div>
                {/* Дата в этой строке была сроком самого предложения, а читалась как день возврата (bigplan 77). */}
                <p className="text-xs text-content-secondary">
                  Вернуть {formatNumber(total)} ₡ за {daysText(offer.termDays)}
                  {collateral.gt(0) ? ` · под залог ${formatNumber(collateral)} ₡` : ' · без залога'}
                </p>
                <p className="text-xs text-content-muted">
                  {offer.lenderName} · репутация от {offer.minCreditScore} · предложение открыто до {shortDate(offer.expiresAt)}
                </p>
                <ActionButton block tone="primary" reason={refusal(offer)} onClick={() => void perform(() => borrow(offer))}>
                  Взять
                </ActionButton>
                {!busy && reputation >= offer.minCreditScore && <ToVaultButton need={collateral} have={vaultFree} onTransfer={onTransfer} />}
              </li>
            );
          })}
        </ul>
      )}
      {allOffers.length > offers.length && (
        <p className="text-xs text-content-muted">
          Ваши предложения стоят на вкладке{' '}
          <button type="button" className="place-link" onClick={() => setLoansTab('lent')}>«Я дал в долг»</button>.
        </p>
      )}
      <p className="text-xs text-content-muted">
        Ваша репутация заёмщика <span className="font-mono tabular-nums text-content-secondary">{reputation}</span>: её видят игроки, рейтинг в банке
        на неё не влияет. Начинается с 500, каждый возвращённый заём +10, просрочка снижает. Деньги приходят в сейф биржи.
      </p>
      {history.length > 0 && (
        <Fold title="Возвращённые займы" note={history.length}>
          <ul className="space-y-1 text-xs text-content-muted">
            {history.map((loan) => (
              <li key={loan.id} className="flex justify-between gap-2">
                <span className="truncate">{loan.lenderName || 'Игрок'}</span>
                <span className="shrink-0 font-mono tabular-nums">{formatNumber(D(loan.principal))} ₡</span>
              </li>
            ))}
          </ul>
        </Fold>
      )}
      <MarketSummary />
    </div>
  );
}

// Залог включён сразу: без него долг не взыскивает никто, и это решение игрок должен принять сам (bigplan 77).
const FORM = { amount: '10000', rate: '10', days: '30', reputation: '500', collateral: true };

/** «Я дал в долг»: выданное, запросы и своё предложение. */
export function LendToPlayers({ onTransfer }: { onTransfer: (preset: TransferPreset) => void }) {
  const requests = useAdvisorStore((s) => s.p2pRequests);
  const myOffers = useAdvisorStore((s) => s.myP2POffers);
  const given = useAdvisorStore((s) => s.myLoansAsLender);
  const fundRequest = useAdvisorStore((s) => s.fundP2PRequest);
  const createOffer = useAdvisorStore((s) => s.createP2POffer);
  const cancelOffer = useAdvisorStore((s) => s.cancelP2POffer);
  const vaultFree = D(useMarketStore((s) => s.vaultCredits.available));
  const { busy, perform } = useVaultAction();
  const [form, setForm] = useState(FORM);

  const amount = amountFromText(form.amount);
  const rate = Number(form.rate.replace(',', '.')) / 100;
  const days = Math.round(Number(form.days));
  const reputation = Math.round(Number(form.reputation));
  const profit = amount.mul(rate > 0 && days > 0 ? rate * (days / 365) : 0);
  const { MIN_LOAN_AMOUNT, MAX_LOAN_AMOUNT, MIN_INTEREST_RATE, MAX_INTEREST_RATE, MIN_TERM_DAYS, MAX_TERM_DAYS } = P2P_LENDING_CONFIG;
  const within = (value: number, min: number, max: number) => value >= min && value <= max;
  const problem =
    busy ? 'Ждём ответа…'
    : amount.lte(0) ? amountProblem(form.amount)
    : amount.lt(MIN_LOAN_AMOUNT) || amount.gt(MAX_LOAN_AMOUNT) ? `Сумма — от ${formatNumber(D(MIN_LOAN_AMOUNT))} до ${formatNumber(D(MAX_LOAN_AMOUNT))} ₡.`
    : !within(rate, MIN_INTEREST_RATE, MAX_INTEREST_RATE) ? `Ставка — от ${MIN_INTEREST_RATE * 100} до ${MAX_INTEREST_RATE * 100} % годовых.`
    : !within(days, MIN_TERM_DAYS, MAX_TERM_DAYS) ? `Срок — от ${MIN_TERM_DAYS} до ${MAX_TERM_DAYS} дней.`
    : !within(reputation, 300, 850) ? 'Репутация — от 300 до 850.'
    : amount.gt(vaultFree) ? vaultShortText(amount, vaultFree)
    : null;
  // С чем сравнить свои проценты: вклад с той же суммы за час даёт больше, чем заём за месяц (bigplan 77).
  const onSavings = days > 0 ? extraIncomePerHour({ kind: 'vault' }, amount).mul(24 * days) : D(0);

  const active = given.filter((l) => l.status === 'active').sort((a, b) => a.dueDate - b.dueDate);
  const past = given.filter((l) => l.status !== 'active');
  const open = myOffers.filter((o) => o.status === 'open');

  const create = async () => {
    const result = await createOffer(amount.toString(), rate, days, reputation, form.collateral);
    if (!result.success) return notify.error(result.error ?? 'Не удалось создать предложение');
    // Второе нажатие по той же форме создавало такое же предложение и замораживало ещё столько же.
    setForm((prev) => ({ ...prev, amount: '' }));
    notify.success(`Предложение создано: ${formatNumber(amount)} ₡ заморожено, пока заём не возьмут или вы не отмените`);
  };
  const field = (key: 'amount' | 'rate' | 'days' | 'reputation', label: string) => (
    <Field label={label}>
      <input
        type="text"
        inputMode="decimal"
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        className="hud-touch w-full px-2 py-1.5 font-mono text-sm tabular-nums"
      />
    </Field>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-content-muted">
          В долг дают из сейфа биржи: там <span className="font-mono tabular-nums text-content-secondary">{formatNumber(vaultFree)}</span> ₡
        </p>
        <button type="button" className="btn hud-touch text-xs" onClick={() => onTransfer({ from: 'cash', to: 'vault' })}>
          Перевести в сейф
        </button>
      </div>

      {active.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold text-content-secondary">Вам должны</h3>
          {active.map((loan) => (
            <div key={loan.id} className="rounded-md border border-edge p-2 text-xs text-content-muted">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-semibold text-content-primary">{loan.borrowerName}</span>
                <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-accent">{formatNumber(D(loan.remainingBalance))} ₡</span>
              </div>
              Выдано {formatNumber(D(loan.principal))} ₡ {D(loan.collateralCredits ?? '0').gt(0) ? 'под залог' : 'без залога'} · вернёт до{' '}
              {shortDate(loan.dueDate)}, <span className={dueText(loan.dueDate).late ? 'text-danger' : undefined}>{dueText(loan.dueDate).text}</span> ·
              процентов получено {formatNumber(D(loan.interestPaid))} ₡
            </div>
          ))}
        </section>
      )}

      <section className="space-y-2">
        <h3 className="text-xs font-semibold text-content-secondary">Просят в долг</h3>
        {requests.length === 0 ? (
          <p className="text-xs text-content-muted">Сейчас никто не просит. Предложите деньги сами — форма ниже.</p>
        ) : (
          requests.map((request) => (
            <div key={request.id} className="space-y-1.5 rounded-md border border-edge p-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-mono text-sm font-semibold tabular-nums text-content-primary">{formatNumber(D(request.amount))} ₡</span>
                <span className="shrink-0 text-xs text-content-secondary">{terms(request.interestRate, request.termDays)}</span>
              </div>
              <p className="text-xs text-content-muted">
                {request.borrowerName}: {request.purpose}. Возврат обеспечен резервом гильдии · до {shortDate(request.expiresAt)}
              </p>
              <ActionButton
                block
                tone="primary"
                reason={busy ? 'Ждём ответа…' : D(request.amount).gt(vaultFree) ? vaultShortText(D(request.amount), vaultFree) : null}
                onClick={() =>
                  void perform(async () => {
                    const result = await fundRequest(request.id);
                    if (result.success) notify.success(`Заём выдан: ${request.borrowerName}, ${formatNumber(D(request.amount))} ₡`);
                    else notify.error(result.error ?? 'Не удалось выдать заём');
                  })
                }
              >
                Дать в долг
              </ActionButton>
              {!busy && <ToVaultButton need={D(request.amount)} have={vaultFree} onTransfer={onTransfer} />}
            </div>
          ))
        )}
      </section>

      {open.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold text-content-secondary">Ваши предложения ждут заёмщика</h3>
          {open.map((offer) => (
            <div key={offer.id} className="flex items-center justify-between gap-2 rounded-md border border-edge p-2 text-xs text-content-muted">
              <span>
                <span className="font-mono text-sm font-semibold tabular-nums text-content-primary">{formatNumber(D(offer.amount))} ₡</span>{' '}
                {terms(offer.interestRate, offer.termDays)}
              </span>
              <button
                type="button"
                disabled={busy}
                className="btn hud-touch shrink-0 text-xs"
                onClick={() =>
                  void perform(async () => {
                    const result = await cancelOffer(offer.id);
                    if (result.success) notify.success(`Предложение отменено: ${formatNumber(D(offer.amount))} ₡ вернулось в сейф биржи`);
                    else notify.error(result.error ?? 'Не удалось отменить предложение');
                  })
                }
              >
                Отменить
              </button>
            </div>
          ))}
        </section>
      )}

      <section className="space-y-2 rounded-md border border-edge p-2">
        <h3 className="text-xs font-semibold text-content-secondary">Предложить свои деньги</h3>
        <div className="grid grid-cols-2 gap-2">
          {field('amount', 'Сумма, ₡')}
          {field('rate', '% годовых')}
          {field('days', 'Дней')}
          {field('reputation', 'Репутация от')}
        </div>
        <Switch
          checked={form.collateral}
          onChange={(collateral) => setForm({ ...form, collateral })}
          hint={
            form.collateral ? (
              'Заёмщик замораживает всю сумму долга: не вернёт — вы получите её из залога.'
            ) : (
              <span className="text-warning">Без залога долг могут не вернуть: игра его не взыщет.</span>
            )
          }
        >
          Под залог
        </Switch>
        <p className="text-xs text-content-muted">
          {amount.gt(0) && `Вернётся ${formatNumber(amount.add(profit))} ₡, из них ваши проценты +${formatNumber(profit)} ₡ до комиссии.`}
          {onSavings.gt(0) && ` На вкладе та же сумма за это время принесёт до ${formatNumber(onSavings)} ₡.`} Деньги замораживаются, пока заём
          не возьмут или вы не отмените.
        </p>
        <ActionButton block tone="primary" reason={problem} onClick={() => void perform(create)}>
          {amount.gt(0) ? `Предложить ${formatNumber(amount)} ₡` : 'Предложить'}
        </ActionButton>
        {!busy && amount.lte(MAX_LOAN_AMOUNT) && <ToVaultButton need={amount} have={vaultFree} onTransfer={onTransfer} />}
      </section>

      {(past.length > 0 || myOffers.length > open.length) && (
        <Fold title="История">
          <ul className="space-y-1 text-xs text-content-muted">
            {past.map((loan) => (
              <li key={loan.id} className="flex justify-between gap-2">
                <span className="truncate">{loan.borrowerName}</span>
                <span className="shrink-0">
                  <span className="font-mono tabular-nums">{formatNumber(D(loan.principal))}</span> ₡ ·{' '}
                  <span className={loanStatus(loan.status).tone}>{loanStatus(loan.status).text}</span>
                </span>
              </li>
            ))}
            {myOffers.filter((o) => o.status !== 'open' && o.status !== 'active').map((offer) => (
              <li key={offer.id} className="flex justify-between gap-2">
                <span>Предложение от {shortDate(offer.createdAt)}</span>
                <span className="shrink-0">
                  <span className="font-mono tabular-nums">{formatNumber(D(offer.amount))}</span> ₡ ·{' '}
                  <span className={loanStatus(offer.status).tone}>{loanStatus(offer.status).text}</span>
                </span>
              </li>
            ))}
          </ul>
        </Fold>
      )}
      <MarketSummary />
    </div>
  );
}
