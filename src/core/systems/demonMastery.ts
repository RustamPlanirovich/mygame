/**
 * ПОДПРОГРАММЫ ОТКРЫВАЮТСЯ МАСТЕРСТВОМ (Scens/19, этап 5).
 *
 * Демон — это «я понял систему, теперь она работает сама». Раньше все восемь были доступны
 * с первой секунды, и панель «Автоматика» читалась как ещё один список ползунков с названиями,
 * которые ничего не говорят. Теперь каждая подпрограмма открывается за то действие, которое
 * она автоматизирует: Брокер — за три ручные продажи, Геолог — за три добытчика на жилах,
 * Разгон — за три улучшения. Прогресс через понимание, а не через покупку.
 *
 * Счётчики пожизненные (`stats.mastery`): переживают престиж, ветеран не учится заново.
 * Замок главы (`isDemonUnlocked`, chapters.ts) остаётся поверх: Брокер и Снабженец приходят
 * с биржей, и мастерство раньше главы их не откроет.
 */

import type { DemonId, MasteryCounters, PlayerStats } from '../gameTypes';

export const EMPTY_MASTERY: MasteryCounters = {
  manualSales: 0,
  manualPurchases: 0,
  manualDemolitions: 0,
  manualUpgrades: 0,
  minersPlaced: 0,
  technologiesResearched: 0,
  buildingsPlaced: 0,
};

export interface DemonMasteryRequirement {
  /** Какой счётчик смотреть. `sessionsCount` — из общей статистики: «вернулись после перерыва». */
  stat: keyof MasteryCounters | 'sessionsCount';
  need: number;
  /** Что сделать — для карточки «откроется после…». */
  label: string;
}

export const DEMON_MASTERY: Record<DemonId, DemonMasteryRequirement> = {
  smart_broker: { stat: 'manualSales', need: 3, label: 'три ручные продажи' },
  supplier: { stat: 'manualPurchases', need: 3, label: 'три ручные покупки на бирже' },
  overclocker: { stat: 'manualUpgrades', need: 3, label: 'три улучшения зданий' },
  // Десять зданий — первое, что закрывается в первой главе: к шагу «автоматика» уже есть, что включить.
  oracle: { stat: 'buildingsPlaced', need: 10, label: 'десять поставленных зданий' },
  scrubber: { stat: 'manualDemolitions', need: 3, label: 'три снесённых здания' },
  geologist: { stat: 'minersPlaced', need: 3, label: 'три добытчика на жилах' },
  archivist: { stat: 'technologiesResearched', need: 3, label: 'три исследованные технологии' },
  night_shift: { stat: 'sessionsCount', need: 2, label: 'вернуться в игру после перерыва' },
};

export interface DemonMasteryProgress {
  have: number;
  need: number;
  done: boolean;
  label: string;
}

/** Сколько сделано из нужного. Старый сейв без счётчиков — нули, а не NaN. */
export function demonMasteryProgress(
  id: DemonId,
  stats: Pick<PlayerStats, 'sessionsCount'> & { mastery?: Partial<MasteryCounters> },
): DemonMasteryProgress {
  const req = DEMON_MASTERY[id];
  const have = req.stat === 'sessionsCount' ? stats.sessionsCount ?? 0 : stats.mastery?.[req.stat] ?? 0;
  return { have, need: req.need, done: have >= req.need, label: req.label };
}

export function isDemonMastered(
  id: DemonId,
  stats: Pick<PlayerStats, 'sessionsCount'> & { mastery?: Partial<MasteryCounters> },
): boolean {
  return demonMasteryProgress(id, stats).done;
}

/** Счётчик +by. Новый объект статистики только при реальном изменении. */
export function bumpMastery<T extends { mastery: MasteryCounters }>(stats: T, key: keyof MasteryCounters, by = 1): T {
  if (!(by > 0)) return stats;
  const mastery = { ...EMPTY_MASTERY, ...stats.mastery };
  mastery[key] = (mastery[key] ?? 0) + by;
  return { ...stats, mastery };
}
