/**
 * ПОЛЯ ВВОДА ПАРАМЕТРОВ ИГРЫ ДЛЯ РЕДАКТОРА.
 *
 * Одно поле на вид параметра (core/tuning/tuning.ts): число — ползунок плюс точный ввод, цвет —
 * палитра плюс hex, текст — строка или абзац. Вид поля выбирается по объявлению параметра, а не
 * по месту в редакторе: так новый параметр, объявленный в коде, сразу получает правильное поле.
 *
 * ПОЧЕМУ ВВОД ИДЁТ ЧЕРЕЗ ЛОКАЛЬНУЮ СТРОКУ. Контролируемый <input type=number>, привязанный
 * прямо к числу, не даёт набрать «0.» или стереть поле перед вводом: каждое нажатие тут же
 * прижимается к числу и возвращается в поле. Строка живёт, пока фокус в поле.
 *
 * ПОЧЕМУ ПРИМЕНЯЕТСЯ ПО ENTER ИЛИ УХОДУ ИЗ ПОЛЯ (аудит 12.2026, п. 122). Правка действует сразу,
 * и раньше действовала на каждой цифре: набирая «50000», администратор на мгновение ставил всем
 * складам лимит 5 — и свои запасы терял ещё до того, как дописал число.
 */

import { useId, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { RotateCcw } from 'lucide-react';
import { isDefaultTuningValue, type TuningParam, type TuningValue } from '../../../core/tuning/tuning';
import { readTuningText, tuningLimitsText, tuningNumberText, tuningSlider } from '../../../core/tuning/tuningText';

/** Значение для подписи «по умолчанию» и списка «было → стало»: число — ровно тем текстом, который поле прочитает обратно. */
export function formatTuningValue(param: Pick<TuningParam, 'kind' | 'unit'>, value: TuningValue): string {
  if (typeof value === 'number') {
    const text = tuningNumberText(value);
    return param.unit ? `${text} ${param.unit}` : text;
  }
  if (param.kind === 'longtext' || param.kind === 'text') {
    return value.length > 60 ? `${value.slice(0, 60)}…` : value || '—';
  }
  return value;
}

export function TuningInput({
  param,
  value,
  onChange,
}: {
  param: TuningParam;
  value: TuningValue;
  /** null — вернуть значение по умолчанию. */
  onChange: (value: TuningValue | null) => void;
}) {
  switch (param.kind) {
    case 'number':
    case 'int':
      return <NumberInput param={param} value={typeof value === 'number' ? value : Number(param.default)} onChange={onChange} />;
    case 'color':
      return <ColorInput value={String(value)} onChange={onChange} />;
    case 'text':
      return (
        <TextInput value={String(value)} placeholder={String(param.default)} onChange={onChange} />
      );
    case 'longtext':
      return (
        <TextInput multiline value={String(value)} placeholder={String(param.default)} onChange={onChange} />
      );
  }
}

/**
 * Поле, которое применяет набранное по Enter или уходу фокуса, а по Escape возвращает прежнее.
 * `pending` — набрано, но ещё не применено. `message` — что вышло не так, как набрали: значение подвинули границы
 * или его не удалось прочитать (bigplan 77): раньше поле молча показывало другое число.
 */
export function useCommittedText(
  param: Pick<TuningParam, 'kind' | 'min' | 'max' | 'unit'>,
  value: string,
  onChange: (value: TuningValue) => void,
  /** Что значит пустое поле; без него пустое — это «передумал». */
  onEmpty?: () => void,
) {
  /** null — поле не редактируют, показываем действующее значение. */
  const [text, setText] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const commit = () => {
    if (text === null) return;
    const typed = text.trim();
    setText(null);
    if (typed === value) return setMessage('');
    if (typed === '' && onEmpty) return onEmpty();
    const read = readTuningText(param, text);
    if (!read.ok) return setMessage(typed === '' ? 'Пусто — осталось прежнее' : `${read.reason}. Осталось прежнее`);
    setMessage(read.note ?? '');
    if (String(read.value) !== value) onChange(read.value);
  };
  const pending = text !== null && text !== value;
  return {
    pending,
    message,
    /** Значение поменяли не через поле (ползунком, палитрой, сбросом) — прежнее пояснение уже не про него. */
    forget: () => setMessage(''),
    props: {
      value: text ?? value,
      title: pending ? 'Enter — применить, Esc — вернуть прежнее' : undefined,
      onChange: (e: ChangeEvent<HTMLInputElement>) => {
        setText(e.target.value);
        setMessage('');
      },
      onBlur: commit,
      onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') commit();
        else if (e.key === 'Escape' && text !== null) {
          // Иначе тот же Escape закрыл бы всю админку.
          e.stopPropagation();
          setText(null);
        }
      },
    },
  };
}

function NumberInput({
  param,
  value,
  onChange,
}: {
  param: TuningParam;
  value: number;
  onChange: (value: TuningValue | null) => void;
}) {
  const field = useCommittedText(param, String(value), onChange);
  const slider = tuningSlider(param, value);
  const limits = tuningLimitsText(param);
  const noteId = useId();

  return (
    <div className="min-w-0">
      <div className="flex min-w-0 items-center gap-2">
        {slider && (
          <input
            type="range"
            className="min-w-0 flex-1"
            min={slider.from}
            max={slider.to}
            step={1}
            value={slider.at}
            aria-label={param.label}
            aria-valuetext={formatTuningValue(param, value)}
            onChange={(e) => {
              field.forget();
              onChange(slider.valueAt(Number(e.target.value)));
            }}
          />
        )}
        <input
          className={`input input-xs ${slider ? 'w-24' : 'w-40'} shrink-0`}
          inputMode="decimal"
          aria-label={param.label}
          aria-describedby={noteId}
          {...field.props}
        />
        {field.pending && <span className="shrink-0 text-3xs text-warning">Enter ↵</span>}
        {param.unit && <span className="shrink-0 text-3xs text-content-faint">{param.unit}</span>}
      </div>
      <p id={noteId} aria-live="polite" className={`text-3xs ${field.message ? 'text-warning' : 'text-content-faint'}`}>
        {field.message || limits}
      </p>
    </div>
  );
}

/** Цвет: палитра и hex. Своё поле есть и у цвета в редакторе тайлов — набрать «#1a2b3c» по знаку можно только так. */
export function ColorInput({
  value,
  onChange,
  onEmpty,
}: {
  value: string;
  onChange: (value: string) => void;
  onEmpty?: () => void;
}) {
  const field = useCommittedText({ kind: 'color' }, value, (next) => onChange(String(next)), onEmpty);
  return (
    <div>
      <div className="flex items-center gap-2">
        <input
          type="color"
          className="h-6 w-10 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
          aria-label="Выбрать цвет"
          value={value || '#e6e6e6'}
          onChange={(e) => {
            field.forget();
            onChange(e.target.value);
          }}
        />
        <input className="input input-xs w-24" aria-label="Цвет числом" placeholder="#rrggbb" {...field.props} />
      </div>
      {field.message && <p className="text-3xs text-warning">{field.message}</p>}
    </div>
  );
}

function TextInput({
  value,
  placeholder,
  multiline = false,
  onChange,
}: {
  value: string;
  placeholder: string;
  multiline?: boolean;
  onChange: (value: TuningValue | null) => void;
}) {
  // Пустое поле — «как в коде»: пустая подпись в игре хуже любой.
  const commit = (next: string) => onChange(next.trim() === '' ? null : next);
  return multiline ? (
    <textarea
      className="input input-xs min-h-[4.5rem] w-full resize-y py-1"
      placeholder={placeholder}
      value={value}
      onChange={(e) => commit(e.target.value)}
    />
  ) : (
    <input
      className="input input-xs w-full"
      placeholder={placeholder}
      value={value}
      onChange={(e) => commit(e.target.value)}
    />
  );
}

/** Строка параметра: подпись, поле, значение по умолчанию и сброс. */
export function TuningRow({
  param,
  value,
  onChange,
  context,
}: {
  param: TuningParam;
  value: TuningValue;
  onChange: (value: TuningValue | null) => void;
  /** Где параметр живёт — показывается в результатах поиска по всем разделам. */
  context?: string;
}) {
  const changed = !isDefaultTuningValue(param, value);
  const wide = param.kind === 'longtext';
  return (
    <div
      className={`grid items-center gap-x-3 gap-y-1 rounded px-2 py-1.5 ${
        changed ? 'bg-accent/5' : 'hover:bg-surface-raised/40'
      } ${wide ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]'}`}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 text-2xs text-content-primary">
          {changed && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />}
          <span className="min-w-0 break-words">{param.label}</span>
        </div>
        {/* На телефоне пояснение переносится: дочитать обрезанное наведением там нельзя. */}
        <div className="text-3xs text-content-faint md:truncate" title={param.hint ? `${param.hint}\n${param.key}` : param.key}>
          {context ? `${context} · ` : ''}
          {param.hint ? `${param.hint} · ` : ''}
          по умолчанию: {formatTuningValue(param, param.default)}
        </div>
      </div>
      <div className="flex min-w-0 items-center gap-1">
        <div className="min-w-0 flex-1">
          <TuningInput param={param} value={value} onChange={onChange} />
        </div>
        <button
          type="button"
          className="btn-ghost btn-xs shrink-0"
          disabled={!changed}
          onClick={() => onChange(null)}
          title="Вернуть значение по умолчанию"
          aria-label="Вернуть значение по умолчанию"
        >
          <RotateCcw size={11} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
