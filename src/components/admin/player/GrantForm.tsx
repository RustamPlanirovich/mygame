/**
 * Выдать или забрать кредиты и ресурсы (bigplan 77).
 *
 * Прежняя форма прятала всё, что нужно для решения: сколько у игрока сейчас, что она сделает с минусом и что написано
 * игроку. Теперь рядом с полем — нынешний запас, «Забрать» — отдельный выбор, а причину игрок читает в сообщении.
 * Форму закрыли — она снята с экрана вместе с набранным: прежняя сумма оставалась в поле, и второй раз выдавали её же.
 */
import { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Alert, Field, Segmented } from '../../ui';
import { useAdminActions, useAdminStore } from '../../../features/adminStore';
import { RESOURCE_LABEL } from '../../../core/constants/labels';
import type { ResourceType } from '../../../core/gameTypes';
import { resourceLabel } from '../../../core/i18n/label';
import { gameTitle } from '../../../core/i18n/saveTexts';
import { D, formatNumber } from '../../../core/math/format';
import { grantFieldName, readGrantAmount } from '../../../core/systems/grantForm';
import { getPlayerStock, type GrantRequest, type PlayerDetailResponse, type PlayerStock } from '../../../utils/adminApi';
import { formatFull, formatWhen } from '../../../utils/adminFormat';

/** Список, а не поле ввода: опечатка «steal» уходила на сервер как ключ, и выдача «удавалась» впустую. */
const RESOURCES = (Object.keys(RESOURCE_LABEL) as ResourceType[]).sort((a, b) => RESOURCE_LABEL[a].localeCompare(RESOURCE_LABEL[b], 'ru'));
const CURRENCIES = ['currency.credits', 'currency.researchPoints', 'currency.influence'] as const;

type Mode = 'give' | 'take';

export function GrantForm({ detail, onDone, onCancel }: { detail: PlayerDetailResponse; onDone: () => void; onCancel: () => void }) {
  const actions = useAdminActions();
  const busy = useAdminStore((s) => s.action.pending !== null);
  const [mode, setMode] = useState<Mode>('give');
  const [slotId, setSlotId] = useState(detail.player.currentSlotId ?? detail.slots[0]?.id ?? null);
  /** Поле → набранное. Ресурсы появляются по одному. */
  const [typed, setTyped] = useState<Record<string, string>>(Object.fromEntries(CURRENCIES.map((field) => [field, ''])));
  const [note, setNote] = useState('');
  const [stock, setStock] = useState<PlayerStock | null>(null);
  const [checked, setChecked] = useState(false);
  const added = useRef<string | null>(null);

  const playerId = detail.player.id;
  useEffect(() => {
    let left = false;
    setStock(null);
    // Не ответил — форма работает и без «сейчас»: это подсказка, а не условие.
    getPlayerStock(playerId, slotId).then((r) => { if (!left) setStock(r.stock); }, () => undefined);
    return () => { left = true; };
  }, [playerId, slotId]);

  const now = (field: string): string | null => {
    if (!stock) return null;
    const [scope, key] = field.split('.');
    const value = scope === 'currency' ? stock.currency?.[key] : stock.base?.[key] ?? '0';
    return value === undefined || value === null ? null : formatNumber(D(value));
  };

  const fields = Object.entries(typed);
  const filled = fields.filter(([, text]) => text.trim() !== '');
  const problems = new Map(filled.flatMap(([field, text]) => {
    const read = readGrantAmount(text);
    return read.ok ? [] : [[field, read.reason] as const];
  }));

  const submit = () => {
    setChecked(true);
    if (filled.length === 0 || problems.size > 0) return;
    const payload: GrantRequest = { note: note.trim() || undefined };
    if (slotId !== null) payload.slotId = slotId;
    for (const [field, text] of filled) {
      const read = readGrantAmount(text);
      if (!read.ok) return;
      const amount = mode === 'take' ? `-${read.value}` : read.value;
      const [scope, key] = field.split('.');
      if (scope === 'resources') payload.resources = { ...payload.resources, [key]: amount };
      else payload[key as 'credits' | 'researchPoints' | 'influence'] = amount;
    }
    void actions.grant(payload).then((ok) => { if (ok) onDone(); });
  };

  const free = RESOURCES.filter((id) => typed[`resources.${id}`] === undefined);

  return (
    <form
      className="card space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented
          label="Что сделать"
          items={[{ id: 'give' as Mode, label: 'Выдать' }, { id: 'take' as Mode, label: 'Забрать' }]}
          value={mode}
          onChange={setMode}
        />
        {stock && (
          <span className="text-2xs text-content-faint" title={formatFull(stock.savedAt)}>
            «сейчас» — по сохранению, {formatWhen(stock.savedAt)}
          </span>
        )}
      </div>

      {detail.slots.length > 1 && (
        <Field label="Игра">
          <select value={slotId ?? ''} onChange={(e) => setSlotId(Number(e.target.value))} className="rounded-md px-2 py-1.5 text-xs">
            {detail.slots.map((slot) => (
              <option key={slot.id} value={slot.id}>
                {gameTitle(slot.name)}{slot.id === detail.player.currentSlotId ? ' — в ней он сейчас' : ''}
              </option>
            ))}
          </select>
        </Field>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map(([field, text], index) => (
          <div key={field} className="flex items-start gap-1">
            <Field
              className="min-w-0 flex-1"
              label={grantFieldName(field, resourceLabel)}
              hint={now(field) !== null && `сейчас ${now(field)}`}
              error={problems.get(field)}
            >
              <input
                type="text"
                value={text}
                onChange={(e) => setTyped((was) => ({ ...was, [field]: e.target.value }))}
                ref={(node) => {
                  // Ресурс выбрали — количество набирают сразу, а не ищут новое поле мышью.
                  if (!node || added.current !== field) return;
                  added.current = null;
                  node.focus();
                }}
                autoComplete="off"
                data-autofocus={index === 0 ? true : undefined}
                className="rounded-md px-2 py-1.5 text-xs"
              />
            </Field>
            {field.startsWith('resources.') && (
              <button
                type="button"
                className="icon-btn mt-5"
                onClick={() => setTyped((was) => Object.fromEntries(Object.entries(was).filter(([key]) => key !== field)))}
                aria-label={`Убрать: ${grantFieldName(field, resourceLabel)}`}
                title="Убрать"
              >
                <X size={12} />
              </button>
            )}
          </div>
        ))}
      </div>
      <p className="text-2xs text-content-faint">Можно 1000000, 1M или 1e12.</p>

      {free.length > 0 && (
        <label className="flex items-center gap-2 text-xs text-content-secondary">
          <Plus size={12} aria-hidden="true" />
          <select
            value=""
            onChange={(e) => {
              added.current = `resources.${e.target.value}`;
              setTyped((was) => ({ ...was, [`resources.${e.target.value}`]: '' }));
            }}
            aria-label="Добавить ресурс"
            className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-xs sm:max-w-xs"
          >
            <option value="">Добавить ресурс…</option>
            {free.map((id) => <option key={id} value={id}>{resourceLabel(id)}</option>)}
          </select>
        </label>
      )}

      <Field label="Причина" hint="её прочитает игрок">
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={300}
          placeholder={mode === 'give' ? 'например: за найденную ошибку' : 'например: выдано по ошибке'}
          className="rounded-md px-2 py-1.5 text-xs"
        />
      </Field>

      {checked && filled.length === 0 && <Alert tone="warning">Впишите хотя бы одно количество.</Alert>}

      <div className="flex gap-2">
        <button type="submit" className={`${mode === 'give' ? 'btn-primary' : 'btn-danger'} btn-xs hud-touch`} disabled={busy || problems.size > 0}>
          {busy ? 'Подождите…' : mode === 'give' ? 'Выдать' : 'Забрать'}
        </button>
        <button type="button" className="btn-ghost btn-xs hud-touch" onClick={onCancel}>Отмена</button>
      </div>
    </form>
  );
}
