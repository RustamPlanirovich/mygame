/**
 * Форматирование для админ-панели: даты, размеры, длительности и большие числа.
 *
 * Дата показывается одним правилом на всю панель: относительно — если меньше суток,
 * абсолютно — если больше; полное время, с секундами, всегда уходит в title.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** «5 мин», «3 ч», «2 дн» — без предлогов, чтобы годилось и для «назад», и для «через». */
export function humanGap(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 45) return `${seconds} с`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} ч`;
  const days = Math.round(hours / 24);
  if (days < 45) return `${days} дн`;
  const months = Math.round(days / 30);
  if (months < 18) return `${months} мес`;
  return `${Math.round(days / 365)} г`;
}

/** Абсолютная дата: «04.08.2026, 19:05». */
export function formatAbsolute(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return '—';
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Полный timestamp для атрибута title. */
export function formatFull(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return 'нет данных';
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/**
 * Единый помощник для дат: относительно при возрасте < 24 ч, иначе абсолютно.
 * Полный timestamp берите из formatFull() и кладите в title.
 */
export function formatWhen(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return '—';
  const diff = Date.now() - date.getTime();
  if (Math.abs(diff) >= DAY_MS) return formatAbsolute(date);
  if (diff >= 0) return diff < 45_000 ? 'только что' : `${humanGap(diff)} назад`;
  return `через ${humanGap(-diff)}`;
}

/** Только относительная часть, без порога в сутки (для «истекает через …»). */
export function formatRelative(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return '—';
  const diff = Date.now() - date.getTime();
  if (diff >= 0) return diff < 45_000 ? 'только что' : `${humanGap(diff)} назад`;
  return `через ${humanGap(-diff)}`;
}

const BYTE_UNITS = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'] as const;

/** 11019043 → «10.5 МБ». */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} Б`;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${BYTE_UNITS[unit]}`;
}

/** 38400 → «10 ч 40 мин»; 0 → «0 мин». */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  const total = Math.floor(seconds);
  if (total < 60) return `${total} с`;

  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);

  if (days > 0) return hours > 0 ? `${days} д ${hours} ч` : `${days} д`;
  if (hours > 0) return minutes > 0 ? `${hours} ч ${minutes} мин` : `${hours} ч`;
  return `${minutes} мин`;
}

/** Целое с разрядами: 1234567 → «1 234 567». */
export function formatInt(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return Math.round(value).toLocaleString('ru-RU');
}

const SCALE: Array<[number, string]> = [
  [1e15, 'кв'],
  [1e12, 'трлн'],
  [1e9, 'млрд'],
  [1e6, 'млн'],
  [1e3, 'тыс.'],
];

/**
 * Десятичная строка из БД (numeric) или из break_eternity в читаемый вид.
 *
 * Значения вида 1e500 / 10^^5 / (10^)^7 1.5 в Number не влезают — такие строки
 * возвращаются как есть (обрезанными), полное значение показывайте в title.
 */
export function formatAmount(value: string | number | null | undefined, maxRawLength = 18): string {
  if (value === null || value === undefined || value === '') return '—';
  const raw = typeof value === 'number' ? String(value) : value.trim();
  if (raw === '') return '—';

  const num = Number(raw);
  if (!Number.isFinite(num)) {
    return raw.length > maxRawLength ? `${raw.slice(0, maxRawLength)}…` : raw;
  }

  const abs = Math.abs(num);
  if (abs >= 1e18) return num.toExponential(2).replace('e+', 'e');
  for (const [threshold, suffix] of SCALE) {
    if (abs >= threshold) {
      const scaled = num / threshold;
      const digits = Math.abs(scaled) < 10 ? 2 : Math.abs(scaled) < 100 ? 1 : 0;
      // Дробь — через запятую, как и у небольших чисел рядом: «2.88 тыс.» над «290,89» читалось как две разные записи.
      return `${scaled.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${suffix}`;
    }
  }
  if (Number.isInteger(num)) return num.toLocaleString('ru-RU');
  return num.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
}

/** Ставка «0.085» → «8.5%». */
export function formatRate(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);
  // В БД ставка хранится долей (0.085); значения > 1 уже в процентах.
  const percent = num > 1 ? num : num * 100;
  return `${percent.toFixed(percent < 10 ? 2 : 1)}%`;
}

/** Проценты, уже записанные числом: «25» → «25%». */
export function formatPercent(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);
  return `${num.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%`;
}

/** Обрезает длинный текст, добавляя многоточие. */
export function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

/** Компактный uuid: «8c4365e4…7d85». */
export function shortId(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  const raw = String(value);
  if (raw.length <= 12) return raw;
  return `${raw.slice(0, 8)}…${raw.slice(-4)}`;
}

const ROLE_LABELS: Record<string, string> = {
  admin: 'администратор',
  moderator: 'модератор',
  player: 'игрок',
};

export function roleLabel(role: string | null | undefined): string {
  if (!role) return '—';
  return ROLE_LABELS[role] ?? role;
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  open: 'стоит',
  partial: 'исполнена частично',
  filled: 'исполнена',
  cancelled: 'снята',
  expired: 'срок вышел',
};

const LOAN_STATUS_LABELS: Record<string, string> = {
  active: 'выдан',
  paid: 'возвращён',
  defaulted: 'не возвращён',
};

const GUILD_ROLE_LABELS: Record<string, string> = { leader: 'глава', officer: 'офицер', member: 'участник' };

const RISK_LABELS: Record<string, string> = {
  conservative: 'осторожный',
  balanced: 'средний',
  aggressive: 'высокий',
};

// Незнакомое значение показываем как есть: в админке лучше чужое слово, чем пустое место.
const labelOf = (labels: Record<string, string>) => (value: string | null | undefined): string =>
  value ? labels[value] ?? value : '—';
export const orderStatusLabel = labelOf(ORDER_STATUS_LABELS);
export const loanStatusLabel = labelOf(LOAN_STATUS_LABELS);
export const guildRoleLabel = labelOf(GUILD_ROLE_LABELS);
export const riskLabel = labelOf(RISK_LABELS);

const ACTION_LABELS: Record<string, string> = {
  'player.update': 'изменение игрока',
  'player.ban': 'блокировка',
  'player.unban': 'разблокировка',
  'player.logout_all': 'выход со всех устройств',
  'player.name_reset': 'сброс имени',
  'player.password_reset': 'сброс пароля',
  'player.reset_link': 'ссылка сброса пароля',
  'player.grant': 'выдача ресурсов',
  'player.grant_applied': 'выдача применена у игрока',
  'player.save_restored': 'возврат прежней версии',
  'player.orders_cancel_all': 'снятие заявок с биржи',
  'player.delete': 'удаление игрока',
  'announcement.create': 'создание объявления',
  'announcement.update': 'правка объявления',
  'announcement.delete': 'удаление объявления',
  'tiles.update': 'правка игры для всех',
  'chat.delete': 'удаление сообщения чата',
  'ai.connection': 'настройка нейросети',
  'ai.character': 'настройка персонажа',
  'ai.character_removed': 'удаление персонажа',
  'ai.character_restored': 'возврат персонажа',
  'ai.answer_saved': 'ответ для персонажа',
  'ai.answer_deleted': 'ответ персонажа удалён',
  'maintenance.expire_orders': 'закрытие просроченных заявок',
  'maintenance.cleanup_sessions': 'уборка сессий',
  'maintenance.oracle_refresh': 'обновление прогнозов биржи',
};

/** Список действий для фильтра журнала — совпадает с тем, что пишет сервер. */
export const AUDIT_ACTIONS: ReadonlyArray<{ value: string; label: string }> = Object.entries(
  ACTION_LABELS,
).map(([value, label]) => ({ value, label }));

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

/** Безопасный JSON.stringify с обрезкой: журнал и сохранения бывают многомегабайтными. */
export function safeJson(value: unknown, maxChars = 20000): { text: string; truncated: boolean } {
  let text: string;
  try {
    text = JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    text = '[не удалось сериализовать значение]';
  }
  if (text.length <= maxChars) return { text, truncated: false };
  return { text: text.slice(0, maxChars), truncated: true };
}
