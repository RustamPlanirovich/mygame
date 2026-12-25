/**
 * Блок и строка окна «Сохранения» (bigplan 73).
 *
 * У копии было три цветных квадрата без слов: зелёное «скачать» на деле открывало копию, синее — затирало её. Теперь у
 * строки одна кнопка словом, а редкое и опасное — под «⋯», тоже словами. Раскрывается оно строкой ниже, а не
 * всплывающим списком: на телефоне такой список уезжал бы за край окна.
 */
import { useState, type ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';

function MoreButton({ of, open, onToggle }: { of?: string; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className="icon-btn hud-touch w-11 shrink-0 sm:w-8"
      aria-expanded={open}
      aria-label={of ? `Ещё действия: ${of}` : 'Ещё действия'}
      title="Ещё действия"
      onClick={onToggle}
    >
      <MoreHorizontal size={16} />
    </button>
  );
}

export function SaveSection({
  title,
  action,
  more,
  children,
}: {
  title: string;
  action?: ReactNode;
  /** Что под «⋯» у заголовка: действия над всем списком сразу. */
  more?: (close: () => void) => ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="space-y-2 border-t border-edge px-4 py-3 first:border-t-0">
      <div className="flex min-h-8 items-center gap-2">
        <h3 className="flex-1 text-xs font-semibold uppercase tracking-wider text-content-secondary">{title}</h3>
        {action}
        {more && <MoreButton of={title} open={open} onToggle={() => setOpen((was) => !was)} />}
      </div>
      {open && more && <div className="flex flex-wrap justify-end gap-2">{more(() => setOpen(false))}</div>}
      {children}
    </section>
  );
}

export function SaveRow({
  title,
  meta,
  action,
  more,
  children,
}: {
  title: ReactNode;
  /** Вторая строка: глава, здания, когда. */
  meta?: ReactNode;
  action?: ReactNode;
  /** Что под «⋯». Получает `close` — свернуть после нажатия. */
  more?: (close: () => void) => ReactNode;
  /** Раскрытое продолжение строки: форма имени, прежние версии копии. */
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-md border border-edge bg-surface-3 px-3 py-2">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="break-words text-sm font-semibold text-content-primary">{title}</div>
          {meta && <div className="text-xs text-content-muted">{meta}</div>}
        </div>
        {action}
        {more && (
          <MoreButton of={typeof title === 'string' ? title : undefined} open={open} onToggle={() => setOpen((was) => !was)} />
        )}
      </div>
      {open && more && (
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-edge pt-2">{more(() => setOpen(false))}</div>
      )}
      {children}
    </div>
  );
}
