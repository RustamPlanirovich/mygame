/**
 * ВОЗНЕСЕНИЕ — второй уровень престижа: требования и улучшения за Ascension Points.
 *
 * Здесь лежали ещё расчёты очков, множителей и разблокировок, которых никто не вызывал и которые
 * расходились с настоящими (стор выдаёт +10 000 стартовых кредитов, а здесь стоял миллион), —
 * удалены (аудит 12.2026, п. 74). Начисление — `performAscension` и `calculateAscensionGain`. Прибавки за
 * само вознесение и список того, что оно открывает, вернулись сюда (bigplan 73): стор считал их внутри
 * действия, и ни окно вопроса, ни окно нового круга назвать их не могли.
 */
import type {
  AscensionMultipliers,
  AscensionRequirements,
  AscensionState,
  AscensionUnlocks,
  AscensionUpgradeId,
  GameState,
  MegastructureId,
} from '../gameTypes';
import { tuneFields } from '../tuning/balance';
import { MEGASTRUCTURES } from './megastructures';

/** Базовые требования для вознесения. */
export const BASE_ASCENSION_REQUIREMENTS: AscensionRequirements = {
  /*
   * ПОЧЕМУ 6, А НЕ 10 (Scens/15-Новый-сценарий.md, §5).
   *
   * Счётчик забегов избыточен рядом с порогом по QP: сумма очков сама масштабируется —
   * слабому игроку он и так потребует много кругов, сильному не потребует. Требование
   * «сделай ещё N раз» наказывало ровно того, кто играет хорошо: он уже готов, но обязан
   * прокрутить пустые забеги.
   *
   * И они буквально пустые: повторяемые исследования, эволюции зданий и процедурные
   * галактики открываются ПОСЛЕ первого вознесения, так что до него занять эти круги
   * нечем. Шесть — столько, сколько глав в сценарии: каждый престиж открывает новую
   * систему, седьмого сюжетного повода нет.
   *
   * Настоящим гейтом остаётся minQuantumPoints.
   *
   * ПОЧЕМУ 100 000, А НЕ МИЛЛИОН (решение владельца 24.12.2026). Игра задумана условно бесконечной, а
   * бесконечное — повторяемые исследования, эволюции, процедурные галактики — открывают первые три
   * вознесения. За миллионом его почти никто не увидел бы. Каждый следующий круг копит очки заново.
   */
  minPrestigeCount: 6,
  minQuantumPoints: 100_000,      // Quantum Points круга вместе с теми, что дал бы престиж сейчас
  allMegastructures: true,        // Все 4 мегаструктуры должны быть построены
};

/* Пороги — параметры редактора: порог QP — самое долгое место игры, и менять его будут числом. */
tuneFields(BASE_ASCENSION_REQUIREMENTS, {
  prefix: 'ascension',
  group: 'Вознесение',
  section: 'Требования',
  fields: {
    minPrestigeCount: { label: 'Престижей до вознесения', min: 0, max: 1000, int: true },
    minQuantumPoints: { label: 'Quantum Points с прошлого вознесения', hint: 'Вместе с теми, что дал бы престиж сейчас', unit: 'QP', min: 0, max: 1e12, step: 1000 },
  },
});

export interface AscensionStatus {
  prestiges: { have: number; need: number; met: boolean };
  /** `have` = `earned` (зачислено престижами круга) + `pending` (дал бы престиж сейчас). */
  quantumPoints: { have: number; need: number; met: boolean; earned: number; pending: number };
  /** Мегаструктуры ТЕКУЩЕГО забега: престиж их сносит, прошлые не в счёт. */
  megastructures: { have: number; need: number; met: boolean };
  met: boolean;
}

/**
 * Требования и сколько уже есть — одно правило на кнопку, на панель, на карточку цели и на Ascension Points.
 * Панель держала свою копию: порог QP стоял в ней числом, а про мегаструктуры она писала «проверка в игре»
 * и галочку.
 *
 * В счёт идут и QP, которые дал бы престиж СЕЙЧАС (bigplan 72). Зачисляет их только престиж, а он сносит
 * мегаструктуры: четыре постройки приходилось оплачивать дважды — ради очков и ради самого вознесения.
 * На счёт эти QP не приходят: вознесение обнуляет и забег, за который они посчитаны, и сам счёт.
 */
export function ascensionStatus(
  state: Pick<GameState, 'prestige' | 'megastructures' | 'calculatePrestigeGain'>,
): AscensionStatus {
  const { minPrestigeCount, minQuantumPoints, allMegastructures } = BASE_ASCENSION_REQUIREMENTS;
  const line = (have: number, need: number) => ({ have, need, met: have >= need });
  const ids = Object.keys(MEGASTRUCTURES) as MegastructureId[];
  const earned = state.prestige.lifetimeQuantumPoints;
  const pending = state.calculatePrestigeGain();
  const prestiges = line(state.prestige.prestigeCount, minPrestigeCount);
  const quantumPoints = { ...line(earned + pending, minQuantumPoints), earned, pending };
  const built = line(ids.filter((id) => state.megastructures.built[id]).length, allMegastructures ? ids.length : 0);
  return { prestiges, quantumPoints, megastructures: built, met: prestiges.met && quantumPoints.met && built.met };
}

/** Ascension Points за вознесение: порядок суммы QP × номер вознесения × артефакты; хотя бы один. */
export const ascensionGain = (quantumPoints: number, ascensionCount: number, artifacts: number): number =>
  Math.floor(Math.max(1, Math.floor(Math.log10(quantumPoints))) * (ascensionCount + 1) * artifacts);

/**
 * При скольких QP прибавка вырастет и какой станет (bigplan 77). На «сейчас или подождать» вкладка не отвечала:
 * шестое очко первого круга приходит только при миллионе, а сказано это было в одной справке.
 */
export function nextAscensionGain(quantumPoints: number, ascensionCount: number, artifacts: number): { at: number; gain: number } {
  const now = ascensionGain(quantumPoints, ascensionCount, artifacts);
  let at = 10 ** (Math.max(1, Math.floor(Math.log10(Math.max(1, quantumPoints)))) + 1);
  while (ascensionGain(at, ascensionCount, artifacts) <= now) at *= 10;
  return { at, gain: ascensionGain(at, ascensionCount, artifacts) };
}

export interface AscensionUpgrade {
  id: AscensionUpgradeId;
  name: string;
  icon: string;
  /** Цена уровня в AP. */
  cost: number;
  /** Прибавка за уровень: 0.05 — +5 %. */
  bonus: number;
  /** Какой множитель вознесения растёт. */
  target: 'qpGain' | 'globalProduction' | 'researchSpeed';
  /** К чему прибавка — для подписи. */
  effectLabel: string;
}

/**
 * Улучшения за Ascension Points. Без предела: очки приходят с каждым вознесением.
 *
 * Список был, а купить его было негде: AP копились и тратились только на мифические артефакты
 * (аудит 12.2026, п. 74). Три «разблокировки» отсюда убраны — повторяемые исследования, эволюцию
 * и процедурные галактики вознесение открывает само, и продавать их значило бы брать плату за
 * уже полученное.
 */
export const ASCENSION_UPGRADES: Record<AscensionUpgradeId, AscensionUpgrade> = {
  quantum_boost: {
    id: 'quantum_boost',
    name: 'Квантовое Усиление',
    icon: '✨',
    cost: 1,
    bonus: 0.1,
    target: 'qpGain',
    effectLabel: 'к получению Quantum Points',
  },
  production_ascension: {
    id: 'production_ascension',
    name: 'Вознесённое Производство',
    icon: '📈',
    cost: 2,
    bonus: 0.05,
    target: 'globalProduction',
    effectLabel: 'к производству',
  },
  research_transcendence: {
    id: 'research_transcendence',
    name: 'Трансцендентные Исследования',
    icon: '🔬',
    cost: 2,
    bonus: 0.08,
    target: 'researchSpeed',
    effectLabel: 'к скорости исследований',
  },
};

for (const upgrade of Object.values(ASCENSION_UPGRADES)) {
  tuneFields(upgrade, {
    prefix: `ascension.${upgrade.id}`,
    group: 'Вознесение',
    section: upgrade.name,
    fields: {
      cost: { label: 'Цена уровня', unit: 'AP', min: 1, max: 1e6, int: true },
      bonus: { label: 'Прибавка за уровень', hint: '0.05 — это +5 %', min: 0, max: 10, step: 0.01 },
    },
  });
}

/** Прибавка одного вознесения к каждому множителю: складываются, а не перемножаются. */
const PER_ASCENSION = { qpGain: 0.5, globalProduction: 0.1, researchSpeed: 0.2, startingCredits: 10_000 } as const;

/** Множители после `count` вознесений, без улучшений за AP. */
export const ascensionMultipliersFor = (count: number): AscensionMultipliers => ({
  qpGain: 1 + count * PER_ASCENSION.qpGain,
  globalProduction: 1 + count * PER_ASCENSION.globalProduction,
  researchSpeed: 1 + count * PER_ASCENSION.researchSpeed,
  startingCredits: count * PER_ASCENSION.startingCredits,
});

/** Что открывает каждое вознесение и где это искать. Порядок — порядок открытия. */
export const ASCENSION_UNLOCKS: readonly { id: keyof AscensionUnlocks; count: number; label: string; where: string }[] = [
  { id: 'infiniteResearch', count: 1, label: 'повторяемые исследования', where: 'раздел «Исследования»' },
  { id: 'buildingEvolution', count: 2, label: 'эволюция зданий', where: 'карточка здания, начиная с двадцатого уровня' },
  { id: 'proceduralGalaxies', count: 3, label: 'процедурные галактики', where: 'раздел «Галактики»' },
];

export const ascensionUnlocksFor = (count: number): AscensionUnlocks =>
  Object.fromEntries(ASCENSION_UNLOCKS.map((u) => [u.id, count >= u.count])) as unknown as AscensionUnlocks;

/** Множители вознесения вместе с купленными улучшениями — их читают тик, формула QP и панель. */
export function ascensionRunMultipliers(
  ascension: Pick<AscensionState, 'multipliers' | 'upgrades'>,
): AscensionMultipliers {
  const out = { ...ascension.multipliers };
  for (const upgrade of Object.values(ASCENSION_UPGRADES)) {
    const level = ascension.upgrades[upgrade.id] ?? 0;
    if (level > 0) out[upgrade.target] *= 1 + upgrade.bonus * level;
  }
  return out;
}
