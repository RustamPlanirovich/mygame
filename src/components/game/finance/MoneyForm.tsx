/**
 * Одна форма денег на «Вклад» и фонды: сумма, доли, кнопка с числом и причина отказа под ней (bigplan 73).
 *
 * На каждой вкладке стояла своя: где-то проценты срабатывали с одного касания, где-то нет, а серая кнопка молчала.
 * Здесь доли только заполняют поле — деньги двигает одна кнопка, и на ней написано сколько.
 */
import { useId, useState, type ReactNode } from 'react';
import type Decimal from 'break_eternity.js';
import { amountFromText, amountToText, snapToAll } from '../../../core/math/amountDraft';
import { formatNumber } from '../../../core/math/format';
import { ActionButton } from '../../ui';

const PARTS = [
  { label: '25 %', share: 0.25 },
  { label: '50 %', share: 0.5 },
  { label: 'Всё', share: 1 },
] as const;

/** Поле суммы с долями. Своё состояние не держит: сумму помнит форма. */
export function AmountRow({
  value,
  onChange,
  max,
  placeholder,
  label,
}: {
  value: string;
  onChange: (text: string) => void;
  max: Decimal;
  placeholder?: string;
  label: string;
}) {
  return (
    <div className="space-y-1.5">
      <input
        type="text"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder ?? 'Сумма, ₡'}
        aria-label={label}
        className="hud-touch w-full min-w-0 px-2 py-1.5 font-mono text-sm tabular-nums"
      />
      <div className="flex gap-1">
        {PARTS.map(({ label: text, share }) => (
          <button
            key={text}
            type="button"
            disabled={max.lte(0)}
            onClick={() => onChange(amountToText(share === 1 ? max : max.mul(share)))}
            className="btn hud-touch min-w-0 flex-1 px-1 text-xs"
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

export function MoneyForm({
  title,
  have,
  max,
  action,
  tone = 'primary',
  placeholder,
  refusal,
  note,
  onSubmit,
}: {
  title: string;
  /** Откуда берём и сколько там: «в кассе 24.4K ₡». */
  have: ReactNode;
  max: Decimal;
  /** Подпись кнопки без суммы: «Внести». Сумму допишет форма. */
  action: string;
  tone?: 'default' | 'primary' | 'info';
  placeholder?: string;
  /** Почему эту сумму провести нельзя; null — можно. Пустое поле форма объясняет сама. */
  refusal?: (amount: Decimal) => string | null;
  note?: (amount: Decimal) => ReactNode;
  /** true — прошло, поле очищается. */
  onSubmit: (amount: Decimal) => boolean;
}) {
  const [text, setText] = useState('');
  const titleId = useId();
  const amount = snapToAll(amountFromText(text), max);
  const empty = amount.lte(0);
  const reason =
    max.lte(0) || !empty
      ? (refusal?.(amount) ?? (amount.gt(max) ? `Можно до ${formatNumber(max)} ₡.` : max.lte(0) ? 'Здесь пока пусто.' : null))
      : 'Укажите сумму.';

  return (
    <div role="group" aria-labelledby={titleId} className="min-w-0 space-y-1.5 rounded-md border border-edge p-2">
      <div>
        <div id={titleId} className="text-xs font-semibold text-content-primary">{title}</div>
        <div className="text-xs text-content-muted">{have}</div>
      </div>
      <AmountRow value={text} onChange={setText} max={max} placeholder={placeholder} label={`${title}: сумма`} />
      {!empty && note && <div className="text-xs text-content-muted">{note(amount)}</div>}
      <ActionButton
        block
        tone={tone}
        reason={reason}
        onClick={() => {
          if (onSubmit(amount)) setText('');
        }}
      >
        {empty ? action : `${action} ${formatNumber(amount)} ₡`}
      </ActionButton>
    </div>
  );
}
