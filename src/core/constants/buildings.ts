/**
 * КАТАЛОГ ЗДАНИЙ: таблица «как в коде» и она же с правками администратора.
 *
 * Вынесен из `gameStore.ts` (аудит 12.2026, п. 112). Новое здание добавляют сюда; состояние из
 * каталога строит только `getTunedBuildingCatalog()` — почему, написано у него.
 */

import type { Building } from '../gameTypes';
import { D } from '../math/format';
import { cultureGridBuildings } from './cultureBuildings';
import { getProximityRulesForBuilding } from './proximityRules';
import { applyBuildingTuning, setBaseBuildingCatalog } from '../tuning/buildingTuning';
import { getTuningOverrides, getTuningVersion } from '../tuning/tuning';

/*
 * Рецепты: выпуск стоит хотя бы в 1,3 раза дороже сырья по базовым ценам рынка (аудит 12.2026, п. 105).
 * Раньше 22 рецепта из 44 переводили сырьё в убыток: продать компьютер выходило дешевле, чем
 * микросхемы, из которых он собран, — и длинные цепочки было выгоднее не строить. Менялись только
 * выпуск и расход, а не цены: цены общие с биржей сервера. Держит `gameStore.recipes.test.ts`.
 */
const INITIAL_BUILDINGS: Building[] = [
  {
    id: 'generator_mk1',
    name: 'Аварийный Генератор',
    description: "Старый, но надежный генератор. Вырабатывает мало энергии. Радиус покрытия: 3 клетки.",
    /*
     * Без цены в энергии (Scens/18, §1). При дефиците потребители съедают ровно всё
     * произведённое и буфер не растёт; генератор за 5 ⚡ после первого же майнера
     * (1,8 ⚡/с против 1 ⚡/с) становился недостижим — проверено прогоном стора:
     * энергия 0, эффективность 0,56, кредиты лежат. Источник энергии обязан ставиться
     * и при пустом накопителе, иначе из дефицита нет выхода, кроме сноса.
     */
    baseCost: {},
    creditCost: D(50),
    costFactor: 1.15,
    production: { energy: D(1) },
    powerGridRadius: 3,
    count: 0
  },
  {
    id: 'battery_mk1',
    name: 'Малый Конденсатор',
    description: "Увеличивает лимит хранения энергии.",
    baseCost: { energy: D(50) },
    creditCost: D(150),
    costFactor: 1.15,
    production: {},
    productionMultipliers: { energy: D(50) }, // Adds 50 to max energy
    count: 0
  },
  {
    id: 'miner_mk1',
    name: 'Авто-Майнер v1',
    description: "Автоматический бур для добычи железной руды.",
    baseCost: { energy: D(100) },
    creditCost: D(250),
    costFactor: 1.15,
    production: { ore: D(0.6) },
    energyConsumption: D(1.8),
    count: 0
  },
  {
    id: 'ice_extractor_mk1',
    name: 'Экстрактор Льда v1',
    description: "Собирает водяной лед из фрагментов астероидов.",
    baseCost: { energy: D(120) },
    creditCost: D(280),
    costFactor: 1.15,
    production: { ice: D(0.4) },
    energyConsumption: D(1.8),
    count: 0
  },
  {
    id: 'carbon_harvester_mk1',
    name: 'Сборщик Углерода v1',
    description: "Извлекает углерод из пылевых облаков и шлама.",
    baseCost: { energy: D(140) },
    creditCost: D(320),
    costFactor: 1.15,
    production: { carbon: D(0.3) },
    energyConsumption: D(1.5),
    count: 0
  },
  {
    id: 'warehouse_mk1',
    name: 'Складской Модуль',
    description: 'Часть общего склада базы: добавляет вместимость всем ресурсам за уровень (сырьё/переработка/космос/спец.). Здания в радиусе 2 клеток сдают выпуск сюда и берут входы отсюда, без штрафа дальности.',
    baseCost: { energy: D(250), ore: D(25) },
    creditCost: D(500),
    costFactor: 1.15,
    production: {},
    productionMultipliers: { ore: D(500), ice: D(500), carbon: D(500), steel: D(200) },
    energyConsumption: D(0.5),
    logisticsRadius: 2,
    count: 0
  },
  {
    id: 'steel_smelter_mk1',
    name: 'Плавильня: Сталь',
    description: "Переработка: Железная руда + Углерод -> Сталь.",
    baseCost: { energy: D(400), ore: D(120), carbon: D(60) },
    creditCost: D(800),
    costFactor: 1.15,
    consumption: { energy: D(1.2), ore: D(0.8), carbon: D(0.4) },
    production: { steel: D(0.4) },
    count: 0
  },
  {
    id: 'turret_mk1',
    name: 'Турель Mk.I',
    description: 'Автоматическая турель. Стреляет по Глитчам и потребляет энергию во время боя.',
    /*
     * 450 ⚡, а не 550 (Scens/19, этап 2.2). Стартовый лимит накопителя — 500: турель за 550
     * нельзя было купить в принципе, пока игрок не догадается поставить два конденсатора,
     * о которых цепочка первой главы не говорит ни слова. Проба жадным ботом по цепочке
     * (gameStore.firstSteel.test.ts) упиралась в это молча. Сталь — настоящие ворота, они на месте.
     */
    baseCost: { energy: D(450), steel: D(12) },
    creditCost: D(1200),
    costFactor: 1.18,
    production: {},
    combat: { dps: D(3.0), energyPerSecond: D(0.9) },
    count: 0
  },
  {
    id: 'shield_mk1',
    name: 'Щитовой Модуль Mk.I',
    description: 'Поднимает щит базы. Во время волны регенерирует щит за ⚡ и сначала поглощает урон.',
    baseCost: { energy: D(650), steel: D(18) },
    creditCost: D(1400),
    costFactor: 1.18,
    production: {},
    defense: { shieldMaxHp: D(35), shieldRegenPerSecond: D(1.4), energyPerSecond: D(1.1) },
    count: 0
  },
  {
    id: 'dark_matter_condenser_mk1',
    name: 'Конденсатор Тёмной Материи Mk.I',
    description: 'Экзотическая установка. Конденсирует Тёмную Материю из энергии и углерода.',
    baseCost: { energy: D(1500), steel: D(40) },
    creditCost: D(3000),
    costFactor: 1.20,
    consumption: { energy: D(3.2), carbon: D(0.8) },
    production: { dark_matter: D(0.02) },
    count: 0
  },
  // Фаза 2: Новые добывающие здания
  {
    id: 'gas_well_mk1',
    name: 'Газовая Скважина v1',
    description: 'Добывает природный газ из подземных залежей.',
    baseCost: { energy: D(200), steel: D(15) },
    creditCost: D(500),
    costFactor: 1.15,
    production: { natural_gas: D(0.5) },
    energyConsumption: D(2.0),
    count: 0
  },
  {
    id: 'oil_well_mk1',
    name: 'Нефтяная Скважина v1',
    description: 'Добывает сырую нефть из месторождений.',
    baseCost: { energy: D(250), steel: D(20) },
    creditCost: D(600),
    costFactor: 1.15,
    production: { oil: D(0.35) },
    energyConsumption: D(2.2),
    count: 0
  },
  {
    id: 'sand_quarry_mk1',
    name: 'Карьер Песка v1',
    description: 'Добывает песок для производства стекла.',
    baseCost: { energy: D(150), steel: D(10) },
    creditCost: D(300),
    costFactor: 1.15,
    production: { sand: D(0.6) },
    energyConsumption: D(1.5),
    count: 0
  },
  // Фаза 2.2: Энергетические здания
  {
    id: 'solar_panel_mk1',
    name: 'Солнечная Панель v1',
    description: 'Экологичный источник энергии. Преобразует солнечный свет в электричество. Радиус покрытия: 5 клеток.',
    baseCost: { steel: D(20) },
    creditCost: D(400),
    costFactor: 1.15,
    production: { energy: D(3.5) },
    energyConsumption: D(0),
    powerGridRadius: 5,
    count: 0
  },
  {
    id: 'gas_power_plant_mk1',
    name: 'Газовая Электростанция v1',
    description: 'Сжигает природный газ для производства большого количества энергии. Радиус покрытия: 5 клеток.',
    baseCost: { steel: D(50), plastic: D(30) },
    creditCost: D(1000),
    costFactor: 1.15,
    consumption: { natural_gas: D(1) },
    production: { energy: D(24) },
    powerGridRadius: 5,
    count: 0
  },
  {
    id: 'fuel_power_plant_mk1',
    name: 'Бензиновая Электростанция v1',
    description: 'Работает на бензине. Высокая мощность при компактном размере. Радиус покрытия: 5 клеток.',
    baseCost: { steel: D(60), plastic: D(25) },
    creditCost: D(1200),
    costFactor: 1.15,
    consumption: { gasoline: D(0.5) },
    production: { energy: D(40) },
    powerGridRadius: 5,
    count: 0
  },
  {
    id: 'energy_storage_mk1',
    name: 'Энергохранилище v1',
    description: 'Продвинутое хранилище энергии. Значительно увеличивает лимит.',
    // Медь, а не пластик: здание первой эры, а пластик появляется во второй (аудит 12.2026, п. 51).
    baseCost: { steel: D(80), copper: D(50) },
    creditCost: D(1500),
    costFactor: 1.15,
    production: {},
    productionMultipliers: { energy: D(500) }, // Adds 500 to max energy
    energyConsumption: D(0.3),
    count: 0
  },
  // Фаза 2: Перерабатывающие здания
  {
    id: 'oil_refinery_mk1',
    name: 'Нефтеперерабатывающий Завод v1',
    description: 'Переработка: Нефть -> Бензин + Пластик.',
    baseCost: { energy: D(600), steel: D(50), glass: D(30) },
    creditCost: D(1800),
    costFactor: 1.15,
    consumption: { energy: D(2.0), oil: D(0.5) },
    production: { gasoline: D(0.35), plastic: D(0.2) },
    count: 0
  },
  {
    id: 'glass_factory_mk1',
    name: 'Стекольный Завод v1',
    description: 'Переработка: Песок -> Стекло.',
    baseCost: { energy: D(500), steel: D(30) },
    creditCost: D(1000),
    costFactor: 1.15,
    consumption: { energy: D(1.5), sand: D(0.8) },
    production: { glass: D(0.4) },
    count: 0
  },
  {
    id: 'chemical_plant_mk1',
    name: 'Химический Завод v1',
    description: 'Переработка: Нефть + Природный газ -> Химикаты.',
    baseCost: { energy: D(800), steel: D(60) },
    creditCost: D(2200),
    costFactor: 1.15,
    consumption: { energy: D(2.5), oil: D(0.3), natural_gas: D(0.4) },
    production: { chemicals: D(0.36) },
    count: 0
  },
  // Фаза 2.3: Металлические шахты
  {
    id: 'uranium_mine_mk1',
    name: 'Урановая Шахта v1',
    description: 'Добывает радиоактивный уран из месторождений. Требует особой осторожности.',
    baseCost: { steel: D(100), plastic: D(50) },
    creditCost: D(2000),
    costFactor: 1.15,
    production: { uranium: D(0.18) },
    energyConsumption: D(4.0),
    count: 0
  },
  {
    id: 'chrome_mine_mk1',
    name: 'Хромовая Шахта v1',
    description: 'Добывает хром — редкий металл для высокопрочных сплавов.',
    baseCost: { steel: D(80), plastic: D(40) },
    creditCost: D(1600),
    costFactor: 1.15,
    production: { chrome: D(0.22) },
    energyConsumption: D(3.5),
    count: 0
  },
  {
    id: 'titanium_mine_mk1',
    name: 'Титановая Шахта v1',
    description: 'Добывает титан — лёгкий и прочный металл для космических конструкций.',
    baseCost: { steel: D(90), plastic: D(45) },
    creditCost: D(1800),
    costFactor: 1.15,
    production: { titanium: D(0.2) },
    energyConsumption: D(3.8),
    count: 0
  },
  // Фаза 2.4: Перерабатывающие здания
  {
    id: 'copper_mine_mk1',
    name: 'Медный Рудник v1',
    description: 'Добывает медь — проводящий металл для электроники.',
    baseCost: { steel: D(60), ore: D(80) },
    creditCost: D(1300),
    costFactor: 1.13,
    production: { copper: D(0.25) },
    energyConsumption: D(3.0),
    count: 0
  },
  {
    id: 'gas_refinery_mk1',
    name: 'Газоперерабатывающий Завод v1',
    description: 'Перерабатывает природный газ в бензин.',
    baseCost: { steel: D(85), plastic: D(55), glass: D(40) },
    creditCost: D(1800),
    costFactor: 1.14,
    production: { gasoline: D(0.35) },
    consumption: { natural_gas: D(0.5) },
    energyConsumption: D(4.5),
    count: 0
  },
  {
    id: 'semiconductor_factory_mk1',
    name: 'Завод Полупроводников v1',
    description: 'Производит полупроводники из меди и песка — основа современной электроники.',
    baseCost: { steel: D(120), plastic: D(70), glass: D(60) },
    creditCost: D(3000),
    costFactor: 1.16,
    production: { semiconductors: D(0.15) },
    consumption: { copper: D(0.2), sand: D(0.3) },
    energyConsumption: D(5.5),
    count: 0
  },
  {
    id: 'dynamite_factory_mk1',
    name: 'Динамитная Фабрика v1',
    description: 'Производит динамит из химикатов — мощное взрывчатое вещество.',
    baseCost: { steel: D(95), plastic: D(50), glass: D(35) },
    creditCost: D(1900),
    costFactor: 1.13,
    production: { dynamite: D(0.22) },
    consumption: { chemicals: D(0.25) },
    energyConsumption: D(4.2),
    count: 0
  },
  {
    id: 'fiber_factory_mk1',
    name: 'Завод Волокон v1',
    description: 'Производит высокопрочное волокно из пластика для различных применений.',
    baseCost: { steel: D(75), plastic: D(80) },
    creditCost: D(1600),
    costFactor: 1.12,
    production: { fiber: D(0.25) },
    consumption: { plastic: D(0.28) },
    energyConsumption: D(3.8),
    count: 0
  },
  // Фаза 2.6: Сложные производственные здания
  {
    id: 'ic_factory_mk1',
    name: 'Завод Интегральных Микросхем v1',
    description: 'Производит интегральные микросхемы из полупроводников — основа современной электроники.',
    baseCost: { steel: D(150), plastic: D(90), glass: D(80) },
    creditCost: D(3500),
    costFactor: 1.18,
    production: { integrated_circuit: D(0.15) },
    consumption: { semiconductors: D(0.15), copper: D(0.12) },
    energyConsumption: D(7.0),
    count: 0
  },
  {
    id: 'battery_factory_mk1',
    name: 'Завод Аккумуляторов v1',
    description: 'Производит мощные аккумуляторы для хранения энергии.',
    baseCost: { steel: D(110), plastic: D(70), chemicals: D(60) },
    creditCost: D(2600),
    costFactor: 1.16,
    production: { battery: D(0.12) },
    consumption: { copper: D(0.18), chemicals: D(0.15) },
    energyConsumption: D(6.2),
    count: 0
  },
  {
    id: 'engine_factory_mk1',
    name: 'Завод Двигателей v1',
    description: 'Производит двигатели для различных механизмов.',
    baseCost: { steel: D(180), chrome: D(50), titanium: D(40) },
    creditCost: D(3800),
    costFactor: 1.19,
    production: { engine: D(0.12) },
    consumption: { steel: D(0.25), copper: D(0.15), fiber: D(0.12) },
    energyConsumption: D(8.5),
    count: 0
  },
  {
    id: 'display_factory_mk1',
    name: 'Завод Экранов v1',
    description: 'Производит дисплеи и экраны для различного оборудования.',
    baseCost: { steel: D(130), glass: D(100), plastic: D(80) },
    creditCost: D(2900),
    costFactor: 1.17,
    production: { display: D(0.12) },
    consumption: { glass: D(0.22), semiconductors: D(0.08) },
    energyConsumption: D(6.8),
    count: 0
  },
  {
    id: 'computer_factory_mk1',
    name: 'Компьютерная Фабрика v1',
    description: 'Собирает компьютеры из комплектующих — вершина технологий.',
    baseCost: { steel: D(200), plastic: D(120), glass: D(100) },
    creditCost: D(6000),
    costFactor: 1.22,
    production: { computer: D(0.10) },
    consumption: { integrated_circuit: D(0.07), display: D(0.05), battery: D(0.035) },
    energyConsumption: D(9.0),
    count: 0
  },
  {
    id: 'liquid_fuel_plant_mk1',
    name: 'Завод Жидкого Топлива v1',
    description: 'Производит высокооктановое жидкое топливо из нефти.',
    baseCost: { steel: D(140), plastic: D(80), glass: D(60) },
    creditCost: D(2800),
    costFactor: 1.15,
    production: { liquid_fuel: D(0.38) },
    consumption: { oil: D(0.4), chemicals: D(0.18) },
    energyConsumption: D(7.0),
    count: 0
  },
  {
    id: 'chrome_alloy_smelter_mk1',
    name: 'Плавильня Хромовых Сплавов v1',
    description: 'Производит прочные хромовые сплавы из хрома и стали.',
    baseCost: { steel: D(160), ore: D(120) },
    creditCost: D(3000),
    costFactor: 1.17,
    production: { chrome_alloy: D(0.25) },
    consumption: { chrome: D(0.2), steel: D(0.15) },
    energyConsumption: D(8.0),
    count: 0
  },
  {
    id: 'titanium_alloy_smelter_mk1',
    name: 'Плавильня Титановых Сплавов v1',
    description: 'Производит легкие и прочные титановые сплавы для космических конструкций.',
    baseCost: { steel: D(180), titanium: D(80) },
    creditCost: D(3500),
    costFactor: 1.18,
    production: { titanium_alloy: D(0.21) },
    consumption: { titanium: D(0.18), steel: D(0.15) },
    energyConsumption: D(8.5),
    count: 0
  },
  {
    id: 'uranium_enrichment_plant_mk1',
    name: 'Завод Обогащения Урана v1',
    description: 'Обогащает уран для ядерных реакторов — опасная, но необходимая технология.',
    baseCost: { steel: D(250), chrome: D(100), titanium: D(80) },
    creditCost: D(6000),
    costFactor: 1.25,
    production: { enriched_uranium: D(0.07) },
    consumption: { uranium: D(0.10), chemicals: D(0.14) },
    energyConsumption: D(12.0),
    count: 0
  },
  {
    /*
     * id БЕЗ суффикса `_mk1`, в отличие от остального каталога: и дерево технологий
     * (nuclear_power.unlocks.buildings), и достижение `nuclear_engineer` ищут ровно
     * `nuclear_power_plant`. Оба сравнивают строки точно, поэтому `_mk1` оставил бы
     * станцию без техгейта (isBuildingUnlocked не нашёл бы технологию и разрешил
     * постройку с нуля) и сделал бы достижение невыполнимым.
     */
    id: 'nuclear_power_plant',
    name: 'Атомная Электростанция',
    description: 'Реактор на обогащённом уране. Огромная выработка энергии ценой радиоактивных отходов. Радиус покрытия: 8 клеток.',
    baseCost: { steel: D(400), chrome_alloy: D(150), titanium: D(120), glass: D(80) },
    creditCost: D(25000),
    costFactor: 1.28,
    consumption: { enriched_uranium: D(0.03) },
    production: { energy: D(180) },
    powerGridRadius: 8,
    count: 0
  },
  // Фаза 2.7: Военные здания
  {
    id: 'weapon_factory_mk1',
    name: 'Оружейный Завод v1',
    description: 'Производит оружие для обороны — стрелковое вооружение и защитные системы.',
    baseCost: { steel: D(140), chrome: D(60), plastic: D(50) },
    creditCost: D(2800),
    costFactor: 1.17,
    production: { weapon: D(0.15) },
    consumption: { steel: D(0.2), chrome: D(0.12), dynamite: D(0.08) },
    energyConsumption: D(7.0),
    count: 0
  },
  {
    id: 'artillery_factory_mk1',
    name: 'Артиллерийский Завод v1',
    description: 'Производит тяжёлую артиллерию для обороны базы от массированных атак.',
    baseCost: { steel: D(200), chrome_alloy: D(80), titanium: D(60) },
    creditCost: D(4200),
    costFactor: 1.20,
    production: { artillery: D(0.10) },
    consumption: { steel: D(0.15), chrome_alloy: D(0.09), dynamite: D(0.06) },
    energyConsumption: D(9.0),
    count: 0
  },
  {
    id: 'radar_factory_mk1',
    name: 'Завод Радаров v1',
    description: 'Производит радарные системы для раннего обнаружения угроз.',
    baseCost: { steel: D(160), copper: D(100), semiconductors: D(70) },
    creditCost: D(3500),
    costFactor: 1.18,
    production: { radar: D(0.15) },
    consumption: { steel: D(0.18), copper: D(0.15), integrated_circuit: D(0.1) },
    energyConsumption: D(8.0),
    count: 0
  },
  {
    id: 'nuclear_bomb_factory_mk1',
    name: 'Завод Ядерных Бомб v1',
    description: 'Производит ядерное оружие — последний аргумент в экстремальных ситуациях.',
    baseCost: { steel: D(300), titanium_alloy: D(120), computer: D(50) },
    creditCost: D(10000),
    costFactor: 1.30,
    production: { nuclear_bomb: D(0.04) },
    consumption: { enriched_uranium: D(0.045), titanium_alloy: D(0.06), integrated_circuit: D(0.07) },
    energyConsumption: D(15.0),
    count: 0
  },
  // Фаза 2.8: Космические здания
  {
    id: 'jet_engine_factory_mk1',
    name: 'Завод Реактивных Двигателей v1',
    description: 'Производит мощные реактивные двигатели для космических кораблей.',
    baseCost: { steel: D(250), titanium_alloy: D(150), engine: D(80) },
    creditCost: D(7000),
    costFactor: 1.22,
    production: { jet_engine: D(0.10) },
    consumption: { titanium_alloy: D(0.10), engine: D(0.08), liquid_fuel: D(0.15) },
    energyConsumption: D(12.0),
    count: 0
  },
  {
    id: 'satellite_factory_mk1',
    name: 'Завод Спутников v1',
    description: 'Производит орбитальные спутники для связи и разведки.',
    baseCost: { steel: D(200), computer: D(60), battery: D(40) },
    creditCost: D(5500),
    costFactor: 1.20,
    production: { satellite: D(0.07) },
    consumption: { steel: D(0.10), computer: D(0.07), integrated_circuit: D(0.09) },
    energyConsumption: D(9.0),
    count: 0
  },
  {
    id: 'rocket_factory_mk1',
    name: 'Ракетный Завод v1',
    description: 'Производит ракеты-носители для космических запусков.',
    baseCost: { steel: D(300), titanium_alloy: D(180), liquid_fuel: D(200) },
    creditCost: D(8000),
    costFactor: 1.24,
    production: { rocket: D(0.07) },
    consumption: { steel: D(0.15), titanium_alloy: D(0.12), liquid_fuel: D(0.24) },
    energyConsumption: D(14.0),
    count: 0
  },
  {
    id: 'spaceship_factory_mk1',
    name: 'Завод Космических Кораблей v1',
    description: 'Производит звездолёты для дальних космических экспедиций.',
    baseCost: { steel: D(400), titanium_alloy: D(250), jet_engine: D(60), computer: D(80) },
    creditCost: D(10000),
    costFactor: 1.28,
    production: { spaceship: D(0.06) },
    consumption: { titanium_alloy: D(0.14), jet_engine: D(0.04), computer: D(0.05) },
    energyConsumption: D(18.0),
    count: 0
  },
  {
    id: 'console_factory_mk1',
    name: 'Консольный Завод v1',
    description: 'Производит управляющие консоли для космических систем.',
    baseCost: { steel: D(180), computer: D(70), display: D(50) },
    creditCost: D(5500),
    costFactor: 1.18,
    production: { console: D(0.12) },
    consumption: { computer: D(0.055), display: D(0.035), integrated_circuit: D(0.07) },
    energyConsumption: D(7.5),
    count: 0
  },
  {
    id: 'space_station_factory_mk1',
    name: 'Завод Космических Станций v1',
    description: 'Производит орбитальные станции — венец космических технологий.',
    baseCost: { steel: D(500), titanium_alloy: D(300), spaceship: D(40), console: D(60) },
    creditCost: D(15000),
    costFactor: 1.35,
    production: { space_station: D(0.035) },
    consumption: { steel: D(0.16), titanium_alloy: D(0.14), spaceship: D(0.02), console: D(0.035) },
    energyConsumption: D(25.0),
    count: 0
  },
  {
    id: 'space_colony_mk1',
    name: 'Космическая Колония v1',
    description: 'Самодостаточная колония в космосе. Производит множество ресурсов автономно.',
    // Корабли той же цены вместо станций: станции открываются двумя технологиями позже (аудит 12.2026, п. 51).
    baseCost: { steel: D(800), spaceship: D(20), computer: D(150), battery: D(200) },
    creditCost: D(50000),
    costFactor: 1.40,
    production: { 
      energy: D(60), 
      // Окупалась за 3 минуты против часа у соседних поздних зданий (аудит 12.2026, п. 106).
      steel: D(0.4),
      computer: D(0.08),
      liquid_fuel: D(0.4),
      satellite: D(0.015)
    },
    consumption: { },
    energyConsumption: D(0),
    count: 0
  },
  // Фаза 2.9: Специальные здания
  {
    id: 'robot_factory_mk1',
    name: 'Завод Роботов v1',
    description: 'Производит автоматизированных роботов для ускорения производства.',
    baseCost: { steel: D(350), computer: D(120), engine: D(80), integrated_circuit: D(100) },
    creditCost: D(12000),
    costFactor: 1.25,
    production: { robot: D(0.12) },
    consumption: { steel: D(0.10), computer: D(0.065), engine: D(0.04), integrated_circuit: D(0.05) },
    energyConsumption: D(18.0),
    count: 0
  },
  {
    id: 'resource_accelerator_mk1',
    name: 'Ускоритель Ресурсов v1',
    description: 'Ускоряет добычу: +50% каждому добытчику в радиусе 3 клеток. Второй ускоритель рядом ничего не добавляет.',
    baseCost: { steel: D(500), computer: D(150), battery: D(120), robot: D(20) },
    creditCost: D(20000),
    costFactor: 1.30,
    production: { },
    consumption: { },
    energyConsumption: D(25.0),
    // Соседство — правила core/constants/proximityRules.ts; числа в описании сверяет buildingDescriptions.test.ts
    count: 0
  },
  {
    id: 'recycler_mk1',
    name: 'Переработчик Мусора v1',
    description: 'Перерабатывает отходы производства, возвращая часть ресурсов.',
    baseCost: { steel: D(300), computer: D(80), robot: D(15) },
    creditCost: D(12000),
    costFactor: 1.22,
    production: { 
      ore: D(2.0),
      steel: D(1.0),
      plastic: D(0.5),
      copper: D(0.8)
    },
    consumption: { },
    energyConsumption: D(15.0),
    count: 0
  },
  {
    id: 'bitcoin_farm_mk1',
    name: 'Ферма Биткоинов v1',
    description: 'Майнит криптовалюту, конвертируя её в кредиты. Требует огромного количества энергии.',
    baseCost: { steel: D(600), computer: D(200), battery: D(150) },
    creditCost: D(25000),
    costFactor: 1.35,
    production: { },
    consumption: { },
    energyConsumption: D(80.0),
    // Особый эффект: генерирует кредиты напрямую (будет реализовано отдельно)
    count: 0
  },
  {
    id: 'advanced_warehouse_mk1',
    name: 'Продвинутое Хранилище v1',
    description: 'Часть общего склада базы: значительно добавляет вместимость всем ресурсам за уровень. Здания в радиусе 5 клеток сдают выпуск сюда и берут входы отсюда, без штрафа дальности.',
    baseCost: { steel: D(400), titanium_alloy: D(100), robot: D(25) },
    creditCost: D(18000),
    costFactor: 1.20,
    production: { },
    consumption: { },
    energyConsumption: D(8.0),
    logisticsRadius: 5,
    productionMultipliers: {
      ore: D(1000),
      ice: D(1000),
      carbon: D(1000),
      steel: D(500),
      natural_gas: D(800),
      oil: D(800),
      plastic: D(600),
      glass: D(600),
      copper: D(600),
      semiconductors: D(400),
      integrated_circuit: D(300),
      battery: D(350),
      computer: D(250),
      weapon: D(300),
      jet_engine: D(200),
      satellite: D(150),
      spaceship: D(100),
    },
    count: 0
  },
  {
    id: 'logistics_hub_mk1',
    name: 'Логистический Центр v1',
    description: 'Заводы и добытчики в радиусе 4 клеток работают на 15% быстрее. В радиусе 10 клеток убирает штраф дальности.',
    baseCost: { steel: D(450), computer: D(100), robot: D(30) },
    creditCost: D(15000),
    costFactor: 1.28,
    production: { },
    consumption: { },
    energyConsumption: D(25.0),
    logisticsRadius: 10,
    // Соседство — правила core/constants/proximityRules.ts; числа в описании сверяет buildingDescriptions.test.ts
    count: 0
  },
  {
    id: 'power_substation_mk1',
    name: 'Подстанция v1',
    description: 'Расширяет энергосеть: питает здания в радиусе 3 клеток.',
    baseCost: { steel: D(350), copper: D(150), battery: D(100) },
    creditCost: D(16000),
    costFactor: 1.25,
    production: { },
    consumption: { },
    energyConsumption: D(5.0),
    powerGridRadius: 3,
    // Соседство — правила core/constants/proximityRules.ts; числа в описании сверяет buildingDescriptions.test.ts
    count: 0
  },
  {
    id: 'cooling_system_mk1',
    name: 'Система Охлаждения v1',
    description: 'Охлаждает соседей в радиусе 2 клеток: плавильня стали +25%, завод полупроводников +30%, ферма биткоинов +40%.',
    baseCost: { steel: D(300), plastic: D(100), liquid_fuel: D(80) },
    creditCost: D(14000),
    costFactor: 1.24,
    production: { },
    consumption: { liquid_fuel: D(0.5) },
    energyConsumption: D(12.0),
    // Соседство — правила core/constants/proximityRules.ts; числа в описании сверяет buildingDescriptions.test.ts
    count: 0
  },
  // Фаза 4: Исследовательские здания
  {
    id: 'research_center_mk1',
    name: 'Исследовательский Центр v1',
    description: 'Генерирует очки исследований (ОИ) для разблокировки новых технологий.',
    /*
     * Сталь и лёд, а не компьютеры и пластик (Scens/18, §2). Компьютеры — третья эра
     * (~34 000 🔬), а это единственное здание, которое очки исследований производит: первая
     * глава ждала бы лабораторию 60 часов на демоне-Архивариусе. Лёд гарантирован у базы
     * (STARTER_DEPOSITS) — в отличие от меди, которой на конкретной карте может не быть.
     */
    baseCost: { steel: D(200), ice: D(120) },
    /*
     * Было 5000. Пока кредиты не списывались, цена ничего не решала; со списанием центры забирали
     * три четверти всех трат, и «Автоматизация» открывалась на 1,5–2 ч позже (аудит 12.2026, п. 72).
     */
    creditCost: D(1500),
    costFactor: 1.22,
    production: { },
    consumption: { },
    energyConsumption: D(8.0),
    // Особый эффект: генерирует RP (будет реализовано отдельно)
    count: 0
  },
  {
    id: 'supercomputer_lab_mk1',
    name: 'Лаборатория Супер Компьютеров v1',
    description: 'Продвинутая лаборатория с мощными вычислительными системами. Генерирует больше очков исследований.',
    baseCost: { steel: D(500), computer: D(80), battery: D(60), display: D(50) },
    creditCost: D(15000),
    costFactor: 1.25,
    production: { },
    consumption: { },
    energyConsumption: D(30.0),
    // Особый эффект: генерирует больше RP (будет реализовано отдельно)
    count: 0
  },
  {
    id: 'quantum_lab_mk1',
    name: 'Лаборатория Квантовых Компьютеров v1',
    description: 'Революционная квантовая лаборатория. Даёт больше всего очков исследований.',
    baseCost: { steel: D(1000), computer: D(500), enriched_uranium: D(200), titanium_alloy: D(300) },
    creditCost: D(50000),
    costFactor: 1.30,
    production: { },
    // Аудит 12.2026, п. 55: было 0,5 в секунду — полтора десятка АЭС урана на одну лабораторию.
    // Пока сырьё не списывалось, этого никто не замечал; норма под стать прочим тратам урана.
    consumption: { enriched_uranium: D('0.02') },
    energyConsumption: D(80.0),
    // Особый эффект: генерирует максимальное количество RP (будет реализовано отдельно)
    count: 0
  },
  // Фаза 5: Политический центр
  {
    id: 'political_center_mk1',
    name: 'Политический Центр v1',
    description: 'Центр управления политиками. Генерирует влияние и позволяет активировать политики.',
    baseCost: { steel: D(300), computer: D(100), display: D(50), plastic: D(200) },
    creditCost: D(10000),
    costFactor: 1.25,
    production: { },
    consumption: { },
    energyConsumption: D(15.0),
    // Влияние: ставка — в core/production/currencyRates.ts (INFLUENCE_PER_SECOND), тратится на политики.
    count: 0
  },
  // Фаза 7: Оборонительные здания для платформ
  {
    id: 'defense_turret_mk1',
    name: 'Защитная Турель v1',
    description: 'Автоматическая турель для защиты платформы. Атакует вражеские корабли в радиусе действия.',
    // Наведение — компьютеры, а не радары той же цены: радары за чертежом в 15 QP, и платформу, которую
    // замок уже разрешил строить, нечем было защитить (bigplan 71, А8). Сторожит techTreeSupply.test.ts.
    baseCost: { steel: D(400), weapon: D(20), computer: D(4), integrated_circuit: D(30) },
    creditCost: D(8000),
    costFactor: 1.22,
    production: { },
    consumption: { },
    energyConsumption: D(12.0),
    combat: { dps: D(25.0), energyPerSecond: D(8.0) },
    count: 0
  },
  {
    id: 'defense_turret_mk2',
    name: 'Защитная Турель v2',
    description: 'Улучшенная турель с большей мощностью и дальностью стрельбы.',
    baseCost: { steel: D(800), weapon: D(50), artillery: D(15), computer: D(40) },
    creditCost: D(18000),
    costFactor: 1.25,
    production: { },
    consumption: { },
    energyConsumption: D(22.0),
    combat: { dps: D(60.0), energyPerSecond: D(15.0) },
    count: 0
  },
  {
    id: 'radar_station_mk1',
    name: 'Радарная Станция v1',
    description: 'Наведение турелей: на платформе +25% к урону всех её турелей за радар (до двух), на базе +25% к урону турелей в радиусе 3 клеток.',
    baseCost: { steel: D(600), radar: D(30), computer: D(60), display: D(40) },
    creditCost: D(12000),
    costFactor: 1.23,
    production: { },
    consumption: { },
    energyConsumption: D(18.0),
    // Эффект — наведение, а не дальность (bigplan 52): платформа — core/systems/platformDefense.ts,
    // база — правило соседства turret_mk1 в proximityRules.ts.
    count: 0
  },
  {
    id: 'shield_generator_mk1',
    name: 'Щитовой Генератор v1',
    description: 'Создаёт энергетический щит для платформы. Блокирует энергетический урон и регенерирует.',
    // Сплав той же цены вместо обогащённого урана: уран открывает следующая технология, и щит
    // платформы нельзя было построить до неё (аудит 12.2026, п. 51).
    baseCost: { steel: D(700), battery: D(100), integrated_circuit: D(80), titanium_alloy: D(60) },
    creditCost: D(15000),
    costFactor: 1.28,
    production: { },
    consumption: { },
    energyConsumption: D(25.0),
    defense: { shieldMaxHp: D(500), shieldRegenPerSecond: D(10.0), energyPerSecond: D(20.0) },
    count: 0
  },
  {
    id: 'shield_generator_mk2',
    name: 'Щитовой Генератор v2',
    description: 'Продвинутый щитовой генератор с большей мощностью и скоростью регенерации.',
    baseCost: { steel: D(1500), battery: D(250), computer: D(150), titanium_alloy: D(100) },
    creditCost: D(35000),
    costFactor: 1.32,
    production: { },
    consumption: { },
    energyConsumption: D(50.0),
    defense: { shieldMaxHp: D(1500), shieldRegenPerSecond: D(30.0), energyPerSecond: D(40.0) },
    count: 0
  },
  {
    id: 'armor_plating_mk1',
    name: 'Бронепластины v1',
    description: 'Бронирование орбитальной платформы: гасит 30% урона врагов, каждая следующая пластина — ещё 30% от оставшегося.',
    baseCost: { steel: D(900), chrome_alloy: D(150), titanium_alloy: D(120) },
    creditCost: D(20000),
    costFactor: 1.30,
    production: { },
    consumption: { },
    energyConsumption: D(5.0),
    // Эффект — core/systems/platformDefense.ts (damageTakenMultiplier), bigplan 52.
    count: 0
  },
  // ============================================
  // ФАЗА 3: РАЗВЛЕЧЕНИЯ (Entertainment) - T6
  // ============================================
  {
    id: 'recording_studio_mk1',
    name: 'Студия Звукозаписи v1',
    description: 'Создаёт музыкальные альбомы для развлечения космических колонистов.',
    baseCost: { steel: D(400), computer: D(80), display: D(60) },
    creditCost: D(8000),
    costFactor: 1.22,
    production: { music_album: D(0.05) },
    consumption: { computer: D(0.05), display: D(0.03) },
    energyConsumption: D(12.0),
    count: 0
  },
  {
    id: 'film_studio_mk1',
    name: 'Киностудия v1',
    description: 'Производит кинофильмы — главное развлечение в далёких колониях.',
    baseCost: { steel: D(600), computer: D(120), display: D(100), fiber: D(50) },
    creditCost: D(15000),
    costFactor: 1.25,
    production: { movie: D(0.045) },
    consumption: { computer: D(0.08), display: D(0.06), fiber: D(0.04) },
    energyConsumption: D(25.0),
    count: 0
  },
  {
    id: 'game_studio_mk1',
    name: 'Игровая Студия v1',
    description: 'Разрабатывает видеоигры для виртуального досуга колонистов.',
    baseCost: { steel: D(500), computer: D(150), integrated_circuit: D(80), display: D(60) },
    creditCost: D(12000),
    costFactor: 1.24,
    production: { video_game: D(0.06) },
    consumption: { computer: D(0.09), integrated_circuit: D(0.04), display: D(0.03) },
    energyConsumption: D(20.0),
    count: 0
  },
  {
    id: 'streaming_center_mk1',
    name: 'Стриминговый Центр v1',
    description: 'Транслирует контент на все колонии галактики через спутниковую сеть.',
    baseCost: { steel: D(700), computer: D(200), satellite: D(30), fiber: D(80) },
    creditCost: D(25000),
    costFactor: 1.28,
    production: { streaming_service: D(0.01) },
    consumption: { computer: D(0.2), satellite: D(0.05), fiber: D(0.1) },
    energyConsumption: D(40.0),
    count: 0
  },
  {
    id: 'vr_factory_mk1',
    name: 'Завод VR-Гарнитур v1',
    description: 'Производит устройства виртуальной реальности для полного погружения.',
    baseCost: { steel: D(450), display: D(80), integrated_circuit: D(60), battery: D(40) },
    creditCost: D(10000),
    costFactor: 1.23,
    production: { vr_headset: D(0.04) },
    consumption: { display: D(0.06), integrated_circuit: D(0.04), battery: D(0.03) },
    energyConsumption: D(15.0),
    count: 0
  },
  {
    id: 'ar_factory_mk1',
    name: 'Завод AR-Очков v1',
    description: 'Производит очки дополненной реальности для работы и развлечений.',
    baseCost: { steel: D(400), display: D(60), integrated_circuit: D(50), glass: D(40) },
    creditCost: D(9000),
    costFactor: 1.22,
    production: { ar_glasses: D(0.05) },
    consumption: { display: D(0.04), integrated_circuit: D(0.03), glass: D(0.02) },
    energyConsumption: D(12.0),
    count: 0
  },
  {
    id: 'console_factory_mk2',
    name: 'Завод Игровых Консолей v1',
    description: 'Производит игровые консоли для домашнего развлечения.',
    baseCost: { steel: D(350), computer: D(80), display: D(40), plastic: D(60) },
    creditCost: D(7500),
    costFactor: 1.20,
    production: { gaming_console: D(0.06) },
    consumption: { computer: D(0.06), display: D(0.03), plastic: D(0.04) },
    energyConsumption: D(10.0),
    count: 0
  },
  {
    id: 'tv_factory_mk1',
    name: 'Завод Умных Телевизоров v1',
    description: 'Производит умные телевизоры со встроенным интерактивным интерфейсом.',
    baseCost: { steel: D(380), display: D(70), computer: D(50), plastic: D(50), glass: D(40) },
    creditCost: D(8500),
    costFactor: 1.21,
    production: { smart_tv: D(0.05) },
    consumption: { display: D(0.05), computer: D(0.03), plastic: D(0.03), glass: D(0.02) },
    energyConsumption: D(11.0),
    count: 0
  },
  // ============================================
  // ФАЗА 3: КУЛЬТУРА (Culture) - T6
  // ============================================
  {
    id: 'art_gallery_mk1',
    name: 'Художественная Галерея v1',
    description: 'Создаёт произведения искусства из пластика и стекла — товар на продажу.',
    baseCost: { steel: D(300), plastic: D(100), glass: D(80) },
    creditCost: D(6000),
    costFactor: 1.20,
    production: { artwork: D(0.03) },
    consumption: { plastic: D(0.02), glass: D(0.015) },
    energyConsumption: D(8.0),
    count: 0
  },
  {
    id: 'sculptor_workshop_mk1',
    name: 'Мастерская Скульптора v1',
    description: 'Создаёт скульптуры из стали и хромового сплава — товар на продажу.',
    baseCost: { steel: D(400), chrome_alloy: D(80) },
    creditCost: D(7500),
    costFactor: 1.22,
    production: { sculpture: D(0.02) },
    consumption: { steel: D(0.1), chrome_alloy: D(0.04) },
    energyConsumption: D(10.0),
    count: 0
  },
  {
    id: 'publishing_house_mk1',
    name: 'Издательство v1',
    description: 'Печатает литературу из волокна и пластика — товар на продажу.',
    baseCost: { steel: D(250), fiber: D(60), plastic: D(50) },
    creditCost: D(5000),
    costFactor: 1.18,
    production: { literature: D(0.04) },
    consumption: { fiber: D(0.03), plastic: D(0.02) },
    energyConsumption: D(6.0),
    count: 0
  },
  {
    id: 'architecture_bureau_mk1',
    name: 'Архитектурное Бюро v1',
    description: 'Проектирует здания будущего: расходует компьютеры, сталь и стекло, выпускает архитектурные проекты.',
    baseCost: { steel: D(350), computer: D(100), glass: D(60) },
    creditCost: D(8000),
    costFactor: 1.23,
    production: { architecture: D(0.02) },
    consumption: { computer: D(0.05), steel: D(0.02), glass: D(0.02) },
    energyConsumption: D(9.0),
    count: 0
  },
  {
    id: 'fashion_house_mk1',
    name: 'Дом Моды v1',
    description: 'Шьёт галактическую моду из волокна, пластика и химикатов — товар на продажу.',
    baseCost: { steel: D(280), fiber: D(80), plastic: D(50), chemicals: D(40) },
    creditCost: D(6500),
    costFactor: 1.20,
    production: { fashion: D(0.03) },
    consumption: { fiber: D(0.04), plastic: D(0.02), chemicals: D(0.015) },
    energyConsumption: D(7.0),
    count: 0
  },
  {
    id: 'jewelry_workshop_mk1',
    name: 'Ювелирная Мастерская v1',
    description: 'Создаёт украшения из хрома, титана и стекла — товар на продажу.',
    baseCost: { steel: D(320), chrome: D(60), titanium: D(50), glass: D(40) },
    creditCost: D(7000),
    costFactor: 1.21,
    production: { jewelry: D(0.025) },
    consumption: { chrome: D(0.02), titanium: D(0.015), glass: D(0.01) },
    energyConsumption: D(8.0),
    count: 0
  },
  // ============================================
  // ФАЗА 3: СОЦИАЛЬНЫЕ СЕТИ (Social Networks) - T7
  // ============================================
  {
    id: 'data_center_mk1',
    name: 'Дата-Центр v1',
    description: 'Управляет глобальными социальными сетями для всех колоний.',
    baseCost: { steel: D(800), computer: D(300), satellite: D(50), fiber: D(100) },
    creditCost: D(30000),
    costFactor: 1.30,
    production: { social_network: D(0.008) },
    consumption: { computer: D(0.3), satellite: D(0.06), fiber: D(0.1) },
    energyConsumption: D(60.0),
    count: 0
  },
  {
    id: 'comm_hub_mk1',
    name: 'Коммуникационный Хаб v1',
    description: 'Обеспечивает мгновенную связь между колониями через мессенджеры.',
    baseCost: { steel: D(600), computer: D(180), satellite: D(35), fiber: D(70) },
    creditCost: D(22000),
    costFactor: 1.27,
    production: { messaging_app: D(0.015) },
    consumption: { computer: D(0.15), satellite: D(0.04), fiber: D(0.08) },
    energyConsumption: D(40.0),
    count: 0
  },
  {
    id: 'search_cluster_mk1',
    name: 'Поисковый Кластер v1',
    description: 'Индексирует знания всей галактики для мгновенного поиска.',
    baseCost: { steel: D(1200), computer: D(500), satellite: D(80), fiber: D(150) },
    creditCost: D(50000),
    costFactor: 1.35,
    production: { search_engine: D(0.005) },
    consumption: { computer: D(0.5), satellite: D(0.1), fiber: D(0.15) },
    energyConsumption: D(100.0),
    count: 0
  },
  {
    id: 'cloud_farm_mk1',
    name: 'Облачная Ферма v1',
    description: 'Предоставляет облачные вычисления для всех колоний.',
    baseCost: { steel: D(900), computer: D(350), satellite: D(60), fiber: D(100) },
    creditCost: D(35000),
    costFactor: 1.30,
    production: { cloud_service: D(0.01) },
    consumption: { computer: D(0.35), satellite: D(0.07), fiber: D(0.1) },
    energyConsumption: D(70.0),
    count: 0
  },
  {
    id: 'ai_lab_mk1',
    name: 'Лаборатория ИИ v1',
    description: 'Разрабатывает ИИ-ассистентов для помощи колонистам.',
    baseCost: { steel: D(700), computer: D(250), robot: D(40), integrated_circuit: D(100) },
    creditCost: D(28000),
    costFactor: 1.28,
    production: { ai_assistant: D(0.012) },
    consumption: { computer: D(0.25), robot: D(0.05), integrated_circuit: D(0.08) },
    energyConsumption: D(55.0),
    count: 0
  },
  {
    id: 'mining_rig_mk1',
    name: 'Майнинг-Ферма v1',
    description: 'Добывает криптовалюту для межгалактических расчётов.',
    baseCost: { steel: D(800), computer: D(300), integrated_circuit: D(120) },
    creditCost: D(25000),
    costFactor: 1.32,
    production: { cryptocurrency: D(0.05) },
    consumption: { computer: D(0.07), integrated_circuit: D(0.03) },
    energyConsumption: D(120.0),
    count: 0
  },
  // ============================================
  // ФАЗА 3: МЕДИЦИНА И БИОТЕХ (Medicine & Biotech) - T7
  // ============================================
  {
    id: 'pharma_factory_mk1',
    name: 'Фармацевтический Завод v1',
    description: 'Производит медикаменты для лечения колонистов.',
    baseCost: { steel: D(500), chemicals: D(150), plastic: D(80), fiber: D(60) },
    creditCost: D(18000),
    costFactor: 1.25,
    production: { medicine: D(0.04) },
    consumption: { chemicals: D(0.08), plastic: D(0.03), fiber: D(0.02) },
    energyConsumption: D(25.0),
    count: 0
  },
  {
    id: 'biolab_mk1',
    name: 'Биолаборатория v1',
    description: 'Разрабатывает вакцины против космических вирусов.',
    baseCost: { steel: D(650), chemicals: D(200), medicine: D(50), robot: D(25) },
    creditCost: D(25000),
    costFactor: 1.28,
    production: { vaccine: D(0.06) },
    consumption: { chemicals: D(0.1), medicine: D(0.04), robot: D(0.01) },
    energyConsumption: D(35.0),
    count: 0
  },
  {
    id: 'implant_factory_mk1',
    name: 'Завод Имплантов v1',
    description: 'Создаёт биомеханические импланты для усиления колонистов.',
    baseCost: { steel: D(600), titanium_alloy: D(120), integrated_circuit: D(80), medicine: D(60) },
    creditCost: D(28000),
    costFactor: 1.30,
    production: { bioimplant: D(0.015) },
    consumption: { titanium_alloy: D(0.05), integrated_circuit: D(0.04), medicine: D(0.03) },
    energyConsumption: D(40.0),
    count: 0
  },
  {
    id: 'gene_lab_mk1',
    name: 'Генетическая Лаборатория v1',
    description: 'Разрабатывает генную терапию для лечения наследственных заболеваний.',
    baseCost: { steel: D(800), medicine: D(150), computer: D(200), robot: D(50) },
    creditCost: D(40000),
    costFactor: 1.33,
    production: { gene_therapy: D(0.008) },
    consumption: { medicine: D(0.08), computer: D(0.1), robot: D(0.03) },
    energyConsumption: D(50.0),
    count: 0
  },
  {
    id: 'cryo_facility_mk1',
    name: 'Криогенный Комплекс v1',
    description: 'Технология криоконсервации для длительных космических путешествий.',
    baseCost: { steel: D(700), medicine: D(100), chemicals: D(150), ice: D(200) },
    creditCost: D(35000),
    costFactor: 1.30,
    production: { cryonics: D(0.01) },
    consumption: { medicine: D(0.05), chemicals: D(0.08), ice: D(0.15) },
    energyConsumption: D(45.0),
    count: 0
  },
  // ============================================
  // ФАЗА 3: МЕГАСТРУКТУРЫ (Megastructures) - T8
  // ============================================
  {
    id: 'habitat_constructor_mk1',
    name: 'Конструктор Хабитатов v1',
    description: 'Строит гигантские орбитальные хабитаты для миллионов колонистов.',
    baseCost: { steel: D(2000), space_station: D(20), titanium_alloy: D(300), glass: D(200) },
    creditCost: D(100000),
    costFactor: 1.40,
    production: { orbital_habitat: D(0.003) },
    consumption: { space_station: D(0.02), titanium_alloy: D(0.15), glass: D(0.1) },
    energyConsumption: D(150.0),
    count: 0
  },
  {
    id: 'dyson_forge_mk1',
    name: 'Кузница Дайсона v1',
    description: 'Производит компоненты для Сферы Дайсона — величайшей мегаструктуры.',
    baseCost: { steel: D(3000), satellite: D(100), titanium_alloy: D(500) },
    creditCost: D(200000),
    costFactor: 1.45,
    production: { dyson_component: D(0.002) },
    consumption: { satellite: D(0.1), titanium_alloy: D(0.2) },
    energyConsumption: D(200.0),
    count: 0
  },
  {
    id: 'warp_assembly_mk1',
    name: 'Сборка Варп-Ядер v1',
    description: 'Создаёт варп-ядра для сверхсветовых перемещений.',
    baseCost: { steel: D(2500), enriched_uranium: D(100), dark_matter: D(50), computer: D(300) },
    creditCost: D(180000),
    costFactor: 1.42,
    production: { warp_core: D(0.002) },
    consumption: { enriched_uranium: D(0.05), dark_matter: D(0.02), computer: D(0.15) },
    energyConsumption: D(180.0),
    count: 0
  },
  {
    id: 'quantum_lab_mk2',
    name: 'Квантовая Лаборатория v2',
    description: 'Создаёт квантовые компьютеры — вершину вычислительных технологий.',
    baseCost: { steel: D(1800), computer: D(400), dark_matter: D(80), integrated_circuit: D(200) },
    creditCost: D(150000),
    costFactor: 1.38,
    production: { quantum_computer: D(0.003) },
    consumption: { computer: D(0.25), dark_matter: D(0.03), integrated_circuit: D(0.1) },
    energyConsumption: D(160.0),
    count: 0
  },
  {
    id: 'antimatter_reactor_mk1',
    name: 'Реактор Антиматерии v1',
    description: 'Синтезирует антиматерию — самый мощный источник энергии во вселенной.',
    baseCost: { steel: D(4000), enriched_uranium: D(200), dark_matter: D(100) },
    creditCost: D(300000),
    costFactor: 1.50,
    production: { antimatter: D(0.001) },
    consumption: { enriched_uranium: D(0.1), dark_matter: D(0.05) },
    energyConsumption: D(500.0),
    count: 0
  },
  // ============================================
  // ФАЗА 3: ТРАНСЦЕНДЕНТНОСТЬ (Transcendence) - T9
  // ============================================
  {
    id: 'singularity_chamber_mk1',
    name: 'Камера Сингулярности v1',
    description: 'Создаёт микроскопические чёрные дыры для генерации ядер сингулярности.',
    baseCost: { steel: D(6000), antimatter: D(30), dark_matter: D(200), quantum_computer: D(20) },
    creditCost: D(500000),
    costFactor: 1.55,
    production: { singularity_core: D(0.0005) },
    consumption: { antimatter: D(0.01), dark_matter: D(0.05), quantum_computer: D(0.005) },
    energyConsumption: D(800.0),
    count: 0
  },
  {
    id: 'temporal_forge_mk1',
    name: 'Темпоральная Кузница v1',
    description: 'Кристаллизует время в твёрдую форму. Позволяет манипулировать временем.',
    baseCost: { steel: D(5000), antimatter: D(25), quantum_computer: D(30) },
    creditCost: D(450000),
    costFactor: 1.52,
    production: { time_crystal: D(0.0003) },
    consumption: { antimatter: D(0.008), quantum_computer: D(0.008) },
    energyConsumption: D(700.0),
    count: 0
  },
  {
    id: 'rift_generator_mk1',
    name: 'Генератор Разрывов v1',
    description: 'Создаёт разрывы в пространстве-времени для путешествий между измерениями.',
    baseCost: { steel: D(8000), singularity_core: D(20), warp_core: D(15), time_crystal: D(10) },
    creditCost: D(800000),
    costFactor: 1.60,
    production: { dimensional_rift: D(0.0002) },
    consumption: { singularity_core: D(0.003), warp_core: D(0.002), time_crystal: D(0.001) },
    energyConsumption: D(1200.0),
    count: 0
  },
  {
    id: 'omega_synthesizer_mk1',
    name: 'Синтезатор Омеги v1',
    description: 'Синтезирует омега-материю — субстанцию за пределами обычной физики.',
    baseCost: { steel: D(10000), dimensional_rift: D(10), antimatter: D(50), dark_matter: D(300) },
    creditCost: D(1000000),
    costFactor: 1.65,
    production: { omega_matter: D(0.0001) },
    consumption: { dimensional_rift: D(0.001), antimatter: D(0.02), dark_matter: D(0.08) },
    energyConsumption: D(1500.0),
    count: 0
  },
  {
    id: 'ascension_altar_mk1',
    name: 'Алтарь Вознесения v1',
    // Не «последний шаг к вознесению»: вознесению эссенция не нужна (ascension.ts), обещание было ложным.
    description: 'Вершина девятой эры: производит эссенцию вознесения — самый редкий ресурс игры. Само вознесение её не требует.',
    baseCost: { steel: D(15000), omega_matter: D(5), time_crystal: D(20), dark_matter: D(500) },
    creditCost: D(2000000),
    costFactor: 1.70,
    production: { ascension_essence: D(0.00005) },
    consumption: { omega_matter: D(0.0005), time_crystal: D(0.002), dark_matter: D(0.1) },
    energyConsumption: D(2000.0),
    count: 0
  },
  /*
   * Культурные здания — в общем каталоге сетки (Scens/17, §3.9): ставятся тем же путём, что и
   * все остальные. До этого их нельзя было поставить ниоткуда — см. cultureGridBuildings.
   */
  ...cultureGridBuildings(),
];

// Инициализация правил близости для зданий
const initializeBuildingProximityRules = (buildings: Building[]): Building[] => {
  return buildings.map(building => {
    // По паспорту здания (id и данные), а не по имени: имена локализованы — см. proximityRules.ts.
    const rules = getProximityRulesForBuilding(building);
    if (rules) {
      return { ...building, proximityRules: rules };
    }
    return building;
  });
};

// Применяем правила близости к зданиям
export const BUILDINGS_WITH_PROXIMITY = initializeBuildingProximityRules(INITIAL_BUILDINGS);

/*
 * КАТАЛОГ ЗДАНИЙ С ПРАВКАМИ АДМИНИСТРАТОРА (core/tuning/buildingTuning.ts).
 *
 * BUILDINGS_WITH_PROXIMITY — каталог «как в коде»: из него редактор берёт значения по
 * умолчанию, и на него же накладываются правки. Всё, что строит состояние из каталога (новая
 * игра, престиж, вознесение, разбор сейва), берёт getTunedBuildingCatalog(): иначе новая партия
 * начиналась бы по коду, а следующая же правка по SSE — пересобирала бы здания по-другому.
 *
 * Мемоизация по версии таблицы правок: без неё каждый вызов создавал бы новый массив, а по
 * ссылке на каталог сверяются кэши (ставки жил ниже).
 */
setBaseBuildingCatalog(BUILDINGS_WITH_PROXIMITY);

let tunedCatalogCache: { version: number; catalog: Building[] } | null = null;

/** Каталог зданий с действующими правками. Здания без правок — те же объекты, что в коде. */
export function getTunedBuildingCatalog(): Building[] {
  const version = getTuningVersion();
  if (!tunedCatalogCache || tunedCatalogCache.version !== version) {
    tunedCatalogCache = { version, catalog: applyBuildingTuning(BUILDINGS_WITH_PROXIMITY, getTuningOverrides()) };
  }
  return tunedCatalogCache.catalog;
}

/*
 * Поля здания, которые принадлежат СОСТОЯНИЮ, а не каталогу: при пересборке по правкам они
 * переносятся из текущего здания как есть. Остальное (цены, выработка, радиусы, правила
 * близости) — определение, и берётся из каталога с правками.
 */
const BUILDING_STATE_FIELDS = ['count', 'level', 'evolutionLevel', 'coord', 'proximityMultiplier'] as const;

/**
 * Пересобрать здания состояния по каталогу с правками, сохранив счётчики и прочие поля
 * состояния. Здание, чьё определение не менялось, возвращается ТЕМ ЖЕ объектом; если не
 * менялось ни одно — возвращается исходный массив (подписчики не будятся впустую).
 *
 * Определение сравнивается поле за полем по ссылке: здания состояния — это `{...каталог,
 * count}`, поэтому их поля — те же объекты, что в каталоге, пока правка их не заменила. Так
 * сравнение работает без памяти «что применяли в прошлый раз» — и после загрузки сейва тоже.
 */
export function retuneBuildings(current: Building[], catalog: readonly Building[]): Building[] {
  const byId = new Map(catalog.map((b) => [b.id, b]));
  const stateFields = new Set<string>(BUILDING_STATE_FIELDS);
  let changed = false;
  const next = current.map((b) => {
    const def = byId.get(b.id);
    if (!def) return b;
    const cur = b as unknown as Record<string, unknown>;
    const fresh = def as unknown as Record<string, unknown>;
    let same = true;
    for (const key of new Set([...Object.keys(cur), ...Object.keys(fresh)])) {
      if (stateFields.has(key)) continue;
      if (cur[key] !== fresh[key]) {
        same = false;
        break;
      }
    }
    if (same) return b;
    changed = true;
    const rebuilt: Record<string, unknown> = { ...fresh };
    for (const field of BUILDING_STATE_FIELDS) {
      if (field in cur) rebuilt[field] = cur[field];
    }
    return rebuilt as unknown as Building;
  });
  return changed ? next : current;
}
