/**
 * «СООБЩИТЬ РАЗРАБОТЧИКУ» на экране сбоя (bigplan 77).
 *
 * Пишет в «Связь» игра, а не этот файл: границу ошибок тянут примитивы интерфейса и форма входа, и прямой импорт
 * стора вернул бы им весь мегабайт игры (App.imports.test.ts). Тот же приём, что в utils/reloadPage.ts.
 */
export interface CrashReporter {
  /** Упала сама «Связь» — писать некуда. */
  canReport: (label: string | undefined) => boolean;
  report: (text: string) => void;
}

let reporter: CrashReporter | null = null;

/** Подключает игра, пока она на экране. Возвращает отключение. */
export function setCrashReporter(next: CrashReporter): () => void {
  reporter = next;
  return () => {
    if (reporter === next) reporter = null;
  };
}

export const crashReporterFor = (label: string | undefined): CrashReporter | null =>
  reporter?.canReport(label) ? reporter : null;

/** Сообщение ошибки бывает на экран текста — разработчику хватит начала, остальное игрок допишет сам. */
const MAX_REASON = 200;

/** Черновик письма: где сломалось и первая строка ошибки. */
export function crashText(label: string | undefined, error: Error): string {
  const [reason] = `${error.name}: ${error.message}`.split('\n');
  return `Сбой: ${label ?? 'игра'}. ${reason.length > MAX_REASON ? `${reason.slice(0, MAX_REASON)}…` : reason}`;
}
