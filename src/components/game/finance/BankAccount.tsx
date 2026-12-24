/**
 * BankAccount - Компонент банковского счёта
 * Управление балансом и сберегательным счётом
 */

import { memo, useState } from 'react';
import Decimal from 'break_eternity.js';
import { incomeSummary, useFinanceStore } from '../../../features/financeStore';
import { formatNumber, D } from '../../../core/math/format';
import { FINANCE_CONFIG } from '../../../core/gameTypes.finance';
import { pledgedSavings } from '../../../utils/loanCalculator';
import { OFFLINE_MAX_SECONDS } from '../../../core/systems/offlineProgress';
import { Alert, Panel, Stat } from '../../ui';

interface BankAccountProps {
  creditsBalance: Decimal;
  onTransfer: (amount: Decimal, direction: 'toBank' | 'fromBank') => void;
}

const QUICK_PERCENTS = [10, 25, 50, 100];

/**
 * «0.050» → «0.05», «14.0» → «14»: хвост из нулей в подписи ставки только шумит.
 * Нули режем ТОЛЬКО после точки — иначе «100.0» превратилось бы в «10».
 */
const trimZeros = (value: number, decimals: number) => {
  const text = value.toFixed(decimals);
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
};

/*
 * memo со сравнением по ЗНАЧЕНИЮ: tick() отдаёт новый экземпляр Decimal каждые 50 мс,
 * даже когда сумма не изменилась, поэтому сравнение по ссылке (memo по умолчанию)
 * не отсекло бы ни одного рендера.
 */
export const BankAccount = memo(
  BankAccountImpl,
  (prev, next) =>
    prev.onTransfer === next.onTransfer && prev.creditsBalance.eq(next.creditsBalance),
);

function BankAccountImpl({ creditsBalance, onTransfer }: BankAccountProps) {
  const [depositAmount, setDepositAmount] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('');

  // Используем селекторы для правильного отслеживания изменений
  const bank = useFinanceStore(s => s.bank);
  const depositToSavings = useFinanceStore(s => s.depositToSavings);
  const withdrawFromSavings = useFinanceStore(s => s.withdrawFromSavings);
  const loans = useFinanceStore(s => s.loans);

  // Залог по кредитам лежит на этом же вкладе, но снять его до погашения нельзя.
  const pledged = pledgedSavings(loans);
  const freeSavings = D(bank.savingsBalance).sub(pledged).max(0);

  const handleDeposit = () => {
    const amount = D(depositAmount || '0');
    if (amount.gt(0) && amount.lte(creditsBalance)) {
      // Сначала переводим в банк, потом на сберегательный
      onTransfer(amount, 'toBank');
      depositToSavings(amount);
      setDepositAmount('');
    }
  };

  const handleWithdraw = () => {
    const amount = D(withdrawAmount || '0');
    if (withdrawFromSavings(amount)) {
      onTransfer(amount, 'fromBank');
      setWithdrawAmount('');
    }
  };

  const handleQuickDeposit = (percent: number) => {
    const amount = creditsBalance.mul(percent / 100);
    if (amount.gt(0)) {
      onTransfer(amount, 'toBank');
      depositToSavings(amount);
    }
  };

  const handleQuickWithdraw = (percent: number) => {
    const amount = freeSavings.mul(percent / 100);
    if (withdrawFromSavings(amount)) {
      onTransfer(amount, 'fromBank');
    }
  };

  // Ставка за час — та же мера, что у фондов и дивидендов: иначе их не сравнить (bigplan 72).
  const periodsPerHour = (60 * 60 * 1000) / FINANCE_CONFIG.INTEREST_INTERVAL_MS;
  const hourlyRatePercent = trimZeros(bank.interestRate * periodsPerHour * 100, 2);

  // Проценты капают только на тело вклада и за вычетом долгов — ровно то, что начислит стор.
  const principalCap = D(FINANCE_CONFIG.SAVINGS_INTEREST_PRINCIPAL_CAP);
  const savings = D(bank.savingsBalance);
  const { vaultPerHour, debtCostPerHour } = incomeSummary();
  const perPeriodIncome = vaultPerHour.div(periodsPerHour);
  const capReached = savings.gt(principalCap);
  const offlineHours = Math.floor(OFFLINE_MAX_SECONDS / 3600);

  return (
    <div className="space-y-4">
      {/* Информация о счёте */}
      <Panel title="🏦 Банковский счёт" bodyClassName="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div className="card">
            <Stat
              label="Расчётный счёт"
              value={`${formatNumber(D(bank.balance))} ₡`}
              tone="info"
              hint="Доходы от акций/фондов"
            />
          </div>

          <div className="card">
            <Stat
              label="Сберегательный счёт"
              value={`${formatNumber(D(bank.savingsBalance))} ₡`}
              tone="accent"
              hint={`+${formatNumber(perPeriodIncome)} ₡ каждые 5 мин`}
            />
          </div>
        </div>

        {/* Кредиты из игры */}
        <div className="card border-yellow-500/30">
          <div className="flex items-center justify-between gap-3">
            <Stat
              label="Кредиты в игре"
              value={`${formatNumber(creditsBalance)} ₡`}
              tone="warning"
            />
            <div className="text-xs text-slate-500 max-w-32 text-right">
              Основной баланс из вашей колонии
            </div>
          </div>
        </div>

        {/* Информация о процентах */}
        <div className="card bg-gradient-to-r from-emerald-900/50 to-teal-900/50">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-emerald-400 font-medium">Процентная ставка</div>
              <div className="text-sm text-slate-400">
                Начисление каждые 5 минут на первые{' '}
                <span className="font-mono tabular-nums">{formatNumber(principalCap)}</span> ₡
              </div>
            </div>
            <div className="text-right">
              <div className="font-mono text-2xl font-bold tabular-nums text-emerald-400">
                {hourlyRatePercent}%
              </div>
              <div className="text-sm text-slate-400">в час</div>
            </div>
          </div>
        </div>

        {debtCostPerHour.gt(0) && (
          <Alert tone="warning">
            Долги вычитаются из вложенного — сначала из самого доходного. Сейчас это{' '}
            <span className="font-mono tabular-nums">−{formatNumber(debtCostPerHour)}</span> ₡ в час:
            верните долг банку или игрокам, и доход вернётся.
          </Alert>
        )}

        {/* Статистика */}
        {/* Подписи укорочены: «Всего заработано» в треть панели не помещалось */}
        <div className="grid grid-cols-3 gap-1.5">
          <div className="card">
            <Stat
              label="Заработано"
              value={`+${formatNumber(D(bank.stats.totalInterestEarned))} ₡`}
              tone="accent"
              align="center"
            />
          </div>
          <div className="card">
            <Stat
              label="Внесено"
              value={`${formatNumber(D(bank.stats.totalDeposited))} ₡`}
              align="center"
            />
          </div>
          <div className="card">
            <Stat
              label="Снято"
              value={`${formatNumber(D(bank.stats.totalWithdrawn))} ₡`}
              align="center"
            />
          </div>
        </div>
      </Panel>

      {/* Пополнение расчётного счёта из кредитов игры */}
      <Panel title="📤 Пополнить расчётный счёт" className="border-yellow-500/30">
        <p className="text-sm text-slate-400 mb-3">
          Переведите кредиты из колонии на расчётный счёт для покупки акций и фондов
        </p>
        <div className="flex gap-2 mb-2">
          {QUICK_PERCENTS.map(percent => (
            <button
              key={percent}
              type="button"
              onClick={() => {
                const amount = creditsBalance.mul(percent / 100);
                if (amount.gt(0)) {
                  onTransfer(amount, 'toBank');
                }
              }}
              disabled={creditsBalance.lte(0)}
              className="btn flex-1 font-mono tabular-nums"
            >
              {percent}%
            </button>
          ))}
        </div>
        <div className="text-xs text-slate-500 text-center">
          Доступно: <span className="font-mono tabular-nums">{formatNumber(creditsBalance)}</span> ₡
        </div>
      </Panel>

      {/* Вывод с расчётного счёта в кредиты игры */}
      {D(bank.balance).gt(0) && (
        <Panel title="💸 Вывести в кредиты игры" className="border-blue-500/30">
          <p className="text-sm text-slate-400 mb-3">
            Переведите средства с расчётного счёта в основные кредиты колонии
          </p>
          <button
            type="button"
            onClick={() => {
              const currentBalance = D(bank.balance);
              if (currentBalance.gt(0)) {
                onTransfer(currentBalance, 'fromBank');
              }
            }}
            className="btn-info btn-block"
          >
            Вывести всё ({formatNumber(D(bank.balance))} ₡)
          </button>
        </Panel>
      )}

      {/* Депозит */}
      <Panel title="📥 Внести на сберегательный">
        <div className="flex gap-2 mb-3">
          <input
            type="number"
            value={depositAmount}
            onChange={(e) => setDepositAmount(e.target.value)}
            placeholder="Сумма"
            className="flex-1 px-3 py-2"
          />
          <button
            type="button"
            onClick={handleDeposit}
            disabled={!depositAmount || D(depositAmount).lte(0) || D(depositAmount).gt(creditsBalance)}
            className="btn-primary"
          >
            Внести
          </button>
        </div>

        <div className="flex gap-2">
          {QUICK_PERCENTS.map(percent => (
            <button
              key={percent}
              type="button"
              onClick={() => handleQuickDeposit(percent)}
              disabled={creditsBalance.lte(0)}
              className="btn flex-1 font-mono tabular-nums"
            >
              {percent}%
            </button>
          ))}
        </div>
      </Panel>

      {/* Снятие */}
      <Panel title="📤 Снять со сберегательного">
        {pledged.gt(0) && (
          <p className="mb-3 text-sm text-slate-400">
            В залоге по кредитам <span className="font-mono tabular-nums">{formatNumber(pledged)}</span> ₡,
            свободно <span className="font-mono tabular-nums">{formatNumber(freeSavings)}</span> ₡
          </p>
        )}
        <div className="flex gap-2 mb-3">
          <input
            type="number"
            value={withdrawAmount}
            onChange={(e) => setWithdrawAmount(e.target.value)}
            placeholder="Сумма"
            className="flex-1 px-3 py-2"
          />
          <button
            type="button"
            onClick={handleWithdraw}
            disabled={!withdrawAmount || D(withdrawAmount).lte(0) || D(withdrawAmount).gt(freeSavings)}
            className="btn-info"
          >
            Снять
          </button>
        </div>

        <div className="flex gap-2">
          {QUICK_PERCENTS.map(percent => (
            <button
              key={percent}
              type="button"
              onClick={() => handleQuickWithdraw(percent)}
              disabled={freeSavings.lte(0)}
              className="btn flex-1 font-mono tabular-nums"
            >
              {percent}%
            </button>
          ))}
        </div>
      </Panel>

      {/* Информация */}
      <Panel title="ℹ️ Информация">
        <ul className="space-y-1 list-disc list-inside text-sm text-slate-400">
          <li>Проценты начисляются автоматически каждые 5 минут</li>
          <li>Новый взнос начинает приносить доход со следующего начисления</li>
          <li>
            Доход идёт с первых{' '}
            <span className="font-mono tabular-nums">{formatNumber(principalCap)}</span> ₡ вклада —
            {capReached
              ? ' ваш вклад уже выше потолка, излишек просто хранится'
              : ' сверх этой суммы деньги просто хранятся'}
          </li>
          <li>
            За время отсутствия начисляется не больше, чем за{' '}
            <span className="font-mono tabular-nums">{offlineHours}</span> ч — как и у офлайн-добычи
          </li>
          <li>Взятое в долг доход не приносит: долги банку и игрокам вычитаются из вклада, акций и фондов</li>
          <li>Сбережения защищены и не используются для покупок</li>
          <li>Снять можно в любой момент без штрафов — всё, кроме залога по кредитам</li>
        </ul>
      </Panel>
    </div>
  );
}
