import type { Technology, TechnologyId } from '../gameTypes';
import { tuneFields } from '../tuning/balance';

// Complete technology tree organized by era
export const TECHNOLOGIES: Record<TechnologyId, Technology> = {
  // ERA 1: ВОССТАНОВЛЕНИЕ (Recovery)
  basic_mining: {
    id: 'basic_mining',
    name: 'Базовая добыча',
    description: 'Восстановленные чертежи добытчиков: руда, углерод, медь',
    era: 1,
    cost: 0, // Starting technology
    prerequisites: [],
    unlocks: {
      // Зданий coal_mine/iron_mine в каталоге нет: уголь даёт «Сборщик Углерода», руду —
      // «Авто-Майнер». Технология стартовая (INITIAL_RESEARCH.basic_mining = true), поэтому
      // именно эти три здания определяют, что игрок вообще может построить в первую минуту.
      buildings: ['carbon_harvester_mk1', 'miner_mk1', 'copper_mine_mk1'],
      resources: ['ore', 'carbon', 'copper']
    }
  },
  basic_processing: {
    id: 'basic_processing',
    name: 'Базовая переработка',
    description: 'Позволяет перерабатывать руду в сталь и другие базовые материалы',
    era: 1,
    /*
     * 150, а не 250: столько очков цепочка целей и стартовые поручения дают к моменту
     * шага «откройте переработку» (energy → mining → chains + два поручения). При 250
     * игрок упирался в шаг «сырьё есть, строить нечего» без единого способа добыть
     * недостающие 🔬, кроме как угадать, что за десять зданий дают 500 (Scens/16, §1.4).
     * Сумму проверяет тест в chapters.test.ts.
     */
    cost: 150,
    prerequisites: ['basic_mining'],
    unlocks: {
      buildings: ['steel_smelter_mk1'], // в каталоге сталелитейное здание называется «Плавильня: Сталь»
      resources: ['steel']
    }
  },
  /*
   * Была «Простые электростанции» за 150 🔬 с пустым списком зданий: угольной станции в
   * каталоге нет, а Аварийный Генератор нельзя прятать за технологию — он единственный
   * источник энергии на старте и цель первого поручения. Технология-предпосылка, которая
   * ничего не открывает, в первом забеге читалась как обман: шаг цепочки «откройте
   * технологию» закрывался ею, и игрок получал за свои очки ничего. Теперь она открывает
   * Энергохранилище — здание, которое до этого лежало в каталоге без замка (Scens/16, §1.5).
   *
   * Стоит ПОСЛЕ переработки и требует её (аудит 12.2026, п. 142). К шагу «откройте технологию»
   * у новичка ровно 160 🔬, а «Энергохранилища» стоили те же 150 и были первой строкой списка с
   * такой же кнопкой: выбрав их, он оставался с 10 🔬 и вставшей главой. Теперь на этом шаге
   * купить можно только то, что ведёт дальше.
   */
  simple_power: {
    id: 'simple_power',
    name: 'Энергохранилища',
    description: 'Крупные накопители: запас энергии на волну и на ночь',
    era: 1,
    cost: 150,
    prerequisites: ['basic_processing'],
    unlocks: {
      buildings: ['energy_storage_mk1']
    }
  },
  solar_panels: {
    id: 'solar_panels',
    name: 'Солнечные панели',
    description: 'Чистая и эффективная энергия от солнца',
    era: 1,
    cost: 600,
    prerequisites: ['simple_power'],
    unlocks: {
      buildings: ['solar_panel_mk1']
    }
  },

  // ERA 2: ИНДУСТРИАЛИЗАЦИЯ (Industrialization)
  gas_exploration: {
    id: 'gas_exploration',
    name: 'Газовая разведка',
    description: 'Технология добычи природного газа',
    era: 2,
    cost: 1200,
    prerequisites: ['basic_mining'],
    unlocks: {
      buildings: ['gas_well_mk1'],
      resources: ['natural_gas']
    }
  },
  oil_drilling: {
    id: 'oil_drilling',
    name: 'Нефтедобыча',
    description: 'Разведка и добыча нефти из недр планеты',
    era: 2,
    cost: 1800,
    prerequisites: ['gas_exploration'],
    unlocks: {
      buildings: ['oil_well_mk1'],
      resources: ['oil']
    }
  },
  advanced_processing: {
    id: 'advanced_processing',
    name: 'Продвинутая переработка',
    description: 'Сложные химические процессы переработки',
    era: 2,
    cost: 2200,
    prerequisites: ['basic_processing'],
    unlocks: {
      /*
       * Здания на химикатах, бензине и сплавах раньше не имели технологии и висели в каталоге с первой минуты (Scens/17, §1.1).
       *
       * Карьер и стекольный завод — здесь же, а не за «Полупроводниками» и «Стеклом» (аудит
       * 12.2026, п. 51): НПЗ, единственный источник пластика, сам стоит 30 стекла, и без них он
       * открывался зданием, которое нечем построить ещё 8 700 🔬. Весь порядок сторожит
       * techTreeSupply.test.ts.
       */
      buildings: ['oil_refinery_mk1', 'gas_refinery_mk1', 'chemical_plant_mk1', 'fuel_power_plant_mk1', 'liquid_fuel_plant_mk1', 'dynamite_factory_mk1', 'battery_factory_mk1', 'chrome_alloy_smelter_mk1', 'titanium_alloy_smelter_mk1', 'chrome_mine_mk1', 'titanium_mine_mk1', 'sand_quarry_mk1', 'glass_factory_mk1'],
      resources: ['gasoline', 'chemicals', 'sand', 'glass', 'plastic']
    }
  },
  plastics_glass: {
    id: 'plastics_glass',
    // Имя было «Пластик и стекло», но и то и другое теперь даёт ступень раньше; id прежний — он в сейвах.
    name: 'Волокно и двигатели',
    description: 'Волокно из пластика, композиты и двигатели на его основе',
    era: 2,
    cost: 3200,
    prerequisites: ['advanced_processing'],
    unlocks: {
      // Волокно — из пластика, двигатель — из волокна: без этой технологии им нечего потреблять.
      buildings: ['fiber_factory_mk1', 'engine_factory_mk1'],
      resources: ['fiber', 'engine']
    }
  },
  semiconductors: {
    id: 'semiconductors',
    name: 'Полупроводники',
    description: 'Основа современной электроники',
    era: 2,
    cost: 5500,
    prerequisites: ['plastics_glass'],
    unlocks: {
      buildings: ['semiconductor_factory_mk1'],
      resources: ['semiconductors']
    }
  },
  gas_power: {
    id: 'gas_power',
    name: 'Газовые электростанции',
    description: 'Эффективная генерация энергии из природного газа',
    era: 2,
    cost: 4500,
    prerequisites: ['gas_exploration', 'simple_power'],
    unlocks: {
      buildings: ['gas_power_plant_mk1']
    }
  },

  // ERA 3: ЭЛЕКТРОНИКА (Electronics)
  microchips: {
    id: 'microchips',
    name: 'Микросхемы',
    description: 'Интегральные схемы для сложных устройств',
    era: 3,
    cost: 8000,
    prerequisites: ['semiconductors'],
    unlocks: {
      buildings: ['ic_factory_mk1'], // «Завод Интегральных Микросхем» в каталоге сокращён до ic_factory_mk1
      resources: ['integrated_circuit']
    }
  },
  computers: {
    id: 'computers',
    name: 'Компьютеры',
    description: 'Вычислительные машины нового поколения',
    era: 3,
    cost: 12000,
    prerequisites: ['microchips'],
    unlocks: {
      // Лаборатория суперкомпьютеров — после компьютеров, а не с первой минуты.
      buildings: ['computer_factory_mk1', 'bitcoin_farm_mk1', 'supercomputer_lab_mk1'],
      resources: ['computer']
    }
  },
  displays: {
    id: 'displays',
    name: 'Экраны',
    description: 'Производство дисплеев и экранов',
    era: 3,
    cost: 10000,
    prerequisites: ['microchips'],
    unlocks: {
      buildings: ['display_factory_mk1'],
      resources: ['display']
    }
  },
  robotics: {
    id: 'robotics',
    name: 'Роботы',
    description: 'Автоматизированные машины для производства',
    era: 3,
    cost: 12000,
    prerequisites: ['computers'],
    unlocks: {
      buildings: ['robot_factory_mk1'],
      resources: ['robot']
    }
  },
  automation: {
    id: 'automation',
    name: 'Автоматизация производства',
    description: 'Полностью автоматизированные производственные линии',
    era: 3,
    cost: 18000,
    prerequisites: ['robotics'],
    unlocks: {
      buildings: ['logistics_hub_mk1', 'resource_accelerator_mk1', 'advanced_warehouse_mk1', 'recycler_mk1']
    }
  },

  // ERA 4: ВОЕННАЯ ПРОМЫШЛЕННОСТЬ (Military Industry)
  advanced_weapons: {
    id: 'advanced_weapons',
    name: 'Продвинутое оружие',
    description: 'Современные системы вооружений',
    era: 4,
    cost: 22000,
    prerequisites: ['automation'],
    unlocks: {
      buildings: ['weapon_factory_mk1'],
      resources: ['weapon']
    }
  },
  artillery: {
    id: 'artillery',
    name: 'Артиллерия',
    description: 'Тяжелое артиллерийское вооружение',
    era: 4,
    cost: 28000,
    prerequisites: ['advanced_weapons'],
    unlocks: {
      buildings: ['artillery_factory_mk1'],
      resources: ['artillery']
    }
  },
  defense_systems: {
    id: 'defense_systems',
    name: 'Защитные системы',
    description: 'Оборонительные сооружения и щиты',
    era: 4,
    cost: 30000,
    prerequisites: ['advanced_weapons'],
    unlocks: {
      // defense_platform в каталоге отсутствует вовсе. turret означал turret_mk1, но это базовая
      // «Турель Mk.I» — единственный источник урона по Глитчам на самой базе (CombatPanel и
      // HelpPanel учат строить её с первых минут). Убирать её за технологию 4-й эры значит
      // оставить новичка без обороны, поэтому она сознательно остаётся вне дерева.
      buildings: ['defense_turret_mk1', 'shield_generator_mk1', 'armor_plating_mk1']
    }
  },
  radar_tech: {
    id: 'radar_tech',
    name: 'Радары',
    description: 'Системы обнаружения и наведения',
    era: 4,
    cost: 28000,
    prerequisites: ['advanced_weapons'],
    unlocks: {
      buildings: ['radar_factory_mk1', 'radar_station_mk1'],
      resources: ['radar']
    }
  },
  nuclear_physics: {
    id: 'nuclear_physics',
    name: 'Ядерная физика',
    description: 'Исследование атомного ядра и радиации',
    era: 4,
    cost: 35000,
    prerequisites: ['defense_systems'],
    unlocks: {
      buildings: ['uranium_mine_mk1', 'uranium_enrichment_plant_mk1'],
      resources: ['uranium', 'enriched_uranium']
    }
  },
  nuclear_power: {
    id: 'nuclear_power',
    name: 'Атомная энергия',
    description: 'Чистая и мощная атомная энергетика',
    era: 4,
    cost: 45000,
    prerequisites: ['nuclear_physics'],
    unlocks: {
      buildings: ['nuclear_power_plant', 'nuclear_bomb_factory_mk1', 'power_substation_mk1', 'cooling_system_mk1'],
      resources: ['nuclear_bomb']
    }
  },
  advanced_defense: {
    id: 'advanced_defense',
    name: 'Продвинутая оборона',
    description: 'Улучшенные оборонительные системы для защиты платформ',
    era: 4,
    cost: 55000,
    prerequisites: ['defense_systems', 'radar_tech'],
    unlocks: {
      buildings: ['defense_turret_mk2', 'shield_generator_mk2']
    }
  },

  // ERA 5: КОСМИЧЕСКАЯ ЭРА (Space Era)
  rocket_science: {
    id: 'rocket_science',
    name: 'Ракетная техника',
    description: 'Технология создания ракет и реактивных двигателей',
    era: 5,
    cost: 50000,
    prerequisites: ['nuclear_power'],
    unlocks: {
      buildings: ['jet_engine_factory_mk1'],
      resources: ['jet_engine']
    }
  },
  satellites: {
    id: 'satellites',
    name: 'Спутники',
    description: 'Искусственные спутники для связи и наблюдения',
    era: 5,
    cost: 60000,
    prerequisites: ['rocket_science'],
    unlocks: {
      buildings: ['satellite_factory_mk1'],
      resources: ['satellite']
    }
  },
  spaceships: {
    id: 'spaceships',
    name: 'Космические корабли',
    description: 'Корабли для полетов в космосе',
    era: 5,
    cost: 80000,
    prerequisites: ['satellites'],
    unlocks: {
      buildings: ['rocket_factory_mk1', 'spaceship_factory_mk1'],
      resources: ['rocket', 'spaceship']
    }
  },
  interplanetary: {
    id: 'interplanetary',
    name: 'Межпланетные путешествия',
    description: 'Технологии для путешествий между планетами',
    era: 5,
    cost: 100000,
    prerequisites: ['spaceships'],
    unlocks: {
      buildings: ['console_factory_mk1'],
      resources: ['console']
    }
  },
  first_colony: {
    id: 'first_colony',
    name: 'Первая колония',
    description: 'Создание первых внепланетных поселений',
    era: 5,
    cost: 120000,
    prerequisites: ['interplanetary'],
    unlocks: {
      buildings: ['space_colony_mk1']
    }
  },

  // ERA 6: ГАЛАКТИЧЕСКАЯ ЭКСПАНСИЯ (Galactic Expansion)
  intergalactic_gates: {
    id: 'intergalactic_gates',
    name: 'Межгалактические врата',
    description: 'Мгновенные перемещения между галактиками',
    era: 6,
    cost: 150000,
    prerequisites: ['first_colony'],
    unlocks: {
      buildings: []
    }
  },
  space_stations: {
    id: 'space_stations',
    name: 'Космические станции',
    description: 'Огромные орбитальные комплексы',
    era: 6,
    cost: 200000,
    prerequisites: ['intergalactic_gates'],
    unlocks: {
      buildings: ['space_station_factory_mk1'],
      resources: ['space_station']
    }
  },
  quantum_tech: {
    id: 'quantum_tech',
    name: 'Квантовые технологии',
    description: 'Управление квантовыми состояниями материи',
    era: 6,
    cost: 250000,
    prerequisites: ['space_stations'],
    unlocks: {
      buildings: ['quantum_lab_mk1']
    }
  },
  advanced_colonies: {
    id: 'advanced_colonies',
    name: 'Продвинутые колонии',
    description: 'Самодостаточные колонии нового поколения',
    era: 6,
    cost: 300000,
    prerequisites: ['quantum_tech'],
    unlocks: {
      buildings: []
    }
  },
  galactic_fleet: {
    id: 'galactic_fleet',
    name: 'Галактический флот',
    description: 'Огромный военный флот для контроля галактики',
    era: 6,
    cost: 400000,
    prerequisites: ['advanced_colonies'],
    unlocks: {
      buildings: []
    }
  },

  // ERA 7: ДОМИНАЦИЯ (Domination)
  megastructures: {
    id: 'megastructures',
    name: 'Мегаструктуры',
    description: 'Гигантские космические сооружения: Сфера Дайсона и Кольцо-Мир',
    era: 7,
    cost: 500000,
    prerequisites: ['galactic_fleet'],
    unlocks: {
      buildings: [],
      special: ['dyson_sphere', 'ring_world'] // Мегаструктуры
    }
  },
  time_control: {
    id: 'time_control',
    name: 'Контроль времени',
    description: 'Манипуляции с пространством-временем для ускорения процессов',
    era: 7,
    cost: 700000,
    prerequisites: ['megastructures'],
    unlocks: {
      buildings: [],
      special: ['time_acceleration_policy'] // Разблокирует особые политики
    }
  },
  quantum_teleport: {
    id: 'quantum_teleport',
    name: 'Квантовая телепортация',
    description: 'Мгновенное перемещение материи. Открывает доступ к Вратам между Измерениями',
    era: 7,
    cost: 900000,
    prerequisites: ['time_control'],
    unlocks: {
      buildings: [],
      special: ['dimensional_gate'] // Мегаструктура
    }
  },
  ai_restoration: {
    id: 'ai_restoration',
    name: 'Полное восстановление ИИ',
    description: 'Восстановление всех систем древнего ИИ. Разблокирует Квантовый Суперкомпьютер',
    era: 7,
    cost: 1200000,
    prerequisites: ['quantum_teleport'],
    unlocks: {
      buildings: [],
      special: ['quantum_supercomputer'] // Финальная мегаструктура
    }
  },
  galactic_rule: {
    id: 'galactic_rule',
    name: 'Галактическое правление',
    description: 'Полный контроль над галактикой. Открывает путь к концовкам игры',
    era: 7,
    cost: 1500000,
    prerequisites: ['ai_restoration'],
    unlocks: {
      buildings: [],
      special: ['game_endings'] // Разблокирует систему концовок
    }
  },

  // ERA 6: РАЗВЛЕЧЕНИЯ И КУЛЬТУРА (Entertainment & Culture) - Фаза 3
  entertainment_industry: {
    id: 'entertainment_industry',
    name: 'Индустрия развлечений',
    description: 'Создание музыки, фильмов и видеоигр для космических колоний',
    era: 6,
    cost: 300000,
    prerequisites: ['space_stations'],
    unlocks: {
      buildings: ['recording_studio_mk1', 'film_studio_mk1', 'game_studio_mk1'],
      resources: ['music_album', 'movie', 'video_game']
    }
  },
  digital_media: {
    id: 'digital_media',
    name: 'Цифровые медиа',
    description: 'Стриминговые сервисы и устройства виртуальной реальности',
    era: 6,
    cost: 400000,
    prerequisites: ['entertainment_industry'],
    unlocks: {
      buildings: ['streaming_center_mk1', 'vr_factory_mk1', 'ar_factory_mk1', 'console_factory_mk2', 'tv_factory_mk1'],
      resources: ['streaming_service', 'vr_headset', 'ar_glasses', 'gaming_console', 'smart_tv']
    }
  },
  cultural_renaissance: {
    id: 'cultural_renaissance',
    name: 'Культурный ренессанс',
    description: 'Расцвет искусства, литературы и моды в галактических колониях',
    era: 6,
    cost: 350000,
    prerequisites: ['space_stations'],
    unlocks: {
      buildings: ['art_gallery_mk1', 'sculptor_workshop_mk1', 'publishing_house_mk1', 'architecture_bureau_mk1', 'fashion_house_mk1', 'jewelry_workshop_mk1'],
      resources: ['artwork', 'sculpture', 'literature', 'architecture', 'fashion', 'jewelry']
    }
  },

  // ERA 7: СОЦИАЛЬНЫЕ СЕТИ И БИОТЕХ (Social Networks & Biotech) - Фаза 3
  social_engineering: {
    id: 'social_engineering',
    name: 'Социальная инженерия',
    description: 'Глобальные социальные сети и системы коммуникации',
    era: 7,
    cost: 600000,
    prerequisites: ['galactic_fleet'],
    unlocks: {
      buildings: ['data_center_mk1', 'comm_hub_mk1', 'search_cluster_mk1'],
      resources: ['social_network', 'messaging_app', 'search_engine']
    }
  },
  cloud_computing: {
    id: 'cloud_computing',
    name: 'Облачные вычисления',
    description: 'Распределённые вычисления, ИИ-ассистенты и криптовалюты',
    era: 7,
    cost: 700000,
    prerequisites: ['social_engineering'],
    unlocks: {
      buildings: ['cloud_farm_mk1', 'ai_lab_mk1', 'mining_rig_mk1'],
      resources: ['cloud_service', 'ai_assistant', 'cryptocurrency']
    }
  },
  biotechnology: {
    id: 'biotechnology',
    name: 'Биотехнологии',
    description: 'Производство медикаментов и вакцин для космических колоний',
    era: 7,
    cost: 800000,
    prerequisites: ['quantum_tech'],
    unlocks: {
      buildings: ['pharma_factory_mk1', 'biolab_mk1', 'implant_factory_mk1'],
      resources: ['medicine', 'vaccine', 'bioimplant']
    }
  },
  genetic_engineering: {
    id: 'genetic_engineering',
    name: 'Генная инженерия',
    description: 'Генная терапия и технологии криоконсервации',
    era: 7,
    cost: 1000000,
    prerequisites: ['biotechnology'],
    unlocks: {
      buildings: ['gene_lab_mk1', 'cryo_facility_mk1'],
      resources: ['gene_therapy', 'cryonics']
    }
  },

  // ERA 8: МЕГАСТРУКТУРЫ И ИНФРАСТРУКТУРА - Фаза 3
  megastructure_engineering: {
    id: 'megastructure_engineering',
    name: 'Инженерия мегаструктур',
    description: 'Создание орбитальных хабитатов и компонентов Сферы Дайсона',
    era: 8,
    cost: 2000000,
    prerequisites: ['galactic_rule'],
    unlocks: {
      buildings: ['habitat_constructor_mk1', 'dyson_forge_mk1'],
      resources: ['orbital_habitat', 'dyson_component']
    }
  },
  warp_physics: {
    id: 'warp_physics',
    name: 'Варп-физика',
    description: 'Искривление пространства-времени и квантовые вычисления нового поколения',
    era: 8,
    cost: 3000000,
    prerequisites: ['megastructure_engineering'],
    unlocks: {
      buildings: ['warp_assembly_mk1', 'quantum_lab_mk2'],
      resources: ['warp_core', 'quantum_computer']
    }
  },
  antimatter_synthesis: {
    id: 'antimatter_synthesis',
    name: 'Синтез антиматерии',
    description: 'Создание и хранение антиматерии - самого мощного источника энергии',
    era: 8,
    cost: 5000000,
    prerequisites: ['warp_physics'],
    unlocks: {
      buildings: ['antimatter_reactor_mk1'],
      resources: ['antimatter']
    }
  },

  // ERA 9: ТРАНСЦЕНДЕНТНОСТЬ - Фаза 3
  singularity_science: {
    id: 'singularity_science',
    name: 'Наука сингулярности',
    description: 'Исследование чёрных дыр и манипуляция временем',
    era: 9,
    cost: 10000000,
    prerequisites: ['antimatter_synthesis'],
    unlocks: {
      buildings: ['singularity_chamber_mk1', 'temporal_forge_mk1'],
      resources: ['singularity_core', 'time_crystal']
    }
  },
  transcendence: {
    id: 'transcendence',
    name: 'Трансцендентность',
    description: 'Выход за пределы известной реальности. Создание измерительных разрывов и эссенции вознесения',
    era: 9,
    cost: 50000000,
    prerequisites: ['singularity_science'],
    unlocks: {
      buildings: ['rift_generator_mk1', 'omega_synthesizer_mk1', 'ascension_altar_mk1'],
      resources: ['dimensional_rift', 'omega_matter', 'ascension_essence'],
      /*
       * Здесь стояло `special: ['true_ascension'] // Финальная концовка`. Это обещание ничем
       * не подкреплялось: `special` технологий никто не читает, а вознесение (performAscension)
       * требует престижей, QP и мегаструктур, но не этой технологии. Трансцендентность —
       * вершина 9-й эры и источник поздних ресурсов, а не концовка (AGENT_SCENARIO_IMPLEMENTATION, P0.2).
       */
    }
  }
};

/*
 * Цена каждой технологии в очках исследований — параметр (группа «Технологии», подгруппа —
 * эра). Поле `cost` становится геттером: дерево технологий, проверка «можно ли открыть» и
 * формула престижа читают его как раньше.
 *
 * Стартовые технологии (цена 0) не параметризуются: они открыты с начала забега, их цену
 * никто не платит, а престиж по признаку `cost > 0` отличает их от исследованных — ползунок
 * здесь только превратил бы стартовую технологию в бесплатные очки престижа.
 */
for (const tech of Object.values(TECHNOLOGIES)) {
  if (tech.cost <= 0) continue;
  tuneFields(tech, {
    prefix: `technologies.${tech.id}`,
    group: 'Технологии',
    section: `Эра ${tech.era}`,
    fields: {
      // Не ноль: нулевая цена — признак стартовой технологии для формулы престижа.
      cost: { label: `${tech.name}: цена`, unit: 'очков', min: 1, max: 1e15, step: 10 },
    },
  });
}

// Helper function to check if a technology can be researched
export function canResearchTechnology(
  techId: TechnologyId,
  unlockedTechs: Record<TechnologyId, boolean>,
  researchPoints: number
): boolean {
  const tech = TECHNOLOGIES[techId];
  
  // Already unlocked
  if (unlockedTechs[techId]) {
    return false;
  }
  
  // Check if enough research points
  if (researchPoints < tech.cost) {
    return false;
  }
  
  // Check prerequisites
  for (const prereq of tech.prerequisites) {
    if (!unlockedTechs[prereq]) {
      return false;
    }
  }
  
  return true;
}

// Get all technologies for a specific era
export function getTechnologiesByEra(era: number): Technology[] {
  return Object.values(TECHNOLOGIES).filter(tech => tech.era === era);
}

// Get tech tree structure for visualization
export function getTechTreeStructure() {
  const eras = new Map<number, Technology[]>();
  
  for (const tech of Object.values(TECHNOLOGIES)) {
    if (!eras.has(tech.era)) {
      eras.set(tech.era, []);
    }
    eras.get(tech.era)!.push(tech);
  }
  
  return Array.from(eras.entries())
    .sort(([a], [b]) => a - b)
    .map(([era, techs]) => ({ era, technologies: techs }));
}

export const ERA_NAMES: Record<number, string> = {
  1: 'Эра 1: Восстановление',
  2: 'Эра 2: Индустриализация',
  3: 'Эра 3: Электроника',
  4: 'Эра 4: Военная промышленность',
  5: 'Эра 5: Космическая эра',
  6: 'Эра 6: Галактическая экспансия',
  7: 'Эра 7: Доминация',
  8: 'Эра 8: Мегаструктуры',
  9: 'Эра 9: Трансцендентность'
};

// Check if a building is unlocked based on technologies
export function isBuildingUnlocked(
  buildingId: string,
  unlockedTechs: Record<TechnologyId, boolean>
): boolean {
  // Find which technology unlocks this building
  for (const tech of Object.values(TECHNOLOGIES)) {
    if (tech.unlocks.buildings?.includes(buildingId)) {
      // Check if this technology is unlocked
      if (!unlockedTechs[tech.id]) {
        return false; // Building is locked
      }
    }
  }
  
  // If no technology specifies this building, it's unlocked by default (legacy buildings)
  return true;
}

// Get the technology that unlocks a building
export function getTechnologyForBuilding(buildingId: string): Technology | null {
  for (const tech of Object.values(TECHNOLOGIES)) {
    if (tech.unlocks.buildings?.includes(buildingId)) {
      return tech;
    }
  }
  return null;
}
