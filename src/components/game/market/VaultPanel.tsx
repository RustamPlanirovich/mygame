/**
 * СЕЙФ БИРЖИ.
 *
 * Единственная дверь между базой и биржей. Всё, что внутри сейфа, сервер считает сам и умеет доказать журналом;
 * всё, что снаружи, живёт у клиента. Поэтому здесь ровно две операции — «внести» и «забрать», — и обе меняют
 * И сейф, И партию одной транзакцией на сервере: src/features/vaultBridge.ts.
 *
 * Кредиты переводит общее окно «Перевести» (то же, что в «Финансах»), товар — форма ниже (bigplan 73).
 */

import { useEffect, useState } from 'react';
import { useMarketStore } from '../../../features/marketStore';
import { useSaveSession } from '../../../features/saveRevision';
import { formatAmount, formatExactAmount } from '../../../features/marketEscrow';
import { MARKET_CONSTANTS } from '../../../core/gameTypes.market';
import { D } from '../../../core/math/format';
import { ActionButton, Alert } from '../../ui';
import { TransferModal, type TransferPreset } from '../finance/TransferModal';
import { VaultGoods } from './VaultGoods';
import { VaultLedger } from './VaultLedger';
import { vaultResourceName } from './resourceLabels';

/** Как часто перечитывать сейф, пока вкладка открыта. */
const VAULT_POLL_MS = 20_000;

export function VaultPanel() {
  const credits = useMarketStore((s) => s.vaultCredits);
  const vaultError = useMarketStore((s) => s.vaultError);
  const fetchVault = useMarketStore((s) => s.fetchVault);
  const fetchPendingWithdrawals = useMarketStore((s) => s.fetchPendingWithdrawals);
  /** Операция, на которую сервер не ответил: до ответа начинать новую нельзя. */
  const waitingOp = useSaveSession((s) => (s.vaultOp?.lost ? s.vaultOp : null));
  const [transfer, setTransfer] = useState<TransferPreset | null>(null);

  useEffect(() => {
    fetchVault();
    fetchPendingWithdrawals();
    /*
     * Пока вкладка открыта — периодическое обновление. Сейф меняют не только
     * действия игрока: исполнение его заявки чужой зачисляет выручку прямо в сейф,
     * и без опроса игрок увидел бы это только при следующем открытии.
     * Незавершённые выводы опрашивает useMarketTransactions (каждые 10 с).
     */
    const timer = setInterval(fetchVault, VAULT_POLL_MS);
    return () => clearInterval(timer);
  }, [fetchVault, fetchPendingWithdrawals]);

  // Операция без ответа решилась — в сейфе могли измениться остатки.
  const waitingId = waitingOp?.id;
  useEffect(() => {
    if (!waitingId) return;
    return () => void fetchVault();
  }, [waitingId, fetchVault]);

  return (
    <div className="space-y-3">
      <p className="text-xs text-content-muted">
        Игроки торгуют только тем, что лежит в сейфе. Он переживает престиж — склад и касса нет.
      </p>

      {vaultError && <Alert tone="danger" title="Сейф недоступен">{vaultError}</Alert>}
      {waitingOp && (
        <Alert tone="warning" title="Ждём ответа сервера">
          {vaultResourceName(waitingOp.resource)}: {formatAmount(waitingOp.amount)}. Пока связи нет, неизвестно,
          прошла ли операция. Игра узнает это сама; закрыть страницу можно.
        </Alert>
      )}
      <PendingWithdrawals waiting={waitingOp !== null} />

      <section className="space-y-2 rounded-md border border-edge p-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-content-muted">
          <span className="text-sm font-semibold text-content-primary">Кредиты</span>
          <span>
            свободно{' '}
            <span className="font-mono text-sm font-semibold tabular-nums text-accent" title={formatExactAmount(credits.available)}>
              {formatAmount(credits.available)} ₡
            </span>
            {D(credits.locked).gt(0) && ` · заморожено ${formatAmount(credits.locked)} ₡`}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <ActionButton block tone="primary" onClick={() => setTransfer({ from: 'cash', to: 'vault' })}>
            Внести из кассы…
          </ActionButton>
          <ActionButton
            block
            tone="info"
            reason={D(credits.available).lt(0.01) ? 'Свободных кредитов нет.' : null}
            onClick={() => setTransfer({ from: 'vault', to: 'cash' })}
          >
            Забрать в кассу…
          </ActionButton>
        </div>
      </section>

      <VaultGoods waiting={waitingOp !== null} />
      <VaultLedger />

      <p className="text-xs text-content-muted">
        «Заморожено» — держат ваши заявки, предложения и займы: вернётся, если их отменить. За одну операцию — не
        больше {formatAmount(MARKET_CONSTANTS.VAULT_MAX_OPERATION)} и {MARKET_CONSTANTS.VAULT_MAX_DECIMALS} знаков
        после запятой.
      </p>

      {transfer && <TransferModal preset={transfer} onClose={() => setTransfer(null)} />}
    </div>
  );
}

/** Выводы, начатые старой версией игры: из сейфа ушли, на базу не пришли. */
function PendingWithdrawals({ waiting }: { waiting: boolean }) {
  const pending = useMarketStore((s) => s.pendingWithdrawals);
  const loading = useMarketStore((s) => s.withdrawalsLoading);
  const busy = useMarketStore((s) => s.vaultBusy);
  const settle = useMarketStore((s) => s.settlePendingWithdrawals);
  const [note, setNote] = useState<{ tone: 'accent' | 'warning'; text: string } | null>(null);

  const run = async () => {
    const { settled } = await settle();
    setNote(
      settled > 0
        ? { tone: 'accent', text: `Дочислено выводов: ${settled}.` }
        : { tone: 'warning', text: 'Ничего дочислить не удалось — попробуйте ещё раз.' },
    );
  };

  return (
    <>
      {pending.length > 0 && (
        <Alert tone="warning" title="Есть незавершённые выводы">
          <p>
            Они начаты до обновления игры: из сейфа уже списаны, а на базу не пришли. «Забрать» начислит их в партию,
            которая открыта сейчас.
          </p>
          <ul className="my-1 space-y-0.5 font-mono text-xs tabular-nums">
            {pending.map((w) => (
              <li key={w.id}>
                {vaultResourceName(w.resource)}: {formatAmount(w.amount)}
              </li>
            ))}
          </ul>
          <ActionButton
            tone="primary"
            reason={loading || busy ? 'Забираем…' : waiting ? 'Ждём ответа сервера по прошлой операции.' : null}
            onClick={() => void run()}
          >
            Забрать
          </ActionButton>
        </Alert>
      )}
      {note && (
        <Alert tone={note.tone} onDismiss={() => setNote(null)}>
          {note.text}
        </Alert>
      )}
    </>
  );
}
