/**
 * Ссылка на место, пришедшая СНАРУЖИ: из сейва или уведомления с сервера (bigplan 77).
 *
 * Она переживает выкатку: раздел могли переименовать, вкладку убрать, а сервер — оказаться новее вкладки. Чужое
 * место — не ошибка: уведомление остаётся, просто не нажимается.
 */
import { SECTION_LABEL } from '../constants/sectionLabels';
import type { GoalTarget } from './goalLinks';

/** Обязательные поля каждого вида ссылки; новый вид без строки здесь не пройдёт проверку типов. */
const REQUIRED: Record<GoalTarget['to'], readonly string[]> = {
  building: ['buildingId'],
  catalog: ['category'],
  deposit: ['deposit', 'buildingId'],
  placed: ['buildingId'],
  upgrade: ['level'],
  technology: ['technologyId'],
  icarus: ['tab'],
  warehouse: [],
  market: ['tab'],
  finance: ['tab'],
  guild: ['tab'],
  journal: ['tab'],
  analytics: ['tab'],
  window: ['window'],
  tile: ['key'],
  prestige: ['tab'],
  research: ['tab'],
  megastructures: ['tab'],
  caravan: ['platformId', 'cargo'],
  platform: ['platformId'],
  buildings: ['filter'],
  ecology: [],
  help: ['article'],
  settings: ['tab'],
  section: ['section'],
};

export function readGoalTarget(raw: unknown): GoalTarget | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const link = raw as Record<string, unknown>;
  const required = typeof link.to === 'string' && Object.hasOwn(REQUIRED, link.to) ? REQUIRED[link.to as GoalTarget['to']] : null;
  if (!required || required.some((field) => typeof link[field] !== (field === 'level' ? 'number' : 'string'))) return null;
  if (link.to === 'section' && !Object.hasOwn(SECTION_LABEL, link.section as string)) return null;
  if (link.to === 'tile' && !/^\d+,\d+$/.test(link.key as string)) return null;
  // Только простые поля: ничего другого в ссылке не бывает.
  return Object.fromEntries(
    Object.entries(link).filter(([, value]) => typeof value === 'string' || typeof value === 'number'),
  ) as GoalTarget;
}
