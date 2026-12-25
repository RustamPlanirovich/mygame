/** Одна плашка очереди сообщений (Toasts): сигнал, тревога, отказ, новость. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle, Info, Radio, X, XCircle } from 'lucide-react';
import type { QueueItem } from '../../core/systems/noticeQueue';
import { IconText } from '../ui/icons';

type Tone = 'danger' | 'warning' | 'success' | 'info' | 'signal';

export interface ToastItem extends QueueItem {
  tone: Tone;
  title?: string;
  message: string;
  /** Нет — закрыть нельзя: сигнал уходит сам. */
  onDismiss?: () => void;
  onClick?: () => void;
  /** Что сделает нажатие. Без этой строки по карточке не видно, что она куда-то ведёт. */
  action?: string;
}

const TONE_STYLE: Record<Tone, { border: string; icon: ReactNode }> = {
  danger: { border: 'var(--danger)', icon: <XCircle className="h-4 w-4 text-danger" /> },
  warning: { border: 'var(--warning)', icon: <AlertTriangle className="h-4 w-4 text-warning" /> },
  success: { border: 'var(--accent)', icon: <CheckCircle className="h-4 w-4 text-accent" /> },
  info: { border: 'var(--info)', icon: <Info className="h-4 w-4 text-info" /> },
  signal: { border: 'var(--accent)', icon: <Radio className="h-4 w-4 text-accent" /> },
};

export function NoticeCard({
  item,
  open,
  onToggle,
  onHold,
}: {
  item: ToastItem;
  /** Раскрыта целиком. */
  open: boolean;
  onToggle: () => void;
  /** Навели мышь — читают, срок не идёт. */
  onHold: (held: boolean) => void;
}) {
  const text = useRef<HTMLDivElement | null>(null);
  const [cut, setCut] = useState(false);
  // Обрезано ли, видно только по самому тексту: ширина карточки у телефона и компьютера разная.
  useEffect(() => {
    const el = text.current;
    if (el && !open) setCut(el.scrollHeight > el.clientHeight + 1);
  }, [item.message, open]);

  const body = (
    <>
      {item.title && (
        <div className="line-clamp-2 text-xs font-semibold text-content-primary">
          <IconText>{item.title}</IconText>
        </div>
      )}
      {item.message && (
        <div ref={text} className={`text-[11px] leading-snug text-content-secondary ${open ? '' : 'line-clamp-3'}`}>
          <IconText>{item.message}</IconText>
        </div>
      )}
      {item.action && <div className="mt-1 text-[11px] font-semibold text-accent">{item.action} ▸</div>}
    </>
  );
  // Вести некуда, а текст обрезан — нажатие раскрывает его. Есть куда — для этого своя кнопка ниже.
  const press = item.onClick ?? (cut || open ? onToggle : undefined);

  return (
    <div
      className="pointer-events-auto flex animate-slide-in-right items-start gap-2 rounded-md border-y border-r border-l-2 p-2 shadow-elev-3"
      style={{ background: 'var(--surface-2)', borderColor: 'var(--edge)', borderLeftColor: TONE_STYLE[item.tone].border }}
      role="status"
      onPointerEnter={(e) => e.pointerType === 'mouse' && onHold(true)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && onHold(false)}
    >
      <span className="mt-0.5 shrink-0">{TONE_STYLE[item.tone].icon}</span>
      <div className="min-w-0 flex-1">
        {press ? (
          <button type="button" onClick={press} className="block w-full text-left">
            {body}
          </button>
        ) : (
          body
        )}
        {(cut || open) && (
          <button type="button" onClick={onToggle} aria-expanded={open} className="hud-touch mt-0.5 text-[11px] text-info">
            {open ? 'Свернуть' : 'Целиком ▾'}
          </button>
        )}
      </div>
      {item.onDismiss && (
        <button
          type="button"
          onClick={item.onDismiss}
          className="hud-touch -mx-2 shrink-0 px-2 text-content-faint transition-colors hover:text-content-primary"
          aria-label="Скрыть"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
