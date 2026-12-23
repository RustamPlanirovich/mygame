/**
 * Экран до игры: проверка входа, загрузка базы и то, что пошло не так (аудит 12.2026, п. 10, 116).
 *
 * Раньше сбой любого из двух шагов показывал либо форму входа, либо пустую базу — игрок начинал
 * строить заново, а его настоящая партия тем временем затиралась.
 */
import { useEffect, useRef, type ReactNode } from 'react';

const AUTO_RETRY_MS = 5000;

export function BootScreen({
  title,
  message,
  onRetry,
  retryText = 'Повторить',
  autoRetry = false,
  busy = false,
  children,
}: {
  title: string;
  message?: string;
  onRetry?: () => void;
  retryText?: string;
  /** Повторять самим: сервер перезапускается, и он вернётся без участия игрока. */
  autoRetry?: boolean;
  busy?: boolean;
  /** Запасные выходы: копии, другие игры. */
  children?: ReactNode;
}) {
  const retryRef = useRef(onRetry);
  useEffect(() => {
    retryRef.current = onRetry;
  });

  useEffect(() => {
    if (!autoRetry || busy) return;
    const retry = () => retryRef.current?.();
    const id = window.setTimeout(retry, AUTO_RETRY_MS);
    window.addEventListener('online', retry);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('online', retry);
    };
  }, [autoRetry, busy]);

  return (
    <div className="flex h-[100dvh] items-center justify-center bg-cyber-black p-4">
      <div className="max-w-sm space-y-3 text-center" role={onRetry ? 'alert' : 'status'}>
        <div className={onRetry ? 'text-base font-semibold text-content-primary' : 'text-cyan-400'}>{title}</div>
        {message && <p className="text-sm text-content-muted">{message}</p>}
        {onRetry && (
          <button type="button" onClick={onRetry} disabled={busy} className="btn-primary w-full">
            {busy ? 'Проверяем…' : retryText}
          </button>
        )}
        {children && <div className="flex flex-wrap justify-center gap-2">{children}</div>}
      </div>
    </div>
  );
}
