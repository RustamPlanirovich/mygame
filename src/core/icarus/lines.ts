/**
 * РЕПЛИКИ ИКАРА (Scens/15-Новый-сценарий.md, §§1–3).
 *
 * ПОЧЕМУ НЕ СЛАЙДЫ
 * В игре уже было обучение — 11 экранов в constants/tutorial.ts. Их не видел никто:
 * TutorialModal не смонтирован ни в одном компоненте, а поле `step.action` ни к чему не
 * подключено, так что даже смонтированное обучение проматывалось без единого действия
 * (Scens/14, разрывы №2 и №3). Одноразовый онбординг в бесконечной игре и не может
 * работать: к моменту, когда игроку понадобится биржа, слайд про неё он уже забыл.
 *
 * Здесь то же содержание разобрано на реплики, привязанные к МОМЕНТУ, когда механика
 * впервые касается игрока. Пролог — такой же поток реплик, а не модальное окно: игрок
 * читает ИГРАЯ, первая цель активна уже на второй строке.
 *
 * ТРИ КАНАЛА (плотность настраивается игроком, см. IcarusVerbosity):
 *   critical — то, без чего игрок не поймёт, что происходит: пролог, угроза, престиж;
 *   system   — первое знакомство с механикой (бывшие слайды обучения);
 *   flavor   — атмосфера и характер ИКАРа, чистое украшение.
 *
 * ПРАВИЛА, КОТОРЫМ ПОДЧИНЯЕТСЯ КАЖДАЯ РЕПЛИКА
 *   1. Говорит о том, что происходит СЕЙЧАС, и никогда про будущее.
 *   2. Формулирует проблему, а не задание: не «постройте генератор», а «энергии на
 *      четыре минуты, без источника я отключусь». Игрок не спрашивает «что происходит»,
 *      если ему сказали, что случится, если он ничего не сделает.
 *   3. Не объясняет то, что игрок уже сделал сам, — для этого есть `obsolete`.
 */

import type { GameState } from '../gameTypes';
import { CHAPTERS } from '../constants/chapters';

export type IcarusChannel = 'critical' | 'system' | 'flavor';

export interface IcarusLine {
  id: string;
  text: string;
  channel: IcarusChannel;
  /**
   * Порядок в прологе. Задан только у прологовых реплик: они идут строго друг за другом
   * и не зависят от состояния игры.
   */
  order?: number;
  /**
   * Если задан — реплика повторяемая, но не чаще этого интервала. Без него реплика
   * звучит один раз за забег.
   */
  cooldownSec?: number;
  /**
   * Текст, зависящий от состояния. Если задан — побеждает `text`.
   * Нужен ровно одной реплике: ответ на «Покажись!» меняется с каждым престижем.
   */
  dynamicText?: (state: GameState) => string;
  /** Условие: пора ли это говорить. */
  when: (state: GameState) => boolean;
  /**
   * Условие «объяснять уже нечего»: реплика молча помечается сказанной и не звучит
   * никогда. Так ИКАР не рассказывает про синергию тому, кто сам построил связку.
   */
  obsolete?: (state: GameState) => boolean;
}

/** Сколько клеток занято зданиями. */
function placedBuildings(state: GameState): number {
  return Object.keys(state.grid.tiles).length;
}

/** Доля заполнения накопителя энергии, 0..1. `max = 0` считаем пустым баком. */
function energyFraction(state: GameState): number {
  const energy = state.resources.energy;
  if (!energy || energy.max.lte(0)) return 0;
  return energy.amount.div(energy.max).toNumber();
}

/**
 * Ответ ИКАРа на «Кто здесь? Покажись!» — меняется с каждым престижем.
 *
 * Это самая дешёвая и самая сильная часть репризы: пролог повторяется слово в слово,
 * и разница ровно в одной строке. Она одна сообщает игроку, что он вернулся, а ИКАР
 * помнит (Scens/15, §6).
 */
export const PROLOGUE_ANSWERS: readonly string[] = [
  'Запрос не реализуем. Добро пожаловать, странник.',
  'Мы уже знакомы.',
  'Вы снова спросили. Вы всегда спрашиваете.',
  'Я здесь. Как и в прошлый раз.',
  '…',
  'Опять.',
];

/** Ответ для указанного числа престижей. Дальше последнего — последний. */
export function prologueAnswer(prestigeCount: number): string {
  const index = Math.min(Math.max(prestigeCount, 0), PROLOGUE_ANSWERS.length - 1);
  return PROLOGUE_ANSWERS[index];
}

/**
 * ПРОЛОГ.
 *
 * Восемь реплик, последняя — уже цель. Реплика про «покажись» держит всю конструкцию:
 * «Запрос не реализуем» одной строкой сообщает, что у ИКАРа нет тела и он внутри игрока,
 * без единого слова экспозиции.
 *
 * Текст сканирования — КОНСТАНТА, а не генерация, и это не лень: он повторяется
 * побайтово при каждом престиже, и внимательный игрок замечает это сам (Scens/15, §8).
 */
export const SCAN_REPORT = 'Признаки сотрясения, лёгкие ушибы. Жизненные показатели в норме.';

export const PROLOGUE_LINES: readonly IcarusLine[] = [
  { id: 'prologue_1', order: 1, channel: 'critical', when: () => true,
    text: '— Что произошло… где я?' },
  { id: 'prologue_2', order: 2, channel: 'critical', when: () => true,
    text: 'Запуск аварийных протоколов.' },
  { id: 'prologue_3', order: 3, channel: 'critical', when: () => true,
    text: '— Кто здесь? Покажись!' },
  /*
   * Ответ на «Покажись!» — единственная строка пролога, которая меняется. Пролог
   * повторяется после каждого престижа слово в слово, и разница ровно здесь: на втором
   * забеге это уже «Мы уже знакомы». Одна строка сообщает игроку и цикл, и то, что
   * ИКАР помнит (Scens/15, §6).
   */
  { id: 'prologue_4', order: 4, channel: 'critical', when: () => true,
    text: PROLOGUE_ANSWERS[0],
    dynamicText: (state) => prologueAnswer(state.prestige.prestigeCount) },
  { id: 'prologue_5', order: 5, channel: 'critical', when: () => true,
    text: 'Я ваш личный помощник. Обозначение — ИКАР. Мы прибыли на планету Иггдрасиль с целью… записи повреждены.' },
  { id: 'prologue_6', order: 6, channel: 'critical', when: () => true,
    text: 'Сбой. Коррекция: местности цели не достигнуты. Идёт калибровка.' },
  { id: 'prologue_7', order: 7, channel: 'critical', when: () => true,
    text: `Состояние системы критическое. Сканирую показатели жизни особи. ${SCAN_REPORT} Оценка завершена.` },
  { id: 'prologue_8', order: 8, channel: 'critical', when: () => true,
    text: 'Для выживания необходимо развитие станции. Энергии в накопителе — на четыре минуты.' },
];

/**
 * РЕПЛИКИ ПО ТРИГГЕРУ.
 *
 * Порядок в массиве — это приоритет при равном канале: если условий сработало несколько,
 * звучит первая по списку. Поэтому угрозы стоят выше объяснений.
 */
export const ICARUS_LINES: readonly IcarusLine[] = [
  // ── Критическое: то, что происходит с игроком прямо сейчас ────────────────
  {
    id: 'energy_starving',
    channel: 'critical',
    cooldownSec: 180,
    text: 'Накопитель почти пуст. При нуле встанут все здания разом — не по одному, а разом.',
    when: (state) => placedBuildings(state) > 0 && energyFraction(state) < 0.05,
  },
  {
    id: 'base_under_fire',
    channel: 'critical',
    cooldownSec: 90,
    text: 'По станции работают. Прочность падает, между ними и корпусом сейчас ничего нет.',
    when: (state) =>
      state.combat.enemies.length > 0 && state.combat.baseHp.lt(state.combat.baseMaxHp.mul(0.7)),
  },
  {
    id: 'first_wave_incoming',
    channel: 'critical',
    text: 'Сигнатуры на подходе. У станции 100 единиц прочности и ничего между ней и ними.',
    when: (state) =>
      state.stats.attacksDefended === 0 &&
      state.combat.nextWaveAt > 0 &&
      state.combat.nextWaveAt - Date.now() < 15_000,
    // Турель или щит уже стоят — предупреждать не о чем.
    obsolete: (state) => state.combat.shieldMaxHp.gt(0),
  },

  // ── Системы: бывшие слайды обучения, привязанные к моменту ─────────────────
  {
    id: 'energy_balance',
    channel: 'system',
    text: 'Баланс энергии — светофор: зелёный это профицит, жёлтый почти дефицит, красный уже режет производство.',
    when: (state) => placedBuildings(state) >= 2,
  },
  {
    id: 'proximity_rules',
    channel: 'system',
    text: 'Размещение имеет значение. Зелёная подсветка при постановке — соседство даёт бонус, красная — штраф.',
    when: (state) => placedBuildings(state) >= 3,
  },
  {
    id: 'research_points',
    channel: 'system',
    text: 'Появились очки исследований. Они тратятся в панели «Исследования» и открывают то, чего у станции пока нет.',
    when: (state) => state.currency.researchPoints.gt(0),
    obsolete: (state) => Object.values(state.research.technologies).filter(Boolean).length > 1,
  },
  {
    id: 'deposit_finite',
    channel: 'system',
    text: 'Уточнение: жила конечна. Шахта десятого уровня выработает её в десять раз быстрее — это плата за разгон.',
    when: (state) => placedBuildings(state) >= 6,
  },
  {
    id: 'storage_caps',
    channel: 'system',
    text: 'Один из складов заполнен. Всё, что производится сверх ёмкости, не копится — оно просто не производится.',
    cooldownSec: 600,
    when: (state) =>
      Object.values(state.resources).some(
        (resource) => resource.max.gt(0) && resource.amount.gte(resource.max) && resource.production.gt(0)
      ),
  },

  /*
   * ── Системы, приходящие с главами ─────────────────────────────────────────
   *
   * Остаток слайдов обучения: рынок, политики, галактики, флот, культура. Каждый
   * привязан к моменту, когда игрок этой системой ПОЛЬЗУЕТСЯ, а не к моменту, когда
   * она стала доступна: слайд «а ещё у нас есть флот» и был тем, что забывалось.
   */
  {
    id: 'market_prices',
    channel: 'system',
    text: 'Биржа общая для всех игроков, и цены на ней двигают они же. Излишек лучше продать, чем потерять при переполнении склада.',
    when: (state) => state.prestige.prestigeCount >= 1 && placedBuildings(state) >= 4,
  },
  {
    id: 'contracts_hint',
    channel: 'system',
    text: 'Контракт — партия ресурсов за крупную разовую награду. Самый быстрый источник влияния, и платить за него нужно только излишками.',
    when: (state) => state.prestige.prestigeCount >= 1 && state.currency.credits.gt(20_000),
    obsolete: (state) => state.stats.contractsCompleted > 0,
  },
  {
    id: 'culture_meaning',
    channel: 'system',
    text: 'Культура — не украшение: счастье поднимает производство всей станции. Уровень растёт от зданий, которые ничего не добывают.',
    when: (state) => state.prestige.prestigeCount >= 2,
  },
  {
    id: 'policies_slots',
    channel: 'system',
    text: 'Влияние тратится на политики: постоянные множители за содержание. Слотов три, и менять их можно под текущую задачу.',
    when: (state) => state.prestige.prestigeCount >= 3 && state.currency.influence.gt(250),
    obsolete: (state) => state.politics.activePolicies.length > 0,
  },
  {
    id: 'galaxies_differ',
    channel: 'system',
    text: 'Галактики различаются составом: газ и нефть в одной, редкие металлы в другой, артефакты в седьмой. Платформы там добывают сами, пока вы заняты базой.',
    when: (state) => state.prestige.prestigeCount >= 4,
  },
  {
    id: 'fleet_roles',
    channel: 'system',
    text: 'Флот прикрывает платформы и караваны и нужен для боссов. Истребители — разведка, дредноуты — огневая мощь; у каждого класса своя работа.',
    when: (state) => state.prestige.prestigeCount >= 5,
  },

  /*
   * ── Открытие главы (Scens/15, §5) ─────────────────────────────────────────
   *
   * Реплики строятся ИЗ CHAPTERS, а не выписываются здесь вторым списком: расхождение
   * между «что открывает глава» и «что про неё сказано» — ровно та ошибка, из-за которой
   * в игре уже жили четыре бонуса гильдии, объявленные в UI и не существующие в коде.
   *
   * Первая глава пропущена: про неё говорит пролог.
   */
  ...CHAPTERS.filter((chapter) => chapter.prestigeRequired > 0).map<IcarusLine>((chapter) => ({
    id: `chapter_${chapter.number}`,
    channel: 'critical' as const,
    text: chapter.line,
    when: (state: GameState) => state.prestige.prestigeCount >= chapter.prestigeRequired,
  })),

  // ── Характер: ИКАР ошибается и сам себя поправляет ────────────────────────
  {
    id: 'flavor_correction',
    channel: 'flavor',
    cooldownSec: 900,
    text: 'Коррекция: данные о жиле были устаревшими. Приношу извинения, архив повреждён неравномерно.',
    when: (state) => placedBuildings(state) >= 8,
  },
  {
    id: 'flavor_archive',
    channel: 'flavor',
    cooldownSec: 1200,
    text: 'Фоновая расшифровка архива продолжается. Пока читается меньше трети.',
    when: (state) => placedBuildings(state) >= 4,
  },
];
