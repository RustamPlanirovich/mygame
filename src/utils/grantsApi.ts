/**
 * ОЧЕРЕДЬ АДМИНСКИХ ВЫДАЧ — СТОРОНА ИГРОКА (bigplan.md, пункт 9)
 *
 * ЗАЧЕМ ОЧЕРЕДЬ, А НЕ ПАТЧ СЕЙВА НА СЕРВЕРЕ
 * Патч сохранения в БД не переживал игрока с открытой вкладкой: сервер поднимал revision,
 * автосохранение упиралось в 409 SAVE_OUTDATED, а обработчик конфликта по правилу «активная
 * вкладка выигрывает» ПОВТОРЯЛ свою запись поверх патча — и начисление исчезало. Админка при
 * этом показывала «выдано». Теперь сервер кладёт начисление отдельной строкой (player_grants),
 * а клиент забирает его сам и прибавляет к состоянию в памяти: перезаписывать нечего.
 *
 * ПОЧЕМУ ЭТО НЕ ЗАВИСИТ ОТ REALTIME-КАНАЛА
 * Событие `admin.grant.pending` — только подсказка «загляни в очередь». Не дошло (закрытая
 * вкладка, разрыв, другой воркер в кластере) — начисление никуда не делось и будет забрано при
 * следующей загрузке. Именно поэтому вопрос «в сети ли игрок» перестал влиять на корректность.
 */

import { getAuthHeaders } from './settingsApi';
import type { GrantOutcome } from '../core/systems/adminGrant';

export interface PendingGrant {
  grantId: string;
  /** null — начисление не привязано к партии и применимо к любому слоту. */
  slotId: number | null;
  /** Плоские дельты вида `{'currency.credits': '500'}` — формат core/systems/adminGrant.ts. */
  deltas: Record<string, string>;
  /** Что администратор написал игроку. */
  note?: string | null;
  /** Кто начислил, если не администратор: 'daily' — награда за карту дня. */
  source?: string | null;
  createdAt: number;
}

/** Начислено прямо в сохранение, пока игрока не было: применять нечего, осталось сказать. */
export interface DoneGrant extends PendingGrant {
  outcome: GrantOutcome;
}

/**
 * Что именно применилось: уходит в ack и остаётся в журнале рядом с выдачей. `grants` — итог по
 * каждой выдаче: без него администратор видел «выдано» там, где всё упёрлось в полный склад.
 */
export interface GrantApplyReport {
  applied: string[];
  grants?: Record<string, GrantOutcome>;
}

export async function fetchPendingGrants(): Promise<{ grants: PendingGrant[]; done: DoneGrant[] }> {
  const response = await fetch('/api/grants/pending', { headers: getAuthHeaders() });
  const body = response.ok ? await response.json().catch(() => null) : null;
  return {
    grants: Array.isArray(body?.grants) ? (body.grants as PendingGrant[]) : [],
    done: Array.isArray(body?.done) ? (body.done as DoneGrant[]) : [],
  };
}

/** Сообщение показано. Не дошло — скажем ещё раз при следующем входе: это лучше, чем промолчать. */
export async function markGrantsSeen(grantIds: string[]): Promise<void> {
  await fetch('/api/grants/seen', {
    method: 'POST',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ grantIds }),
  }).catch(() => undefined);
}

/**
 * Подтвердить применение. Возвращает id, которые сервер реально закрыл: вторая вкладка,
 * забравшая ту же очередь, получит пустой список — начисление достаётся ровно одной.
 */
export async function ackGrants(
  grantIds: string[],
  saveId: number | null,
  report?: GrantApplyReport,
): Promise<string[]> {
  if (grantIds.length === 0) return [];
  const response = await fetch('/api/grants/ack', {
    method: 'POST',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ grantIds, saveId, report }),
  });
  if (!response.ok) return [];
  const body = await response.json().catch(() => null);
  return Array.isArray(body?.acked) ? (body.acked as string[]) : [];
}
