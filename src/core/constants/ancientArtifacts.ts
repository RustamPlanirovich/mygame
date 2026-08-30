/**
 * Семь Древних Артефактов (Scens/15-Новый-сценарий.md, §9).
 *
 * ЗАЧЕМ ОНИ ПОЯВИЛИСЬ
 * Концовка «Цикл Возрождения» требует «найти все 7 Древних Артефактов в Галактике 7»
 * (megastructures.ts). Проверить это было нечем: артефакты в игре ГЕНЕРИРУЮТСЯ случайно
 * из шаблонов (utils/artifactHelpers.ts), у них нет ни принадлежности к галактике, ни
 * фиксированного состава — «все 7» не выражалось в данных вообще. Плюс единственный
 * источник артефактов, generateGalaxyArtifact, работает только для ПРОЦЕДУРНЫХ галактик,
 * а те открываются лишь после третьего вознесения — то есть заведомо позже концовки.
 *
 * Поэтому Древние — не случайные: это семь именованных предметов с фиксированным
 * составом. «Найти все 7» = найти ровно этот список, и его можно посчитать.
 *
 * ГДЕ ОНИ ВЫПАДАЮТ
 * В экспедиции-аномалии при открытой Галактике 7 «Древние Руины»
 * (см. завершение экспедиции в gameStore). Аномалия уже существовала как флаг и давала
 * только бонусную сталь; руины — единственное место в сеттинге, где древнее и лежит.
 * Порядок выдачи фиксированный: следующий ненайденный по списку. Случайность здесь не
 * нужна — она превратила бы «собери семь» в лотерею с повторами.
 */

import type { Artifact, ArtifactEffect } from '../gameTypes';

/** Галактика, в которой лежат Древние. Совпадает с id из constants/galaxies.ts. */
export const ANCIENT_ARTIFACT_GALAXY = 'galaxy_7_ancient_ruins';

export const ANCIENT_ARTIFACT_COUNT = 7;

/** Общий префикс id: по нему считается прогресс концовки. */
export const ANCIENT_ARTIFACT_PREFIX = 'ancient_';

interface AncientArtifactDef {
  id: string;
  name: string;
  description: string;
  effects: ArtifactEffect[];
}

/**
 * Семь артефактов — семь систем станции, каждая со своим эффектом. Значения выше
 * легендарных (50–100 %), но ниже мифических (100–200 %): Древние сильны, но собрать
 * их можно только к самому финалу, и они не должны обесценивать мифический дроп.
 */
export const ANCIENT_ARTIFACTS: readonly AncientArtifactDef[] = [
  {
    id: 'ancient_core_fragment',
    name: 'Осколок Ядра',
    description: 'Часть вычислительного ядра, пережившая предыдущий цикл.',
    effects: [{ stat: 'globalProduction', value: 60, isPercentage: true }],
  },
  {
    id: 'ancient_memory_shard',
    name: 'Пластина Памяти',
    description: 'Архивный носитель. Часть записей читается, часть — нет.',
    effects: [{ stat: 'researchSpeed', value: 80, isPercentage: true }],
  },
  {
    id: 'ancient_beacon',
    name: 'Маяк Древних',
    description: 'Передатчик, который всё ещё зовёт кого-то домой.',
    effects: [{ stat: 'expeditionSuccess', value: 70, isPercentage: true }],
  },
  {
    id: 'ancient_forge_seal',
    name: 'Печать Кузни',
    description: 'Клеймо производственного комплекса, которого больше нет.',
    effects: [{ stat: 'buildingEfficiency', value: 65, isPercentage: true }],
  },
  {
    id: 'ancient_warden_lens',
    name: 'Линза Стража',
    description: 'Прицельный модуль защитника руин. Страж не сдался — он кончился.',
    effects: [{ stat: 'combatPower', value: 90, isPercentage: true }],
  },
  {
    id: 'ancient_reactor_seed',
    name: 'Семя Реактора',
    description: 'Заготовка энергоблока. Всё ещё тёплая.',
    effects: [{ stat: 'energyCapacity', value: 75, isPercentage: true }],
  },
  {
    id: 'ancient_loop_key',
    name: 'Ключ Петли',
    description: 'Последний артефакт. С ним записи предыдущих циклов складываются в одну.',
    effects: [{ stat: 'prestigeGain', value: 100, isPercentage: true }],
  },
] as const;

export function isAncientArtifact(artifactId: string): boolean {
  return artifactId.startsWith(ANCIENT_ARTIFACT_PREFIX);
}

/** Сколько Древних уже найдено. Считает по id, а не по количеству: дублей быть не должно. */
export function countAncientArtifacts(discovered: readonly { id: string }[]): number {
  const found = new Set<string>();
  for (const artifact of discovered) {
    if (isAncientArtifact(artifact.id)) found.add(artifact.id);
  }
  return found.size;
}

/**
 * Следующий ненайденный Древний, или `null` если собраны все.
 * Порядок фиксированный — см. шапку файла.
 */
export function nextAncientArtifact(discovered: readonly { id: string }[], now: number): Artifact | null {
  const found = new Set(discovered.map((a) => a.id));
  const def = ANCIENT_ARTIFACTS.find((a) => !found.has(a.id));
  if (!def) return null;
  return {
    id: def.id,
    name: def.name,
    description: def.description,
    rarity: 'legendary',
    effects: def.effects.map((e) => ({ ...e })),
    level: 0,
    maxLevel: 10,
    source: 'galaxy',
    discoveredAt: now,
    slotsRequired: 2,
  };
}
