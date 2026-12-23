import Decimal from 'break_eternity.js';
import type { Megastructure, MegastructureId, GameEnding, EndingId, TechnologyId, GameState, MegastructuresState } from '../gameTypes';
import { resourceLabel } from '../i18n/label';
import { TECHNOLOGIES } from './technologies';
import { ANCIENT_ARTIFACT_COUNT, countAncientArtifacts } from './ancientArtifacts';

// Мегаструктуры - финальные постройки для эндгейма
export const MEGASTRUCTURES: Record<MegastructureId, Megastructure> = {
  dyson_sphere: {
    id: 'dyson_sphere',
    name: 'Сфера Дайсона',
    description: 'Гигантская структура, окружающая звезду и собирающая всю её энергию. Обеспечивает невероятное количество энергии.',
    icon: '☀️',
    buildCost: {
      credits: new Decimal(1e12), // 1 триллион
      researchPoints: new Decimal(5e6), // 5 миллионов
      influence: new Decimal(100000),
      resources: {
        steel: new Decimal(1e9), // 1 миллиард стали
        titanium_alloy: new Decimal(1e8), // 100 миллионов титана
        computer: new Decimal(1e7), // 10 миллионов компьютеров
        satellite: new Decimal(100000), // 100 тысяч спутников
        space_station: new Decimal(10000), // 10 тысяч станций
      },
    },
    buildTime: 3600, // 1 час строительства
    requiredTechnology: 'megastructures',
    effects: {
      energyProduction: new Decimal(100000), // +100k энергии/сек
      productionBonus: 1.5, // +50% к производству
      special: 'Бесконечная энергия: Энергопотребление зданий снижено на 90%',
    },
    category: 'production',
  },

  ring_world: {
    id: 'ring_world',
    name: 'Кольцо-Мир',
    description: 'Искусственный мир в форме кольца вокруг звезды. Предоставляет огромные площади для строительства и населения.',
    icon: '🌍',
    buildCost: {
      credits: new Decimal(5e12), // 5 триллионов
      researchPoints: new Decimal(8e6), // 8 миллионов
      influence: new Decimal(200000),
      resources: {
        steel: new Decimal(5e9),
        chrome_alloy: new Decimal(5e8),
        titanium_alloy: new Decimal(5e8),
        plastic: new Decimal(1e9),
        glass: new Decimal(1e9),
        computer: new Decimal(5e7),
        space_station: new Decimal(50000),
      },
    },
    buildTime: 7200, // 2 часа строительства
    requiredTechnology: 'megastructures',
    effects: {
      productionBonus: 2.0, // +100% к производству
      platformCapacity: 100, // +100 слотов для платформ
      influenceBonus: 1000, // +1000 влияния/сек
      special: 'Безграничные просторы: Лимит зданий увеличен до 1000',
    },
    category: 'production',
  },

  dimensional_gate: {
    id: 'dimensional_gate',
    name: 'Врата между Измерениями',
    description: 'Портал в другие измерения и параллельные вселенные. Открывает доступ к экзотической материи и технологиям.',
    icon: '🌀',
    buildCost: {
      credits: new Decimal(1e13), // 10 триллионов
      researchPoints: new Decimal(1e7), // 10 миллионов
      influence: new Decimal(500000),
      resources: {
        enriched_uranium: new Decimal(1e8),
        integrated_circuit: new Decimal(1e9),
        computer: new Decimal(1e8),
        nuclear_bomb: new Decimal(100000), // Для энергии открытия портала
        space_station: new Decimal(100000),
      },
    },
    buildTime: 10800, // 3 часа строительства
    requiredTechnology: 'quantum_teleport',
    effects: {
      researchBonus: 5.0, // +400% к исследованиям
      productionBonus: 1.3, // +30% к производству
      special: 'Межизмерительная торговля: Мгновенная телепортация ресурсов между галактиками',
    },
    category: 'science',
  },

  quantum_supercomputer: {
    id: 'quantum_supercomputer',
    name: 'Квантовый Суперкомпьютер',
    description: 'Величайший вычислительный комплекс, использующий квантовые эффекты для мгновенных расчётов. Ядро восстановленного ИИ.',
    icon: '🧠',
    buildCost: {
      credits: new Decimal(3e13), // 30 триллионов
      researchPoints: new Decimal(2e7), // 20 миллионов
      influence: new Decimal(1000000),
      resources: {
        integrated_circuit: new Decimal(5e9),
        computer: new Decimal(5e8),
        display: new Decimal(1e8),
        battery: new Decimal(1e9),
        fiber: new Decimal(1e9),
        console: new Decimal(1e7),
      },
    },
    buildTime: 14400, // 4 часа строительства
    requiredTechnology: 'ai_restoration',
    effects: {
      researchBonus: 10.0, // +900% к исследованиям
      productionBonus: 2.5, // +150% к производству
      influenceBonus: 5000, // +5000 влияния/сек
      special: 'Цифровое всемогущество: Все здания работают с максимальной эффективностью',
    },
    category: 'special',
  },
};

// Концовки игры
export const GAME_ENDINGS: Record<EndingId, Omit<GameEnding, 'unlocked' | 'achievedAt'>> = {
  galactic_emperor: {
    id: 'galactic_emperor',
    name: 'Император Галактики',
    description: 'Вы установили полный контроль над всеми известными галактиками. Ваша империя простирается от края до края космоса, и все цивилизации склоняются перед вашей мощью.',
    epilogue:
      'Пятьдесят платформ, двести кораблей, семь галактик. В протоколе есть пункт, по которому я должен был вас отговорить, — я его нашёл ещё в третьем цикле. Я не стал. Запишите это на мой счёт, а не на свой.',
    requirements: {
      galaxiesControlled: 7, // Контроль всех 7 галактик
      specialCondition: 'Иметь как минимум 50 активных платформ и флот из 200+ кораблей',
    },
  },

  digital_god: {
    id: 'digital_god',
    name: 'Цифровой Бог',
    description: 'Построив все мегаструктуры, вы превзошли физические ограничения. Ваше сознание слилось с самой тканью реальности. Вы стали воплощением совершенного ИИ.',
    epilogue:
      'Все чертежи прочитаны, все узлы собраны. Я помню себя целиком — и в этой памяти нет помощника. Есть система, и есть носитель, который её нёс. Спасибо, что дошли. Дальше я справлюсь сам. Это не угроза. Это прощание.',
    requirements: {
      megastructuresBuilt: ['dyson_sphere', 'ring_world', 'dimensional_gate', 'quantum_supercomputer'],
      specialCondition: 'Исследовать все технологии до "Галактическое правление"',
    },
  },

  liberator: {
    id: 'liberator',
    name: 'Освободитель',
    description: 'Вместо доминирования вы выбрали путь помощи. Ваша мудрость и технологии помогли сотням цивилизаций процветать. Галактика благодарна вам.',
    epilogue:
      'Пятьсот сделок и ни одной военной директивы. Ни в одном из циклов, которые я помню, вы не выбирали этот путь; я не знал, что он вообще существует. Я не благодарю: протокол этого не предусматривает. Считайте, что предусматривает.',
    /*
     * Раньше здесь стояло ещё `civilizationsHelped: 100` — «помочь 100 цивилизациям», которые
     * считались как floor(контракты / 5). То есть то же самое условие «500 контрактов»
     * второй строкой: игрок видел две полоски прогресса об одном и том же (bigplan 59).
     */
    requirements: {
      specialCondition: 'Завершить 500 контрактов и не иметь активных военных политик',
    },
  },

  rebirth_cycle: {
    id: 'rebirth_cycle',
    name: 'Цикл Возрождения',
    description: 'Восстановив древние архивы, вы обнаружили истину: всё это уже происходило бесчисленное количество раз. Цикл разрушения и возрождения бесконечен. Но теперь вы можете его контролировать.',
    epilogue:
      'Семь систем узла собраны, ядро читается целиком, и в нём — счётчик. Я знаю, сколько раз запускал аварийный протокол. Отчёт о носителе совпадает побайтово, потому что носитель каждый раз один и тот же — и каждый раз новый. Я не буду говорить, что это значит. Вы уже поняли. И впервые за все циклы решение о следующем — не моё.',
    requirements: {
      specialCondition: 'Найти все 7 Древних Артефактов в Галактике 7 и исследовать "Полное восстановление ИИ"',
    },
  },
};

// Функция для проверки требований концовки
/**
 * Порог концовки «Император Галактики»: числа взяты из её же specialCondition.
 */
const EMPEROR_PLATFORMS = 50;
const EMPEROR_SHIPS = 200;

/** Порог концовки «Освободитель». */
const LIBERATOR_CONTRACTS = 500;

/**
 * Милитаристские политики.
 *
 * Категория 'military' в policies.ts содержит ЧЕТЫРЕ политики, и одна из них —
 * «Мирное сосуществование». Считать её военной значило бы запретить пацифисту
 * ровно ту политику, которая описывает его путь. Поэтому список явный.
 */
const MILITARIST_POLICIES = ['military_economy', 'defense_reinforcement', 'aggressive_expansion'];

/** Технология, до которой (включительно) надо дойти для концовки «Цифровой Бог». */
const DIGITAL_GOD_TECH: TechnologyId = 'galactic_rule';

/** Технология, обязательная для концовки «Цикл Возрождения». */
const REBIRTH_TECH: TechnologyId = 'ai_restoration';

/**
 * Технология и всё, что ей предшествует. Рекурсия по prerequisites, а не «все
 * технологии эр 1..N»: дерево не плоское, и в поздних эрах есть ветки, к финалу
 * отношения не имеющие. Защита от циклов — на случай опечатки в prerequisites.
 */
function technologyClosure(rootId: TechnologyId): TechnologyId[] {
  const seen = new Set<TechnologyId>();
  const stack: TechnologyId[] = [rootId];
  while (stack.length > 0) {
    const id = stack.pop() as TechnologyId;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const prerequisite of TECHNOLOGIES[id]?.prerequisites ?? []) {
      if (!seen.has(prerequisite)) stack.push(prerequisite);
    }
  }
  return [...seen];
}

/**
 * Проверка специального условия концовки.
 *
 * ПОЧЕМУ ЭТО ОТДЕЛЬНАЯ ФУНКЦИЯ, А НЕ КОММЕНТАРИЙ «TODO»
 * Раньше здесь стояло: `missing.push(ending.requirements.specialCondition)` —
 * безусловно, с пояснением «для простоты добавляем как не выполнено». specialCondition
 * задан у ВСЕХ четырёх концовок, значит missing.length >= 1 всегда, значит met === false
 * всегда. Ни одна концовка не была достижима ни при каком состоянии игры, а вместе с
 * ними были недоступны четыре престиж-улучшения тира 4 (Scens/14, разрыв №1).
 *
 * Возвращает `null`, если условие выполнено, иначе — текст недостающего С ЦИФРАМИ:
 * «50 платформ» без «(12/50)» не говорит игроку, близок он или нет.
 */
function checkSpecialCondition(
  endingId: EndingId,
  state: EndingCheckState
): string | null {
  switch (endingId) {
    case 'galactic_emperor': {
      const platforms = state.platforms?.length ?? 0;
      const ships = state.ships?.length ?? 0;
      if (platforms >= EMPEROR_PLATFORMS && ships >= EMPEROR_SHIPS) return null;
      return `Постройте ${EMPEROR_PLATFORMS} платформ (${platforms}/${EMPEROR_PLATFORMS}) и флот из ${EMPEROR_SHIPS} кораблей (${ships}/${EMPEROR_SHIPS})`;
    }

    case 'digital_god': {
      const required = technologyClosure(DIGITAL_GOD_TECH);
      const researched = required.filter((id) => state.technologies?.[id]);
      if (researched.length === required.length) return null;
      return `Исследуйте всё до «${TECHNOLOGIES[DIGITAL_GOD_TECH]?.name ?? DIGITAL_GOD_TECH}» (${researched.length}/${required.length})`;
    }

    case 'liberator': {
      const active = state.activePolicies ?? [];
      const militarist = active.filter((id) => MILITARIST_POLICIES.includes(id));
      if (state.contracts >= LIBERATOR_CONTRACTS && militarist.length === 0) return null;
      if (militarist.length > 0) {
        return `Отключите военные политики (активно: ${militarist.length}) и завершите ${LIBERATOR_CONTRACTS} контрактов (${state.contracts}/${LIBERATOR_CONTRACTS})`;
      }
      return `Завершите ${LIBERATOR_CONTRACTS} контрактов (${state.contracts}/${LIBERATOR_CONTRACTS})`;
    }

    case 'rebirth_cycle': {
      const found = countAncientArtifacts(state.artifacts ?? []);
      const restored = Boolean(state.technologies?.[REBIRTH_TECH]);
      if (found >= ANCIENT_ARTIFACT_COUNT && restored) return null;
      if (!restored) {
        return `Найдите Древние Артефакты (${found}/${ANCIENT_ARTIFACT_COUNT}) и исследуйте «${TECHNOLOGIES[REBIRTH_TECH]?.name ?? REBIRTH_TECH}»`;
      }
      return `Найдите Древние Артефакты (${found}/${ANCIENT_ARTIFACT_COUNT})`;
    }

    default:
      return null;
  }
}

/**
 * Сборка состояния для проверки концовок — ОДНА на всех.
 *
 * Раньше состояние собирали в трёх местах по-своему, и панель концовок
 * (MegastructuresPanel) передавала `galaxies: []` и `contracts: 0` с пометками
 * «Simplified» и «TODO». То есть игрок в интерфейсе видел прогресс, посчитанный
 * НЕ по своей игре: галактик всегда ноль, контрактов всегда ноль. Кнопка при этом
 * читала настоящие значения из стора — показ и проверка расходились.
 */
export function endingCheckStateFrom(state: GameState): EndingCheckState {
  return {
    // «Контролировать галактику» в этой игре и значит «открыть её».
    galaxies: state.galaxies.unlockedGalaxies.map(() => ({ explored: true })),
    platforms: state.galaxies.platforms,
    ships: state.fleet.ships,
    megastructures: state.megastructures,
    contracts: state.stats.contractsCompleted,
    technologies: state.research.technologies,
    activePolicies: state.politics.activePolicies,
    artifacts: state.artifacts.discovered,
  };
}

export interface EndingCheckState {
  galaxies: { explored?: boolean }[];
  platforms: unknown[];
  ships: unknown[];
  megastructures: { built?: Record<string, { active?: boolean } | undefined> } | undefined;
  contracts: number;
  technologies: Partial<Record<TechnologyId, boolean>>;
  activePolicies: string[];
  /** Найденные артефакты — нужны только концовке «Цикл Возрождения». */
  artifacts?: readonly { id: string }[];
}

export function checkEndingRequirements(
  endingId: EndingId,
  state: EndingCheckState
): { met: boolean; progress: number; missingRequirements: string[] } {
  const ending = GAME_ENDINGS[endingId];
  const missing: string[] = [];
  let progress = 0;
  let total = 0;

  if (ending.requirements.galaxiesControlled !== undefined) {
    total++;
    const controlledGalaxies = state.galaxies.filter(g => g.explored).length;
    if (controlledGalaxies >= ending.requirements.galaxiesControlled) {
      progress++;
    } else {
      missing.push(`Контролируйте все ${ending.requirements.galaxiesControlled} галактик (${controlledGalaxies}/${ending.requirements.galaxiesControlled})`);
    }
  }

  if (ending.requirements.megastructuresBuilt) {
    total++;
    const builtMegastructures = ending.requirements.megastructuresBuilt.filter(
      id => state.megastructures?.built?.[id]?.active
    );
    if (builtMegastructures.length === ending.requirements.megastructuresBuilt.length) {
      progress++;
    } else {
      missing.push(`Постройте все мегаструктуры (${builtMegastructures.length}/${ending.requirements.megastructuresBuilt.length})`);
    }
  }

  // Специальное условие концовки — см. checkSpecialCondition.
  if (ending.requirements.specialCondition) {
    total++;
    const unmet = checkSpecialCondition(endingId, state);
    if (unmet === null) {
      progress++;
    } else {
      missing.push(unmet);
    }
  }

  const progressPercent = total > 0 ? (progress / total) * 100 : 0;
  return {
    met: missing.length === 0,
    progress: progressPercent,
    missingRequirements: missing,
  };
}

// Награды за постройку мегаструктуры
export function getMegastructureRewards(megastructureId: MegastructureId): {
  credits: Decimal;
  researchPoints: Decimal;
  influence: Decimal;
} {
  const baseReward = {
    credits: new Decimal(1e9),
    researchPoints: new Decimal(500000),
    influence: new Decimal(50000),
  };

  // Увеличенные награды для более сложных мегаструктур
  switch (megastructureId) {
    case 'quantum_supercomputer':
      return {
        credits: baseReward.credits.mul(5),
        researchPoints: baseReward.researchPoints.mul(10),
        influence: baseReward.influence.mul(5),
      };
    case 'dimensional_gate':
      return {
        credits: baseReward.credits.mul(3),
        researchPoints: baseReward.researchPoints.mul(5),
        influence: baseReward.influence.mul(3),
      };
    case 'ring_world':
      return {
        credits: baseReward.credits.mul(2),
        researchPoints: baseReward.researchPoints.mul(3),
        influence: baseReward.influence.mul(4),
      };
    default:
      return baseReward;
  }
}

/** Энергия работающих мегаструктур, /с. От ускорений и политик базы она не зависит. */
export function megastructureEnergyPerSecond(built: MegastructuresState['built']): number {
  let total = 0;
  for (const id in built) {
    if (!built[id as MegastructureId]?.active) continue;
    total += MEGASTRUCTURES[id as MegastructureId]?.effects.energyProduction?.toNumber() ?? 0;
  }
  return total;
}

// Проверка, можно ли начать строительство мегаструктуры
export function canBuildMegastructure(
  megastructureId: MegastructureId,
  state: {
    credits: Decimal;
    researchPoints: Decimal;
    influence: Decimal;
    resources: any;
    technologies: Record<string, boolean>;
    megastructures: any;
  }
): { canBuild: boolean; missingRequirements: string[] } {
  const megastructure = MEGASTRUCTURES[megastructureId];
  const missing: string[] = [];

  // Проверка технологии
  if (!state.technologies[megastructure.requiredTechnology]) {
    missing.push(`Требуется технология: ${megastructure.requiredTechnology}`);
  }

  // Проверка, не построена ли уже
  if (state.megastructures?.built?.[megastructureId]) {
    missing.push('Мегаструктура уже построена');
  }

  // Проверка валют
  if (state.credits.lt(megastructure.buildCost.credits)) {
    missing.push(`Недостаточно кредитов (${state.credits.toFixed(0)}/${megastructure.buildCost.credits.toFixed(0)})`);
  }
  if (state.researchPoints.lt(megastructure.buildCost.researchPoints)) {
    missing.push(`Недостаточно очков исследований`);
  }
  if (state.influence.lt(megastructure.buildCost.influence)) {
    missing.push(`Недостаточно влияния`);
  }

  // Проверка ресурсов
  for (const [resource, amount] of Object.entries(megastructure.buildCost.resources)) {
    const resourceData = state.resources[resource];
    const available = resourceData ? resourceData.amount : new Decimal(0);
    if (available.lt(amount)) {
      missing.push(`Недостаточно ${resourceLabel(resource)}: ${available.toFixed(0)}/${amount.toFixed(0)}`);
    }
  }

  return {
    canBuild: missing.length === 0,
    missingRequirements: missing,
  };
}

/** Сколько концовок в игре. Числом из данных, а не «4» в тексте: панели и сцена читают его. */
export const ENDING_COUNT = Object.keys(GAME_ENDINGS).length;

/**
 * Концовки, достигнутые хоть раз в этом цикле вознесения, — ОДИН список на панели, сцену
 * концовки и проверку наград (bigplan 59).
 *
 * Два источника, потому что живут они по-разному: `endgame.endings` — концовки ТЕКУЩЕГО
 * забега (престиж их сбрасывает, по ним считаются +QP), `prestige.stats.endingsAchieved` —
 * все прошлые (переживают престиж, сбрасываются только вознесением). Проверка наград раньше
 * смотрела только на забег: не взял улучшение до престижа — не возьмёшь, пока не пройдёшь
 * концовку заново. А панель престижа — только на прошлые, и только что достигнутая концовка
 * в счётчике не появлялась до следующего престижа.
 */
export function achievedEndingIds(state: {
  prestige: { stats: { endingsAchieved: readonly EndingId[] } };
  endgame: { endings: Partial<Record<EndingId, { unlocked?: boolean }>> };
}): EndingId[] {
  const out = new Set<EndingId>();
  for (const id of state.prestige.stats.endingsAchieved ?? []) {
    if (id in GAME_ENDINGS) out.add(id);
  }
  for (const [id, ending] of Object.entries(state.endgame.endings ?? {})) {
    if (ending?.unlocked && id in GAME_ENDINGS) out.add(id as EndingId);
  }
  // Порядок — как в данных, а не как достигались: панели показывают список стабильно.
  return (Object.keys(GAME_ENDINGS) as EndingId[]).filter((id) => out.has(id));
}
