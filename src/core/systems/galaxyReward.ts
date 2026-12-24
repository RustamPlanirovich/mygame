/**
 * ЗА КАКИЕ ГАЛАКТИКИ ПРЕСТИЖ ЕЩЁ НЕ ПЛАТИЛ (bigplan 72).
 *
 * Престиж платил за каждую открытую галактику, а закрывал их все: две галактики за 50 000 ₡ и 1 000 влияния
 * приносили 100 QP каждый забег, вся остальная база — около 53. Теперь платит только первое открытие, а запись о
 * нём (`prestige.paidGalaxies`) живёт как `paidChapters`: переживает престиж и начинается заново с вознесением.
 *
 * Платят только галактики каталога. Процедурные (после третьего вознесения) лежат в своей секции, их число
 * бесконечно, и QP за них не было и нет; проверка по каталогу не даст им попасть сюда и через испорченный сейв.
 */
import type { GalaxyId, GameState } from '../gameTypes';
import { GALAXIES } from '../constants/galaxies';
import { INITIAL_GALAXIES } from '../constants/initialState';
import { qpPerGalaxy } from '../constants/prestige';
import { formatPoints } from './confirmTexts';

const CATALOG: ReadonlySet<unknown> = new Set(Object.keys(GALAXIES));

export const isCatalogGalaxy = (id: unknown): id is GalaxyId => CATALOG.has(id);

export function unpaidGalaxies(state: Pick<GameState, 'galaxies' | 'prestige'>): GalaxyId[] {
  // Стартовая открыта всегда — это не прогресс забега.
  const skip = new Set<GalaxyId>([...INITIAL_GALAXIES.unlockedGalaxies, ...(state.prestige.paidGalaxies ?? [])]);
  return [...new Set(state.galaxies.unlockedGalaxies)].filter((id) => isCatalogGalaxy(id) && !skip.has(id));
}

/**
 * Строка карточки: заплатит ли престиж за открытие этой галактики (bigplan 73). О пятидесяти QP говорил только
 * расчёт на экране перезапуска — когда открывать было уже поздно. `null` — стартовая: за неё не платят никогда.
 */
export function galaxyRewardNote(id: GalaxyId, state: Pick<GameState, 'galaxies' | 'prestige'>): { text: string; due: boolean } | null {
  const qp = qpPerGalaxy();
  if (INITIAL_GALAXIES.unlockedGalaxies.includes(id) || qp <= 0) return null;
  if (state.prestige.paidGalaxies?.includes(id)) return { text: 'QP за открытие уже получены', due: false };
  return state.galaxies.unlockedGalaxies.includes(id)
    ? { text: `Первое открытие: +${formatPoints(qp)} QP придут при перезапуске`, due: true }
    : { text: `Первое открытие: +${formatPoints(qp)} QP при перезапуске`, due: true };
}
