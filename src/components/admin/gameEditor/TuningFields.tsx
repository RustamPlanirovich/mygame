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

import { useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { RotateCcw } from 'lucide-react';
import { formatExact } from '../../../core/math/format';
import {
  isDefaultTuningValue,
  normalizeTuningValue,
  type TuningParam,
  type TuningValue,
} from '../../../core/tuning/tuning';

/** Значение для подписи «по умолчанию»: точно, но без двадцати знаков после запятой. */
export function formatTuningValue(param: Pick<TuningParam, 'kind' | 'unit'>, value: TuningValue): string {
  if (typeof value === 'number') {
    const abs = Math.abs(value);
    const text =
      abs !== 0 && (abs >= 1e12 || abs < 1e-4)
        ? value.toExponential(3)
        : Number.isInteger(value)
          ? formatExact(value)
          : String(Number(value.toPrecision(6)));
    return param.unit ? `${text} ${param.unit}` : text;
  }
  if (param.kind === 'longtext' || param.kind === 'text') {
    return value.length > 60 ? `${value.slice(0, 60)}…` : value || '—';
  }
  return value;
}

/**
 * Границы ползунка. У параметра без max ползунок строится от значения по умолчанию (до 10×):
 * «множитель цены 1.15» и «цена 1e9» не могут делить одну шкалу, а без шкалы нечем быстро
 * крутить. Точный ввод рядом границами ползунка не ограничен — только границами параметра.
 */
function sliderRange(param: TuningParam, value: number): { min: number; max: number; step: number } | null {
  const def = typeof param.default === 'number' ? param.default : 0;
  const min = param.min ?? Math.min(0, def);
  let max = param.max;
  if (max === undefined) {
    const base = Math.max(Math.abs(def), Math.abs(value));
    if (base === 0) max = 10;
    else max = base * 10;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return null;
  // Ползунок на пять порядков бесполезен: для больших чисел — только ввод.
  if (max - min > 1e7) return null;
  const step = param.step ?? (param.kind === 'int' ? 1 : (max - min) / 1000);
  return { min, max, step };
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

/** Набранное в поле → значение параметра; null — это не число (и не цвет), применять нечего. */
export function parseTuningText(param: Pick<TuningParam, 'kind' | 'min' | 'max'>, text: string): TuningValue | null {
  // «1e6» и «1,5» — тоже числа: админ копирует значения отовсюду.
  return normalizeTuningValue(param, param.kind === 'color' ? text : text.replace(',', '.'));
}

/**
 * Поле, которое применяет набранное по Enter или уходу фокуса, а по Escape возвращает прежнее.
 * `pending` — набрано, но ещё не применено.
 */
function useCommittedText(
  param: Pick<TuningParam, 'kind' | 'min' | 'max'>,
  value: string,
  onChange: (value: TuningValue | null) => void,
) {
  /** null — поле не редактируют, показываем действующее значение. */
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text === null) return;
    const next = parseTuningText(param, text);
    setText(null);
    if (next !== null && String(next) !== value) onChange(next);
  };
  const pending = text !== null && text !== value;
  return {
    pending,
    props: {
      value: text ?? value,
      title: pending ? 'Enter — применить, Esc — вернуть прежнее' : undefined,
      onChange: (e: ChangeEvent<HTMLInputElement>) => setText(e.target.value),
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
  const range = sliderRange(param, value);

  return (
    <div className="flex min-w-0 items-center gap-2">
      {range && (
        <input
          type="range"
          className="min-w-0 flex-1"
          min={range.min}
          max={range.max}
          step={range.step}
          value={Math.min(range.max, Math.max(range.min, value))}
          onChange={(e) => onChange(normalizeTuningValue(param, Number(e.target.value)))}
        />
      )}
      <input
        className={`input input-xs ${range ? 'w-24' : 'w-40'} shrink-0`}
        inputMode="decimal"
        {...field.props}
      />
      {field.pending && <span className="shrink-0 text-3xs text-warning">Enter ↵</span>}
      {param.unit && <span className="shrink-0 text-3xs text-content-faint">{param.unit}</span>}
    </div>
  );
}

function ColorInput({ value, onChange }: { value: string; onChange: (value: TuningValue | null) => void }) {
  const field = useCommittedText({ kind: 'color' }, value, onChange);
  return (
    <div className="flex items-center gap-2">
      <input
        type="color"
        className="h-6 w-10 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <input
        className="input input-xs w-24"
        placeholder="#rrggbb"
        {...field.props}
      />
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
