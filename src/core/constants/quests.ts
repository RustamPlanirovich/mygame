/**
 * ПОРУЧЕНИЯ (Scens/16-Сценарий-2.0.md, §4).
 *
 * Параллельный цепочке целей слой наград. Цепочка ведёт за руку и объясняет механику,
 * поручения — платят за то, что игрок и так сделает, и дают на старте очки исследований,
 * которых больше взять негде.
 *
 * ПОЧЕМУ ТЕКСТЫ — ГОЛОСОМ ИКАРА
 * Было «Постройте Генератор Mk1 для производства энергии» рядом с репликой «энергии в
 * накопителе на четыре минуты»: два помощника, один сухой, второй живой, в одном логе.
 * Теперь поручение — это то, что ИКАР просит сделать, а не пункт списка.
 *
 * ПОЧЕМУ У ПОРУЧЕНИЙ ЕСТЬ ГЛАВА
 * Четыре из десяти поручений (продажа, галактика, платформа, корабль) целились в
 * системы, которых в первом забеге не существует. Они висели невыполнимыми всю первую
 * главу — и первое, что видел новичок в панели «Поручения», был список того, чего он
 * сделать не может. `prestigeRequired` прячет их до своей главы; панель фильтрует.
 *
 * ТЕКСТ БЕРЁТСЯ ОТСЮДА, А НЕ ИЗ СЕЙВА
 * Список поручений копируется в сейв целиком (activeQuests), поэтому у старых сейвов
 * остались бы старые заголовки. Панель показывает title/description из QUEST_DEFS по id,
 * а в сейве живёт только прогресс.
 */
import type { Quest } from '../gameTypes.tutorial';

export const STARTER_QUESTS: Quest[] = [
  {
    id: 'quest_first_generator',
    title: 'Дайте мне ток',
    description: 'Аварийный генератор — слабый, но он единственный, что можно поставить прямо сейчас.',
    type: 'build',
    target: 'generator_mk1',
    targetAmount: 1,
    currentAmount: 0,
    reward: {
      credits: 500,
      researchPoints: 50,
    },
    isCompleted: false,
    isActive: true,
  },
  {
    id: 'quest_coal_mine',
    title: 'Углерод для плавильни',
    // Было target: 'coal_mine' — такого здания нет, и угля нет даже среди ресурсов
    // (в игре `carbon`). Квест не мог выполниться никогда, а это 30 RP на старте,
    // когда других источников исследований почти нет.
    description: 'Сталь варится из руды и углерода. Сборщик углерода ставится на его жилу — она тоже рядом.',
    type: 'build',
    target: 'carbon_harvester_mk1',
    targetAmount: 1,
    currentAmount: 0,
    reward: {
      credits: 300,
      researchPoints: 30,
    },
    isCompleted: false,
    isActive: true,
  },
  {
    id: 'quest_research_lab',
    title: 'Мне нужно, чтобы кто-то читал архив',
    description: 'Исследовательский центр даёт очки исследований каждую секунду. Без него чертежи открываются только поручениями.',
    type: 'build',
    // Было 'research_center' без суффикса — 200 RP висели недостижимыми.
    target: 'research_center_mk1',
    targetAmount: 1,
    currentAmount: 0,
    reward: {
      credits: 1000,
      researchPoints: 200,
    },
    isCompleted: false,
    isActive: true,
  },
  {
    id: 'quest_first_tech',
    title: 'Первый восстановленный чертёж',
    description: 'Любая технология в панели «Исследования». Дальше архив читается легче.',
    type: 'research',
    target: 'any',
    targetAmount: 1,
    currentAmount: 0,
    // Было +10 влияния: в первом забеге его негде применить, а блок управления
    // восстанавливается только в четвёртой главе. Очки исследований нужнее.
    reward: {
      credits: 2000,
      researchPoints: 50,
    },
    isCompleted: false,
    isActive: true,
  },
  {
    id: 'quest_ten_buildings',
    title: 'Десять модулей — уже станция',
    description: 'Десять зданий любого типа. Ставьте родственные рядом: соседи прибавляют друг другу выпуск, а тесная группа складывается в район.',
    type: 'build',
    target: 'any',
    targetAmount: 10,
    currentAmount: 0,
    reward: {
      credits: 5000,
      researchPoints: 500,
    },
    isCompleted: false,
    isActive: true,
  },
  {
    id: 'quest_sell_resources',
    prestigeRequired: 1,
    title: 'Проверить, чего стоят наши излишки',
    description: 'Продайте что-нибудь на «Рынке», вкладка «Торговля». Цена всё время меняется.',
    type: 'produce',
    target: 'market_sale',
    targetAmount: 1,
    currentAmount: 0,
    reward: {
      credits: 1500,
    },
    isCompleted: false,
    isActive: true,
  },
  {
    id: 'quest_unlock_galaxy',
    prestigeRequired: 4,
    title: 'Дальномер показывает вторую систему',
    description: 'Откройте Газовые Гиганты — их отпирает газовая разведка. Там есть то, чего нет здесь.',
    type: 'explore',
    // Было 'gas_giants' — настоящий id второй галактики в galaxies.ts другой.
    target: 'galaxy_2_gas_giants',
    targetAmount: 1,
    currentAmount: 0,
    reward: {
      credits: 10000,
      researchPoints: 1000,
      influence: 50,
    },
    isCompleted: false,
    isActive: true,
  },
  {
    id: 'quest_build_platform',
    prestigeRequired: 4,
    title: 'Форпост, который работает без нас',
    description: 'Платформа в любой открытой галактике: своя сетка, свои жилы, своя оборона.',
    type: 'build',
    target: 'platform',
    targetAmount: 1,
    currentAmount: 0,
    reward: {
      credits: 15000,
      influence: 100,
    },
    isCompleted: false,
    isActive: true,
  },
  {
    id: 'quest_first_ship',
    prestigeRequired: 5,
    title: 'Собрать корабль по чужому чертежу',
    description: 'Первый корабль флота. Чертёж старше меня, но он собирается из того, что мы уже делаем.',
    type: 'build',
    target: 'ship',
    targetAmount: 1,
    currentAmount: 0,
    reward: {
      credits: 20000,
      influence: 150,
    },
    isCompleted: false,
    isActive: true,
  },
  {
    id: 'quest_defeat_enemy',
    title: 'Показать им, что станция огрызается',
    description: 'Уничтожьте хотя бы одного из тех, кто приходит по расписанию. Турели считаются.',
    type: 'combat',
    target: 'enemy',
    targetAmount: 1,
    currentAmount: 0,
    reward: {
      credits: 10000,
      researchPoints: 500,
    },
    isCompleted: false,
    isActive: true,
  },
];

/** Определение поручения по id — текст и глава берутся отсюда, прогресс из сейва. */
export const QUEST_DEFS: Readonly<Record<string, Quest>> = Object.fromEntries(
  STARTER_QUESTS.map((quest) => [quest.id, quest])
);

/**
 * Награда поручения — из определения, а не из сейва (Scens/18, §7). Текст уже берётся так же:
 * сейв хранит поручение целиком, и без этого старые сейвы навсегда платили бы старые награды —
 * в том числе влияние в первой главе, которое из поручений сознательно убрано (Scens/16, §1.4).
 * Поручение, которого в определениях нет (удалено из игры), платит то, что записано у него.
 */
export function questReward(quest: Quest): Quest['reward'] {
  return QUEST_DEFS[quest.id]?.reward ?? quest.reward;
}

/** Награды, которые уже заработаны и ждут кнопки «Забрать» (bigplan 71). */
export function readyQuestRewards(quests: readonly Quest[]): { count: number; credits: number; researchPoints: number; influence: number } {
  const ready = quests.filter((q) => q.isActive && q.isCompleted);
  const sum = (of: 'credits' | 'researchPoints' | 'influence') => ready.reduce((total, q) => total + (questReward(q)[of] ?? 0), 0);
  return { count: ready.length, credits: sum('credits'), researchPoints: sum('researchPoints'), influence: sum('influence') };
}

/** Поручения, которые видны при таком числе престижей. */
export function isQuestVisible(quest: Quest, prestigeCount: number): boolean {
  const def = QUEST_DEFS[quest.id] ?? quest;
  return prestigeCount >= (def.prestigeRequired ?? 0);
}

/**
 * Поручения для панели: «Готово» и «В процессе» (аудит 12.2026, п. 141).
 *
 * «Готово» — отдельным списком, а не флагом на карточке: панель отбирала только невыполненные, а
 * кнопка «Забрать» рисовалась только у выполненных, — и награду не мог забрать никто. Глава
 * фильтрует лишь те, что в процессе: заработанное обязано быть видно в любой главе, иначе
 * поручение, выполненное ветераном заранее, спрятало бы свою награду.
 */
export function splitQuests(
  quests: readonly Quest[],
  prestigeCount: number,
): { ready: Quest[]; inProgress: Quest[] } {
  return {
    ready: quests.filter((q) => q.isActive && q.isCompleted),
    inProgress: quests.filter((q) => q.isActive && !q.isCompleted && isQuestVisible(q, prestigeCount)),
  };
}

/**
 * Сколько выполнено и через сколько перезапусков откроется следующее (bigplan 77). «Новых поручений пока нет.» не говорило
 * ни когда они будут, ни что для этого сделать. `restarts: null` — скрытых больше нет.
 */
export function questOutlook(
  quests: readonly Quest[],
  completed: readonly string[],
  prestigeCount: number,
): { done: number; total: number; restarts: number | null } {
  const hidden = quests
    .filter((q) => q.isActive && !q.isCompleted && !isQuestVisible(q, prestigeCount))
    .map((q) => ((QUEST_DEFS[q.id] ?? q).prestigeRequired ?? 0) - prestigeCount);
  return {
    done: STARTER_QUESTS.filter(({ id }) => completed.includes(id)).length,
    total: STARTER_QUESTS.length,
    restarts: hidden.length > 0 ? Math.min(...hidden) : null,
  };
}
