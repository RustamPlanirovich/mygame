/**
 * Поле с кнопкой отправки — одно на «Чат» и «Связь» (bigplan 77).
 *
 * Лишнее не режем: вставленное письмо молча теряло конец. Пишем, сколько знаков не влезло, и гасим отправку. Там, где
 * нет мыши, Enter — новая строка: Shift на экранной клавиатуре не нажать, и список из нескольких строк не набирался.
 */
import { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { hasMouse } from '../../utils/pointer';

export function MessageComposer({
  value,
  onChange,
  onSend,
  placeholder,
  max,
  countFrom,
  rows,
  busy,
  disabled = false,
}: {
  value: string;
  onChange: (text: string) => void;
  onSend: () => void;
  placeholder: string;
  max: number;
  /** С какой длины показывать счётчик: раньше он только мешает. */
  countFrom: number;
  rows: number;
  busy: boolean;
  disabled?: boolean;
}) {
  const [mouse] = useState(hasMouse);
  const fieldRef = useRef<HTMLTextAreaElement | null>(null);
  const length = value.trim().length;
  const over = length > max;
  const canSend = !disabled && !busy && length > 0 && !over;

  // В поле уже что-то стоит («Цель „…“: » с карточки цели, прежний черновик) — продолжаем с конца строки.
  useEffect(() => {
    const field = fieldRef.current;
    if (!field?.value || !mouse) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, [mouse]);

  return (
    <div>
      <div className="flex items-end gap-2">
        <textarea
          ref={fieldRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || !mouse || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (canSend) onSend();
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          aria-invalid={over}
          disabled={disabled}
          rows={rows}
          // 16 px там, где пишут пальцем: на поле мельче iPhone увеличивает всю страницу.
          className="min-h-0 flex-1 resize-none rounded border border-cyber-border bg-cyber-bg-dark px-2 py-1.5 text-xs text-cyber-text placeholder:text-cyber-text-dim disabled:opacity-50 max-md:text-base [@media(pointer:coarse)]:text-base"
        />
        <button
          type="button"
          className="btn-primary hud-touch flex min-w-11 items-center justify-center px-3"
          aria-label="Отправить"
          disabled={!canSend}
          onClick={onSend}
        >
          <Send size={14} />
        </button>
      </div>
      {length >= countFrom && (
        <p className={`mt-1 text-2xs tabular-nums ${over ? 'text-cyber-red' : 'text-cyber-text-dim'}`} role={over ? 'alert' : undefined}>
          {length} / {max}
          {over && ' — сократите'}
        </p>
      )}
    </div>
  );
}
