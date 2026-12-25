/**
 * ЗАПИСЬ ЖУРНАЛА ОДНОЙ СТРОКОЙ (bigplan 77).
 *
 * Детали лежали под словом «показать» куском JSON: чтобы узнать, за что заблокирован игрок или сколько ему выдано,
 * приходилось читать код. JSON остался — для разработчика.
 */
import { describeGrant, parseGrantDeltas, type GrantOutcome } from '../core/systems/adminGrant';
import { describeApplied, type GrantChange } from '../core/systems/grantForm';
import { resourceLabel } from '../core/i18n/label';
import { changesSummary, type ConfigChanges } from '../core/tuning/configChanges';
import type { AuditEntry } from './adminApi';
import { formatAbsolute, roleLabel } from './adminFormat';

type Details = Record<string, unknown>;
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const note = (d: Details): string => (text(d.note) ? ` Причина: ${text(d.note)}` : '');

/** Выдача в очередь записана плоскими дельтами; прежние записи и прямая выдача — двумя уровнями. */
function requestedText(requested: unknown): string {
  if (!requested || typeof requested !== 'object') return '';
  const { credits, researchPoints, influence, resources, ...flat } = requested as Record<string, unknown>;
  const deltas: Record<string, string> = {};
  for (const [key, value] of Object.entries({ credits, researchPoints, influence })) if (typeof value === 'string') deltas[`currency.${key}`] = value;
  for (const [key, value] of Object.entries((resources ?? {}) as Details)) if (typeof value === 'string') deltas[`resources.${key}`] = value;
  for (const [key, value] of Object.entries(flat)) if (typeof value === 'string') deltas[key] = value;
  return describeGrant(parseGrantDeltas(deltas), { applied: deltas, clamped: [] }, resourceLabel);
}

/** Что сделано. Пустая строка — сверх названия действия сказать нечего. */
export function auditSummary({ action, details }: Pick<AuditEntry, 'action' | 'details'>): string {
  const d: Details = details ?? {};
  switch (action) {
    case 'tiles.update':
      return changesSummary(d.changes as ConfigChanges | undefined);
    case 'player.ban':
      return [d.permanent ? 'без срока' : d.until ? `до ${formatAbsolute(text(d.until))}` : '', text(d.reason)].filter(Boolean).join(': ');
    case 'player.unban':
      return text(d.previousBanReason) && `была за: ${text(d.previousBanReason)}`;
    case 'player.name_reset':
      return `«${text(d.before)}» → «${text(d.name)}»`;
    case 'player.grant':
      if (d.applied) return describeApplied(d as { applied: Record<string, GrantChange>; clamped?: string[] }, resourceLabel) + note(d);
      // В очередь ушло столько; сколько начислилось на самом деле, скажет следующая запись — склад бывает полон.
      return `${requestedText(d.requested).replace('Начислено', 'Отправлено игроку')}${note(d)}`.trim();
    case 'player.grant_applied':
      if (!d.applied) return '';
      return describeGrant(
        parseGrantDeltas(d.requested as Record<string, string>),
        { applied: d.applied as GrantOutcome['applied'], clamped: (d.clamped as string[] | undefined) ?? [] },
        resourceLabel,
      ) || 'Запасы не изменились.';
    case 'player.save_restored':
      return text(d.versionAt) ? `версия от ${formatAbsolute(text(d.versionAt))}` : '';
    case 'player.orders_cancel_all':
      return `заявок: ${count(d.cancelled)}`;
    case 'player.update':
      return Object.entries(d)
        .flatMap(([field, change]) => {
          const { from, to } = (change ?? {}) as { from?: unknown; to?: unknown };
          if (field === 'role') return [`${roleLabel(text(from))} → ${roleLabel(text(to))}`];
          if (field === 'email') return [`почта: ${text(from)} → ${text(to)}`];
          return field === 'notes' ? [text(to) ? `заметка: ${text(to)}` : 'заметка убрана'] : [];
        })
        .join('; ');
    case 'announcement.create':
    case 'announcement.update':
    case 'announcement.delete':
      return `«${text(d.title)}»`;
    case 'chat.delete':
      return `«${text(d.message)}»`;
    case 'ai.connection':
      return [text(d.model), text(d.key) && `ключ ${text(d.key)}`].filter(Boolean).join(', ');
    case 'ai.character':
      return `${text(d.name)}: ${d.enabled ? 'включён' : 'выключен'}`;
    case 'ai.character_removed':
    case 'ai.character_restored':
      return text(d.name);
    case 'ai.answer_saved':
    case 'ai.answer_deleted':
      return `«${text(d.question)}»`;
    default:
      return '';
  }
}
