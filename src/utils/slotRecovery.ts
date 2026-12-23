/**
 * ИГРАТЬ НЕ В ЧЕМ: у аккаунта нет текущего слота (аудит 12.2026, п. 119).
 *
 * Так бывало после удаления текущей игры: сервер обнулял указатель, партия дальше сохранялась
 * «вне слотов», а после перезагрузки на её место вставала пустая база. Теперь сейв без слота сервер
 * не принимает, поэтому слот нужен ДО первой записи — открываем последнюю игру или заводим новую.
 */
import { createGameSlot, getAuthHeaders, getGameSlots, switchGameSlot, type GameSlot } from './settingsApi';

const time = (value: string | null | undefined): number => {
  const t = value ? Date.parse(value) : NaN;
  return Number.isFinite(t) ? t : 0;
};

/** Игра, в которую играли последней; ни разу не открытые — по дате создания. */
export function pickSlotToOpen<T extends Pick<GameSlot, 'id' | 'last_played_at' | 'created_at'>>(slots: readonly T[]): T | null {
  let best: T | null = null;
  for (const slot of slots) {
    if (
      !best ||
      time(slot.last_played_at) > time(best.last_played_at) ||
      (time(slot.last_played_at) === time(best.last_played_at) && time(slot.created_at) > time(best.created_at))
    ) {
      best = slot;
    }
  }
  return best;
}

/** Партия, которую прежняя версия успела записать вне слотов. null — такой нет. */
async function loadOrphanSave(): Promise<unknown | null> {
  try {
    const list = await (await fetch('/api/saves', { headers: getAuthHeaders() })).json();
    const newest = Array.isArray(list?.saves) && !list.slotId ? list.saves[0] : null;
    if (!newest) return null;
    const full = await (await fetch(`/api/saves/${newest.id}`, { headers: getAuthHeaders() })).json();
    return full?.ok && full.save?.data ? full.save.data : null;
  } catch (e) {
    console.warn('[slots] не удалось проверить сохранения вне слотов', e);
    return null;
  }
}

/** Сделать текущим подходящий слот. `orphan` — база, которую надо положить в только что созданный. */
export async function openSlotForPlay(): Promise<{ ok: true; orphan: unknown | null } | { ok: false; error: string }> {
  const list = await getGameSlots();
  if (!list.ok || !list.slots) return { ok: false, error: list.error ?? 'NETWORK' };

  const last = pickSlotToOpen(list.slots);
  if (last) {
    const switched = await switchGameSlot(last.id);
    return switched.ok ? { ok: true, orphan: null } : { ok: false, error: switched.error ?? 'NETWORK' };
  }

  // Искать до создания: с появлением слота список сохранений показывает уже его.
  const orphan = await loadOrphanSave();
  const created = await createGameSlot('Моя игра', 'Первая игра');
  return created.ok ? { ok: true, orphan } : { ok: false, error: created.error ?? 'NETWORK' };
}
