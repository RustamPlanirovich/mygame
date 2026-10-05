/**
 * СИГНАЛ РОСТА УРОВНЯ КУЛЬТУРЫ (AGENT_SCENARIO_IMPLEMENTATION, P1.2; bigplan 59).
 *
 * Уровень культуры рос молча: тик менял `culture.currentLevel`, а в коде стояло «TODO:
 * notification». Игрок не узнавал ни о новом уровне, ни о том, что открылись здания.
 *
 * Правила, ради которых это отдельная функция:
 *   - сообщение — только когда уровень ВЫРОС; на каждом тике его нет, потому что сравнивается
 *     с уровнем до шага, а тот хранится в сейве (после загрузки повтора нет);
 *   - скачок через несколько уровней даёт ОДНО сообщение — о достигнутом уровне, а открытые
 *     здания перечисляются за все пройденные уровни;
 *   - какие здания открылись, берётся из того же поля, что и замок в тике
 *     (`requiredCultureLevel`), а не из `CULTURE_LEVELS[].unlocks`: эти списки расходятся.
 */

import type { Notification } from '../gameTypes';
import { CULTURE_BUILDINGS } from '../constants/cultureBuildings';
import { getCultureLevelByNumber } from '../constants/cultureLevels';

/** Реплика ИКАРа из сценарного документа; уровень подставляется. */
export const CULTURE_LEVEL_UP_TEXT = 'Изменился не выпуск станков, а то, ради чего они стоят.';

/** Культурные здания, которые открываются уровнями (from, to]. */
export function cultureBuildingsUnlockedBetween(fromLevel: number, toLevel: number): string[] {
  const out: string[] = [];
  for (const [id, building] of Object.entries(CULTURE_BUILDINGS)) {
    const required = building.requiredCultureLevel || 1;
    if (required > fromLevel && required <= toLevel) out.push(id);
  }
  return out;
}

/**
 * Уведомление о новом уровне культуры или `null`, если уровень не вырос. Клик по нему
 * открывает раздел культуры (`section`).
 */
export function cultureLevelUpNotice(
  previousLevel: number,
  nextLevel: number,
): Omit<Notification, 'id' | 'timestamp' | 'read'> | null {
  if (!(nextLevel > previousLevel)) return null;
  const level = getCultureLevelByNumber(nextLevel);
  const unlocked = cultureBuildingsUnlockedBetween(previousLevel, nextLevel)
    .map((id) => CULTURE_BUILDINGS[id as keyof typeof CULTURE_BUILDINGS]?.name)
    .filter((name): name is string => Boolean(name));

  const parts = [`${CULTURE_LEVEL_UP_TEXT} Уровень культуры: ${level.name}.`];
  if (unlocked.length > 0) parts.push(`Открыто: ${unlocked.join(', ')}.`);
  if (level.happinessBonus > 0) parts.push(`Счастье +${level.happinessBonus}.`);

  return {
    type: 'success',
    title: `🎭 Уровень культуры ${level.level}: ${level.name}`,
    message: parts.join(' '),
    section: 'culture',
  };
}
