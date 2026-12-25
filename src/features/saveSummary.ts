/**
 * Сводка записанных партий для окна «Сохранения»: глава, здания, ₡, QP (server/save-summary.js, bigplan 73).
 *
 * Спрашивается один раз при открытии окна: ради неё база распаковывает сейвы. Не пришла — в строке остаётся дата,
 * поэтому ошибок отсюда не бывает.
 */
import type { PartySummary } from '../core/i18n/saveTexts';
import { getAuthHeaders } from '../utils/settingsApi';

const API_URL = import.meta.env.VITE_API_URL || '';

type Summaries = Record<number, PartySummary>;

async function read(path: string): Promise<Record<string, any>> {
  try {
    const response = await fetch(`${API_URL}/api/save-summary/${path}`, { headers: getAuthHeaders() });
    const body = await response.json();
    return body?.ok === true ? body : {};
  } catch {
    return {};
  }
}

/** Другие игры и копии игры `slotId`. */
export async function getSlotSummary(slotId: number): Promise<{ games: Summaries; copies: Summaries }> {
  const { games = {}, copies = {} } = await read(`slots/${slotId}`);
  return { games, copies };
}

/** Одна записанная партия: что лежит «там», когда вкладки спорят. Не узнали — undefined. */
export const getPartySummary = async (saveId: number): Promise<PartySummary | undefined> => (await read(`saves/${saveId}`)).party;

/** Последние `limit` прежних версий строки. */
export async function getVersionsSummary(saveId: number, limit: number): Promise<Summaries> {
  return (await read(`saves/${saveId}/history?limit=${limit}`)).versions ?? {};
}
