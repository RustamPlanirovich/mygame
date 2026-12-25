import { Component, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw, Copy, Check, MessageCircle, RefreshCw } from 'lucide-react';
import { isChunkLoadError, isOfflineChunkError, retryFailedChunks } from '../utils/chunkLoad';
import { siteAnswers } from '../utils/connection';
import { crashReporterFor, crashText } from '../utils/crashReport';
import { saveAndReload } from '../utils/reloadPage';
import { Modal } from './ui/Modal';

interface Props {
  children: ReactNode;
  /** Shown instead of the default screen. Receives the error and a reset callback. */
  fallback?: (error: Error, reset: () => void) => ReactNode;
  /** Human label for the region that failed, e.g. "Панель биржи". */
  label?: string;
  /** Remount children when any of these values change (e.g. the active tab). */
  resetKeys?: unknown[];
}

interface State {
  error: Error | null;
  info: ErrorInfo | null;
  copied: boolean;
}

/**
 * React error boundary.
 *
 * Without one, a single thrown render — and this codebase has several paths that read
 * fields the store never sets — blanks the entire app with no way back. Wrapping the
 * tree (and individual panels) keeps one broken panel from taking the game down.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, info: null, copied: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.setState({ info });
     
    console.error(`[ErrorBoundary${this.props.label ? ` · ${this.props.label}` : ''}]`, error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    const { resetKeys } = this.props;
    if (!this.state.error || !resetKeys || !prev.resetKeys) return;
    const changed =
      resetKeys.length !== prev.resetKeys.length ||
      resetKeys.some((k, i) => !Object.is(k, prev.resetKeys![i]));
    if (changed) this.reset();
  }

  reset = () => {
    // До перерисовки: упавшие файлы разделов должны загрузиться заново, а не отдать прежний отказ.
    retryFailedChunks();
    this.setState({ error: null, info: null, copied: false });
  };

  private copy = async () => {
    const { error, info } = this.state;
    const text = [
      `${error?.name}: ${error?.message}`,
      error?.stack ?? '',
      info?.componentStack ?? '',
    ].join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      this.setState({ copied: true });
      window.setTimeout(() => this.setState({ copied: false }), 1600);
    } catch {
      /* clipboard unavailable (insecure context) — nothing useful to do */
    }
  };

  render() {
    const { error, info, copied } = this.state;
    if (!error) return this.props.children;

    if (this.props.fallback) return this.props.fallback(error, this.reset);

    if (isChunkLoadError(error)) {
      return (
        <div className="flex h-full min-h-[220px] w-full items-center justify-center p-4">
          <ChunkErrorCard label={this.props.label} error={error} onRetry={this.reset} />
        </div>
      );
    }

    return (
      <div className="flex h-full min-h-[220px] w-full items-center justify-center p-4">
        <div className="panel w-full max-w-lg overflow-hidden">
          <div className="panel-header">
            <div className="flex items-center gap-2 text-danger">
              <AlertTriangle size={16} />
              <h3 className="text-sm font-semibold">
                {this.props.label ? `Сбой: ${this.props.label}` : 'Что-то пошло не так'}
              </h3>
            </div>
            <button type="button" onClick={this.copy} className="icon-btn" title="Скопировать детали">
              {copied ? <Check size={14} className="text-accent" /> : <Copy size={14} />}
            </button>
          </div>

          <div className="space-y-3 p-4">
            <p className="text-xs text-content-muted">
              Этот раздел не удалось отрисовать. Остальная игра продолжает работать — прогресс не
              потерян.
            </p>

            <pre className="max-h-40 overflow-auto rounded-md border border-edge bg-surface-base p-2 text-3xs leading-relaxed text-content-faint">
              {error.name}: {error.message}
              {info?.componentStack ? `\n${info.componentStack.trim().split('\n').slice(0, 8).join('\n')}` : ''}
            </pre>

            <ReloadButtons text="Сохранить и обновить">
              <button type="button" onClick={this.reset} className="btn-primary flex-1">
                <RotateCcw size={14} />
                Попробовать снова
              </button>
            </ReloadButtons>
            <ReportButton label={this.props.label} error={error} />
          </div>
        </div>
      </div>
    );
  }
}

/** «Сохранить и обновить»: страницу без записи не трогаем, пока игрок сам не согласится потерять последние секунды. */
function ReloadButtons({ text, primary, children }: { text: string; primary?: boolean; children?: ReactNode }) {
  const [phase, setPhase] = useState<'idle' | 'saving' | 'unsaved'>('idle');

  const reload = async () => {
    setPhase('saving');
    if (!(await saveAndReload())) setPhase('unsaved');
  };

  return (
    <>
      {phase === 'unsaved' && (
        <p className="text-xs text-warning">
          Сохранить игру не удалось: сервер не ответил. Подождите минуту и попробуйте ещё раз — или обновите страницу без
          сохранения, тогда пропадёт сделанное после последней записи.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void reload()}
          disabled={phase === 'saving'}
          className={`${primary ? 'btn-primary' : 'btn order-1'} flex-1`}
        >
          <RefreshCw size={14} />
          {phase === 'saving' ? 'Сохраняю…' : text}
        </button>
        {phase === 'unsaved' && (
          <button type="button" onClick={() => window.location.reload()} className="btn-danger order-2 flex-1">
            Обновить без сохранения
          </button>
        )}
        {children}
      </div>
    </>
  );
}

/** Письмо о сбое — в «Связь», с готовым текстом: сам игрок прислал бы «не работает» (bigplan 77). */
function ReportButton({ label, error, onReport }: { label?: string; error: Error; onReport?: () => void }) {
  const reporter = crashReporterFor(label);
  if (!reporter) return null;
  return (
    <button
      type="button"
      onClick={() => {
        onReport?.();
        reporter.report(crashText(label, error));
      }}
      className="btn btn-block min-h-11 sm:min-h-0"
    >
      <MessageCircle size={14} />
      Сообщить разработчику
    </button>
  );
}

/** Как часто спрашиваем сервер, пока раздел ждёт связи. */
const OFFLINE_CHECK_MS = 5_000;

/** Нет связи — раздел ждёт её сам: обновлять страницу без связи значит потерять и игру на экране (bigplan 77). */
function OfflineNote({ onBack }: { onBack: () => void }) {
  const back = useRef(onBack);
  back.current = onBack;
  useEffect(() => {
    let gone = false;
    const check = () => void siteAnswers().then((answers) => void (answers && !gone && back.current()));
    const id = window.setInterval(check, OFFLINE_CHECK_MS);
    window.addEventListener('online', check);
    return () => {
      gone = true;
      window.clearInterval(id);
      window.removeEventListener('online', check);
    };
  }, []);
  return (
    <p className="text-xs text-content-muted">
      Нет связи. База работает, прогресс хранится в этом браузере. Раздел откроется сам, когда связь вернётся.
    </p>
  );
}

/**
 * Файл раздела не загрузился (аудит 12.2026, п. 8).
 *
 * Отдельный экран, а не общий «Сбой»: раздел цел, просто его файла на сервере больше нет (вышла
 * новая версия) или пропала связь. Стек ошибки здесь игроку ничего не скажет, а совет нужен один —
 * обновить страницу. Обновляем с сохранением и честно говорим, если записать не вышло.
 */
function ChunkErrorCard({ label, error, onRetry }: { label?: string; error: Error; onRetry: () => void }) {
  const offline = isOfflineChunkError(error);
  return (
    <div className="panel w-full max-w-lg overflow-hidden">
      <div className="panel-header">
        <div className="flex items-center gap-2 text-warning">
          <AlertTriangle size={16} />
          <h3 className="text-sm font-semibold">
            {label ? `Не загрузилось: ${label}` : 'Раздел не загрузился'}
          </h3>
        </div>
      </div>
      <div className="space-y-3 p-4">
        {offline ? (
          <OfflineNote onBack={onRetry} />
        ) : (
          <>
            <p className="text-xs text-content-muted">
              Вышла новая версия игры или на минуту пропадала связь. Обновите страницу: игра сначала сохранится.
            </p>
            <ReloadButtons text="Сохранить и обновить" primary>
              <button type="button" onClick={onRetry} className="btn flex-1">
                <RotateCcw size={14} />
                Попробовать снова
              </button>
            </ReloadButtons>
          </>
        )}
      </div>
    </div>
  );
}

/** Convenience wrapper for guarding a single panel. */
export function PanelBoundary({
  label,
  resetKeys,
  children,
}: {
  label: string;
  /** Сменилось любое из значений — сбой снимается: другой раздел не виноват в упавшем. */
  resetKeys?: unknown[];
  children: ReactNode;
}) {
  return (
    <ErrorBoundary label={label} resetKeys={resetKeys}>
      {children}
    </ErrorBoundary>
  );
}

/**
 * Граница вокруг ОКНА: сбой показывается тоже окном, с крестиком.
 *
 * Обычной карточке негде встать — окна монтируются в конце оболочки, за нижним краем экрана: игрок
 * нажал бы «Справка» и не увидел ничего. А закрыть нужно уметь и сломанное окно.
 */
export function WindowBoundary({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <ErrorBoundary
      label={label}
      fallback={(error, reset) => (
        <Modal open onClose={onClose} title={label} size="md">
          {isChunkLoadError(error) ? (
            <div className="p-4">
              <ChunkErrorCard error={error} onRetry={reset} />
            </div>
          ) : (
            <div className="space-y-3 p-4">
              <p className="text-xs text-content-muted">
                Это окно не удалось открыть. Остальная игра продолжает работать — прогресс не потерян.
              </p>
              <pre className="max-h-40 overflow-auto rounded-md border border-edge bg-surface-base p-2 text-3xs leading-relaxed text-content-faint">
                {error.name}: {error.message}
              </pre>
              <button type="button" onClick={reset} className="btn-primary btn-block">
                <RotateCcw size={14} />
                Попробовать снова
              </button>
              <ReportButton label={label} error={error} onReport={onClose} />
            </div>
          )}
        </Modal>
      )}
    >
      {children}
    </ErrorBoundary>
  );
}

/** Через сколько пробуем вернуть упавшую мелочь. Дальше — до обновления страницы: она сломана всерьёз. */
const QUIET_RETRY_MS = [5_000, 30_000, 120_000];

/** Пустое место упавшего элемента, которое само просит показать его снова. */
function QuietRetry({ delay, onRetry }: { delay: number | undefined; onRetry: () => void }) {
  const retry = useRef(onRetry);
  retry.current = onRetry;
  useEffect(() => {
    if (delay === undefined) return;
    const timer = window.setTimeout(() => retry.current(), delay);
    return () => window.clearTimeout(timer);
  }, [delay]);
  return null;
}

/**
 * Для частей оболочки, у которых нет места под карточку сбоя: верхняя строка, мини-карта, сообщения.
 *
 * Сломался — исчезает, а не уносит игру, и сам возвращается через несколько секунд: сбой чаще всего
 * разовый, а пропавшую навсегда верхнюю строку игрок вернул бы только обновлением страницы.
 */
export function QuietBoundary({ label, children }: { label: string; children: ReactNode }) {
  const attempts = useRef(0);
  return (
    <ErrorBoundary
      label={label}
      fallback={(_error, reset) => (
        <QuietRetry
          delay={QUIET_RETRY_MS[attempts.current]}
          onRetry={() => {
            attempts.current++;
            reset();
          }}
        />
      )}
    >
      {children}
    </ErrorBoundary>
  );
}
