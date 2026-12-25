/**
 * «Перевести»: откуда, куда, сколько (bigplan 73).
 *
 * Одно окно вместо пополнения счёта, вывода со счёта, двух форм вклада, формы «Сейф кредитования» и кредитной
 * половины сейфа биржи. Правила — `core/systems/moneyTransfer.ts`, деньги двигает `features/moneyTransfer.ts`.
 */
import { useEffect, useState } from 'react';
import { amountFromText, amountProblem, amountToText, snapToAll } from '../../../core/math/amountDraft';
import { D, formatNumber } from '../../../core/math/format';
import { MONEY_PLACES, MONEY_PLACE_LABEL, transferLimit, transferRefusal, type MoneyFacts, type MoneyPlace } from '../../../core/systems/moneyTransfer';
import { moneyFacts, transferMoney } from '../../../features/moneyTransfer';
import { notify } from '../../../utils/notifications';
import { ActionButton, Alert, Modal } from '../../ui';
import { AmountRow } from './MoneyForm';

export interface TransferPreset {
  from: MoneyPlace;
  to: MoneyPlace;
  /** Сколько нужно: «не хватает на платёж» открывает окно сразу с этой суммой. */
  amount?: string;
}

/** Касса растёт каждый тик, поэтому остатки читаем по таймеру, а не подпиской. */
const REFRESH_MS = 1000;

function useMoneyFacts(): [MoneyFacts, () => void] {
  const [facts, setFacts] = useState(moneyFacts);
  useEffect(() => {
    const timer = setInterval(() => setFacts(moneyFacts()), REFRESH_MS);
    return () => clearInterval(timer);
  }, []);
  return [facts, () => setFacts(moneyFacts())];
}

function PlaceRow({
  title,
  value,
  onChange,
  facts,
}: {
  title: string;
  value: MoneyPlace;
  onChange: (place: MoneyPlace) => void;
  facts: MoneyFacts;
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-semibold text-content-secondary">{title}</legend>
      <div className="grid grid-cols-2 gap-1">
        {MONEY_PLACES.map((place) => {
          const sum = facts[place];
          return (
            <button
              key={place}
              type="button"
              aria-pressed={value === place}
              onClick={() => onChange(place)}
              className={`hud-touch flex items-baseline justify-between gap-2 rounded-md border px-2 py-1.5 text-left text-xs ${
                value === place ? 'border-accent bg-accent/10 text-content-primary' : 'border-edge text-content-secondary hover:border-edge-strong'
              }`}
            >
              <span className="truncate">{MONEY_PLACE_LABEL[place]}</span>
              <span className="shrink-0 font-mono tabular-nums">{sum ? formatNumber(sum) : '…'}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function TransferModal({
  preset,
  onClose,
  onDone,
}: {
  preset: TransferPreset;
  onClose: () => void;
  /** Перевели столько: форма под окном подставит сумму сама. */
  onDone?: (amount: string) => void;
}) {
  const [from, setFrom] = useState(preset.from);
  const [to, setTo] = useState(preset.to);
  const [text, setText] = useState(preset.amount ? amountToText(D(preset.amount).add(0.01)) : '');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'warning' | 'danger'; text: string } | null>(null);
  const [facts, refresh] = useMoneyFacts();

  // Второе место, равное первому, — не ошибка игрока, а повод поменять их местами.
  const chooseFrom = (place: MoneyPlace) => {
    if (place === to) setTo(from);
    setFrom(place);
    setNote(null);
  };
  const chooseTo = (place: MoneyPlace) => {
    if (place === from) setFrom(to);
    setTo(place);
    setNote(null);
  };

  const limit = transferLimit(from, to, facts);
  const amount = snapToAll(amountFromText(text), limit.max);
  const unread = text.trim() !== '' && amount.lte(0) && limit.max.gt(0) ? amountProblem(text) : null;
  const reason = busy ? 'Переводим…' : (unread ?? transferRefusal(from, to, amount, facts));

  const submit = async () => {
    setBusy(true);
    setNote(null);
    try {
      const result = await transferMoney(from, to, amount);
      if (result.state === 'done') {
        // Удалось — окно закрывается: новые суммы видны в полосе счетов под ним.
        notify.success(result.message);
        onDone?.(amountToText(amount));
        onClose();
        return;
      }
      setNote({ tone: result.state === 'partial' ? 'warning' : 'danger', text: result.message });
    } finally {
      setBusy(false);
      refresh();
    }
  };

  return (
    <Modal open onClose={onClose} title="Перевести" size="sm">
      <div className="space-y-3 p-3">
        <PlaceRow title="Откуда" value={from} onChange={chooseFrom} facts={facts} />
        <PlaceRow title="Куда" value={to} onChange={chooseTo} facts={facts} />
        <div>
          <div className="mb-1 text-xs font-semibold text-content-secondary">
            Сколько <span className="font-normal text-content-muted">— можно до {formatNumber(limit.max)} ₡</span>
          </div>
          <AmountRow value={text} onChange={setText} max={limit.max} label="Сумма перевода" />
        </div>
        {limit.note && limit.max.gt(0) && <p className="text-xs text-content-muted">{limit.note}</p>}
        <ActionButton block tone="primary" reason={reason} onClick={() => void submit()}>
          {amount.gt(0) ? `Перевести ${formatNumber(amount)} ₡` : 'Перевести'}
        </ActionButton>
        {note && <Alert tone={note.tone}>{note.text}</Alert>}
        <p className="text-xs text-content-muted">
          Из кассы базы строят и торгуют на «Торговле». Из сейфа биржи — сделки и займы с игроками: он переживает
          престиж, а касса, счёт и вклад — нет.
        </p>
      </div>
    </Modal>
  );
}
