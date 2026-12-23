import { useState } from 'react';
import { parseNumberDraft } from '../../core/math/numberDraft';

interface NumberFieldProps {
  value: number | undefined;
  /** Зовётся один раз — по Enter или когда игрок ушёл из поля. */
  onCommit: (value: number) => void;
  min?: number;
  max?: number;
  className?: string;
  'aria-label'?: string;
}

/**
 * Поле числа, которое действует, когда игрок ЗАКОНЧИЛ набор (аудит 12.2026, п. 101).
 *
 * Обычный `onChange` применял значение на каждой цифре: чтобы сменить порог 80 на 60, игрок стирал
 * поле — и правило тут же срабатывало на нуле. Набранное живёт здесь, пока поле в фокусе; Esc
 * возвращает прежнее, пустое поле — тоже.
 */
export function NumberField({ value, onCommit, min, max, className, ...rest }: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const next = parseNumberDraft(draft, { min, max });
    setDraft(null);
    if (next !== null && next !== value) onCommit(next);
  };

  return (
    <input
      type="number"
      min={min}
      max={max}
      value={draft ?? (value !== undefined && Number.isFinite(value) ? value : '')}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setDraft(null);
      }}
      className={className}
      aria-label={rest['aria-label']}
    />
  );
}
