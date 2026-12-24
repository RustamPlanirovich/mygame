/**
 * ВМЕСТИМОСТЬ СКЛАДОВ: базовая по ресурсам, множитель батарей, пересчёт лимитов.
 *
 * Вынесено из `gameStore.ts` (аудит 12.2026, п. 112). Кэш лимитов — `storageCaps.ts`, правило
 * «лишнее не отбираем» — `stockCeiling.ts`.
 */

import type Decimal from 'break_eternity.js';
import type { Building, GameState, GridState, ResourceState, ResourceType } from '../gameTypes';
import { aggregatePolicyEffects } from '../production/policyEffects';
import { calculateArtifactBonuses } from '../../utils/artifactHelpers';
import { INITIAL_RESOURCES } from '../constants/initialState';
import { balanceNumber, resourceName, tuneRecord } from '../tuning/balance';
import { D } from '../math/format';
import { galaxyEffectsOf } from './galaxyBonuses';
import { createStorageCaps } from './storageCaps';
import { computeCapsMultiplier } from '../constants/progression';

/*
 * Множитель ёмкости энергохранилищ — политики (specials.energyStorage) и артефакты
 * («Максимум энергии»). Только на энергию: раньше артефакт умножал ВСЕ склады, хотя в игре
 * подписан «Максимум энергии» (аудит 12.2026, п. 166).
 *
 * Живёт модульной переменной, а не параметром recomputeCaps, потому что вызовов у неё 19
 * (постройка, продажа, апгрейд, загрузка сейва, тик...), и любой пропущенный вызов молча
 * потерял бы бонус: лимит энергии прыгал бы вниз и обратно. Единое значение исключает такое
 * расхождение между вызовами.
 */
let energyStorageMult = 1;

/** Обновляется из тика и из активации/деактивации политик, чтобы caps не отставали на тик. */
export const setEnergyStorageMult = (mult: number) => {
  energyStorageMult = Number.isFinite(mult) && mult > 0 ? mult : 1;
};

/** Ёмкость энергии от политик и надетых артефактов — одна формула для тика, действий и загрузки. */
export const energyStorageFrom = (
  activePolicies: GameState['politics']['activePolicies'],
  artifacts: GameState['artifacts'],
): number =>
  aggregatePolicyEffects(activePolicies).specials.energyStorage *
  calculateArtifactBonuses(artifacts.discovered, artifacts.equipped).energyCapacity;

export const BASE_RESOURCE_MAX: Record<ResourceType, Decimal> = {
  energy: INITIAL_RESOURCES.energy.max,
  ore: INITIAL_RESOURCES.ore.max,
  ice: INITIAL_RESOURCES.ice.max,
  carbon: INITIAL_RESOURCES.carbon.max,
  steel: INITIAL_RESOURCES.steel.max,
  dark_matter: INITIAL_RESOURCES.dark_matter.max,
  // Фаза 2: Базовые новые ресурсы
  natural_gas: INITIAL_RESOURCES.natural_gas.max,
  oil: INITIAL_RESOURCES.oil.max,
  gasoline: INITIAL_RESOURCES.gasoline.max,
  plastic: INITIAL_RESOURCES.plastic.max,
  glass: INITIAL_RESOURCES.glass.max,
  chemicals: INITIAL_RESOURCES.chemicals.max,
  sand: INITIAL_RESOURCES.sand.max,
  // Фаза 2.3: Металлические ресурсы
  uranium: INITIAL_RESOURCES.uranium.max,
  chrome: INITIAL_RESOURCES.chrome.max,
  titanium: INITIAL_RESOURCES.titanium.max,
  // Фаза 2.4-2.5: Продвинутые ресурсы
  copper: INITIAL_RESOURCES.copper.max,
  semiconductors: INITIAL_RESOURCES.semiconductors.max,
  dynamite: INITIAL_RESOURCES.dynamite.max,
  fiber: INITIAL_RESOURCES.fiber.max,
  // Фаза 2.6: Сложные производственные ресурсы
  integrated_circuit: INITIAL_RESOURCES.integrated_circuit.max,
  battery: INITIAL_RESOURCES.battery.max,
  engine: INITIAL_RESOURCES.engine.max,
  display: INITIAL_RESOURCES.display.max,
  computer: INITIAL_RESOURCES.computer.max,
  liquid_fuel: INITIAL_RESOURCES.liquid_fuel.max,
  chrome_alloy: INITIAL_RESOURCES.chrome_alloy.max,
  titanium_alloy: INITIAL_RESOURCES.titanium_alloy.max,
  enriched_uranium: INITIAL_RESOURCES.enriched_uranium.max,
  // Фаза 2.7: Военные ресурсы
  weapon: INITIAL_RESOURCES.weapon.max,
  artillery: INITIAL_RESOURCES.artillery.max,
  radar: INITIAL_RESOURCES.radar.max,
  nuclear_bomb: INITIAL_RESOURCES.nuclear_bomb.max,
  // Фаза 2.8: Космические ресурсы
  jet_engine: INITIAL_RESOURCES.jet_engine.max,
  satellite: INITIAL_RESOURCES.satellite.max,
  rocket: INITIAL_RESOURCES.rocket.max,
  spaceship: INITIAL_RESOURCES.spaceship.max,
  console: INITIAL_RESOURCES.console.max,
  space_station: INITIAL_RESOURCES.space_station.max,
  // Фаза 2.9: Специальные ресурсы
  robot: INITIAL_RESOURCES.robot.max,
  // Фаза 8.1: Экология
  waste: INITIAL_RESOURCES.waste.max,
  radioactive_waste: INITIAL_RESOURCES.radioactive_waste.max,
  // Фаза 3: T6 - Развлечения (Entertainment)
  music_album: INITIAL_RESOURCES.music_album.max,
  movie: INITIAL_RESOURCES.movie.max,
  video_game: INITIAL_RESOURCES.video_game.max,
  streaming_service: INITIAL_RESOURCES.streaming_service.max,
  vr_headset: INITIAL_RESOURCES.vr_headset.max,
  ar_glasses: INITIAL_RESOURCES.ar_glasses.max,
  gaming_console: INITIAL_RESOURCES.gaming_console.max,
  smart_tv: INITIAL_RESOURCES.smart_tv.max,
  // Фаза 3: T6 - Культура (Culture)
  artwork: INITIAL_RESOURCES.artwork.max,
  sculpture: INITIAL_RESOURCES.sculpture.max,
  literature: INITIAL_RESOURCES.literature.max,
  architecture: INITIAL_RESOURCES.architecture.max,
  fashion: INITIAL_RESOURCES.fashion.max,
  jewelry: INITIAL_RESOURCES.jewelry.max,
  // Фаза 3: T7 - Социальные сети и коммуникации
  social_network: INITIAL_RESOURCES.social_network.max,
  messaging_app: INITIAL_RESOURCES.messaging_app.max,
  search_engine: INITIAL_RESOURCES.search_engine.max,
  cloud_service: INITIAL_RESOURCES.cloud_service.max,
  ai_assistant: INITIAL_RESOURCES.ai_assistant.max,
  cryptocurrency: INITIAL_RESOURCES.cryptocurrency.max,
  // Фаза 3: T7 - Медицина и биотех
  medicine: INITIAL_RESOURCES.medicine.max,
  vaccine: INITIAL_RESOURCES.vaccine.max,
  bioimplant: INITIAL_RESOURCES.bioimplant.max,
  gene_therapy: INITIAL_RESOURCES.gene_therapy.max,
  cryonics: INITIAL_RESOURCES.cryonics.max,
  // Фаза 3: T8 - Мегаструктуры и инфраструктура
  orbital_habitat: INITIAL_RESOURCES.orbital_habitat.max,
  dyson_component: INITIAL_RESOURCES.dyson_component.max,
  warp_core: INITIAL_RESOURCES.warp_core.max,
  quantum_computer: INITIAL_RESOURCES.quantum_computer.max,
  antimatter: INITIAL_RESOURCES.antimatter.max,
  // Фаза 3: T9 - Трансцендентные ресурсы
  singularity_core: INITIAL_RESOURCES.singularity_core.max,
  time_crystal: INITIAL_RESOURCES.time_crystal.max,
  dimensional_rift: INITIAL_RESOURCES.dimensional_rift.max,
  omega_matter: INITIAL_RESOURCES.omega_matter.max,
  ascension_essence: INITIAL_RESOURCES.ascension_essence.max,
};

/*
 * Базовая вместимость склада по каждому ресурсу — параметры (группа «Склады»). Поля таблицы
 * становятся геттерами: recomputeCaps, склады-модули и справочники читают BASE_RESOURCE_MAX как
 * раньше, а правка видна со следующего тика — лимиты пересчитываются каждым шагом.
 * INITIAL_RESOURCES.*.max остаётся шаблоном из кода: из него лимит не читается, его всегда
 * перезаписывает recomputeCaps.
 */
tuneRecord(BASE_RESOURCE_MAX, {
  prefix: 'storage.base_max',
  group: 'Склады',
  section: 'Базовая вместимость',
  label: (res) => resourceName(res),
  // Ноль — склад, в который нельзя положить ни единицы: цепочка встала бы молча.
  min: 1,
  max: 1e15,
  step: 10,
});

const PLATFORM_STORAGE_PER_LEVEL = balanceNumber({
  key: 'platform.storage_per_level',
  group: 'Платформы',
  section: 'Склад',
  label: 'Прибавка склада платформы за уровень «Хранилища»',
  hint: 'Доля базовой вместимости: 0.5 — +50% за уровень',
  default: 0.5,
  min: 0,
  max: 100,
  step: 0.1,
});

/**
 * Лимиты склада платформы при заданном уровне апгрейда «Хранилище» (bigplan.md, пункт 45).
 *
 * База отсчёта — паспортный лимит ресурса на главной базе; апгрейд даёт обещанные панелью
 * +50% за уровень. Отдельная функция, потому что мест, где лимиты нужно проставить, три:
 * создание платформы, апгрейд и починка старых сейвов в тике.
 */
export const platformStorageCaps = (
  resources: Record<ResourceType, ResourceState>,
  storageLevel: number,
): Record<ResourceType, ResourceState> => {
  const mult = 1 + Math.max(0, storageLevel) * PLATFORM_STORAGE_PER_LEVEL.get();
  const out = { ...resources };
  for (const key of Object.keys(INITIAL_RESOURCES) as ResourceType[]) {
    // Та же базовая вместимость, что у главной базы, — с правкой администратора.
    const cap = BASE_RESOURCE_MAX[key].mul(mult);
    const cur = out[key];
    out[key] = cur
      // Излишек остаётся: опустить лимит — не значит отобрать лежащее (аудит 12.2026, п. 122).
      ? { ...cur, max: cap }
      : { amount: D(0), max: cap, production: D(0) };
  }
  return out;
};

/** Лимиты складов пересчитываются, только когда изменилось то, из чего они считаются (storageCaps.ts). */
const storageCaps = createStorageCaps(BASE_RESOURCE_MAX);
/** Одна на все вызовы: новый `{}` на каждом шаге промахивался бы мимо кэша лимитов. */
const NO_TILE_LEVELS: Record<string, number> = {};

export const recomputeCaps = (
  resources: typeof INITIAL_RESOURCES, 
  buildings: Building[], 
  capsMultiplier: Decimal,
  /** Клетки, уровни и работы базы: строящийся склад ещё ничего не вмещает. */
  grid: Pick<GridState, 'tiles' | 'tileLevels' | 'tileJobs'>,
) => {
  const next = { ...resources };
  const caps = storageCaps({
    buildings,
    tiles: grid.tiles,
    tileLevels: grid.tileLevels ?? NO_TILE_LEVELS,
    tileJobs: grid.tileJobs,
    capsMultiplier,
    // «Удвоенные аккумуляторы» и артефакты на энергию — остальные склады не их дело.
    energyMultiplier: energyStorageMult,
  });

  for (const rType of Object.keys(next) as ResourceType[]) {
    const cur = next[rType];
    if (cur.reserve) {
      next[rType] = capWithReserve(cur, caps[rType]);
      continue;
    }
    next[rType] = {
      ...cur,
      max: caps[rType],
      /*
       * Запас по новому лимиту НЕ срезаем (аудит 12.2026, п. 122): администратор, набиравший
       * «5000» поверх «50000», на первой же цифре сжигал склады всем, кто в игре. Расти сверх
       * лимита излишку не даёт stockCeiling, а потратить или продать его можно.
       */
      amount: cur.amount.max(D(0)),
    };
  }

  return next;
};

/**
 * Лимит склада для ресурса с запасом сверх него (`ResourceState.reserve`).
 *
 * Стартовые ресурсы планеты и остаток от «Квантовой Памяти» выдаются, когда складов ещё нет:
 * у вулканического мира тысяча энергии при аккумуляторе на пятьсот, у творческой карты —
 * миллион. Обычный лимит срезал их на первом же шаге, и обещанное сгорало (аудит 12.2026,
 * п. 60 и 63).
 *
 * Поэтому лимит на время равен самому остатку и опускается вместе с ним: потраченное сверх
 * склада обратно не накопить. Просто поднять лимит до стартовой суммы было бы подарком —
 * склад на миллион без единого склада до конца забега.
 */
function capWithReserve(cur: ResourceState, cap: Decimal): ResourceState {
  const { reserve, ...rest } = cur;
  const amount = cur.amount.max(D(0));
  const held = reserve ? reserve.min(amount) : D(0);
  // Лежащее сверх лимита не срезаем и здесь — правило одно для всех складов (stockCeiling).
  if (held.lte(cap)) return { ...rest, max: cap, amount };
  return { ...rest, max: held, amount: held, reserve: held };
}

/** Положить на пустой склад стартовую сумму: что не помещается, остаётся запасом сверх него. */
export function stockWithReserve(cur: ResourceState, amount: Decimal, cap: Decimal): ResourceState {
  const { reserve: _old, ...rest } = cur;
  return amount.gt(cap)
    ? { ...rest, amount, max: amount, reserve: amount }
    : { ...rest, amount, max: cap };
}

/**
 * Множитель складов базы — тот же, что применяет тик. Одно место на все покупки: своя формула
 * в каждой из них уже срезала запас по чужому лимиту (аудит 12.2026, п. 62). Ёмкость энергии
 * от политик и артефактов сюда не входит — она в energyStorageMult. Процедурные галактики входят (bigplan 73).
 */
export const baseCapsMultiplier = (
  state: Pick<GameState, 'research' | 'proceduralGalaxies'>,
  levels = state.research.levels,
): Decimal => {
  const { storage } = galaxyEffectsOf(state.proceduralGalaxies.galaxies);
  const research = computeCapsMultiplier(levels);
  return storage === 1 ? research : research.mul(storage);
};
