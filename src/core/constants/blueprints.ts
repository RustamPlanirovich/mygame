/**
 * КВАНТОВЫЕ ЧЕРТЕЖИ — сюжетный сток QP внутри глав (Scens/15 §5, Scens/18 §6).
 *
 * ЗАЧЕМ
 * Глава открывает СИСТЕМУ автоматически: её нельзя пропустить и нельзя купить не ту.
 * А отдельные здания и технологии внутри уже открытой системы — за очки перезапуска (QP).
 * Это второй, обещанный ещё в Scens/15, сток очков: не «+3 % к тому же самому», а выбор,
 * какие правила игры добавить в этом цикле. Магазин престиж-улучшений выкупается за
 * ~2 800 QP, вознесение требует 1 000 000 — чертежи занимают середину и дают повод
 * перезапускаться не ради процентов, а ради новой возможности.
 *
 * ПРАВИЛО ОТБОРА: чертёж меняет правило, а не процент. Логистический центр делит склад в
 * радиусе, ферма биткоинов печатает кредиты там, где биржи ещё нет, подстанция расширяет
 * энергосеть, квантовая лаборатория даёт науку другого порядка, боковые ветки дерева —
 * целые отрасли. Здания, дублирующие соседей по функции, сюда не кладутся.
 *
 * ПРАВИЛО ДЛЯ ДЕРЕВА: чертёж НЕ запирает технологию с магистрали к «Галактическому
 * правлению» — иначе концовка «Цифровой Бог» стоила бы QP, которых игроку никто не обещал.
 * Это проверяет тест. И технология, за которой запертый чертёж, обязана открывать что-то
 * ещё: иначе она снова «за 18 000 🔬 ничего», как было с simple_power.
 *
 * СТАРЫЕ СЕЙВЫ: чертёж считается купленным, если его содержимое уже есть в сейве —
 * здание стоит на карте или технология исследована. Отбирать уже используемое нельзя.
 */

import type { GameState, TechnologyId } from '../gameTypes';
import { TECHNOLOGIES } from './technologies';

export interface QuantumBlueprint {
  id: string;
  name: string;
  /** Какое правило добавляет — одна строка. */
  description: string;
  /** С какого престижа доступен (глава). */
  prestigeRequired: number;
  /** Цена в QP. */
  cost: number;
  buildings?: string[];
  technologies?: TechnologyId[];
}

export const QUANTUM_BLUEPRINTS: readonly QuantumBlueprint[] = [
  // ── Глава 1: третья эра ─────────────────────────────────────────────────
  {
    id: 'bp_logistics_hub',
    name: 'Логистический центр',
    description: 'Здания в радиусе центра делят один склад: сырьё не надо возить, оно уже там.',
    prestigeRequired: 0,
    cost: 6,
    buildings: ['logistics_hub_mk1'],
  },
  {
    id: 'bp_resource_accelerator',
    name: 'Ускоритель ресурсов',
    description: 'Разгоняет соседей: одно здание, которое делает быстрее всех вокруг.',
    prestigeRequired: 0,
    cost: 8,
    buildings: ['resource_accelerator_mk1'],
  },
  {
    id: 'bp_bitcoin_farm',
    name: 'Ферма биткоинов',
    description: 'Кредиты из энергии. Единственный их источник, пока биржи нет.',
    prestigeRequired: 0,
    cost: 8,
    buildings: ['bitcoin_farm_mk1'],
  },

  // ── Глава 2: четвёртая эра ──────────────────────────────────────────────
  {
    id: 'bp_substation',
    name: 'Подстанция и охлаждение',
    description: 'Подстанция раздаёт энергию на восемь клеток вокруг: сеть перестаёт быть островками генераторов.',
    prestigeRequired: 1,
    cost: 12,
    buildings: ['power_substation_mk1', 'cooling_system_mk1'],
  },
  {
    id: 'bp_artillery',
    name: 'Артиллерия',
    description: 'Тяжёлое вооружение: отрасль, которой без чертежа в дереве нет.',
    prestigeRequired: 1,
    cost: 15,
    technologies: ['artillery'],
  },
  {
    id: 'bp_radar',
    name: 'Радары',
    description: 'Обнаружение и наведение: радарные станции и завод радаров.',
    prestigeRequired: 1,
    cost: 15,
    technologies: ['radar_tech'],
  },
  {
    id: 'bp_advanced_defense',
    name: 'Оборона Mk.II',
    description: 'Турель и щит второго поколения — другой порядок урона и прочности.',
    prestigeRequired: 1,
    cost: 20,
    technologies: ['advanced_defense'],
  },

  // ── Глава 5: космос — отрасли шестой эры ────────────────────────────────
  /*
   * Здесь нет чертежей на единственное здание технологии (квантовая лаборатория, колония,
   * верфь станций): такая технология после запирания открывала бы ничего, а её магистральный
   * статус не позволяет запереть и её саму. Вместо этого — целые отрасли шестой эры, которые
   * без чертежа в дереве не появляются.
   */
  {
    id: 'bp_entertainment',
    name: 'Индустрия развлечений',
    description: 'Музыка, кино, игры, стриминг, VR: отрасль с самой дорогой продукцией на бирже.',
    prestigeRequired: 4,
    cost: 60,
    technologies: ['entertainment_industry', 'digital_media'],
  },
  {
    id: 'bp_culture_industry',
    name: 'Культурный ренессанс',
    description: 'Галереи, издательства, дома моды: продукция, которую покупают ради статуса.',
    prestigeRequired: 4,
    cost: 60,
    technologies: ['cultural_renaissance'],
  },

  // ── Глава 6: флот ───────────────────────────────────────────────────────
  {
    id: 'bp_rocketry',
    name: 'Ракетный завод',
    description: 'Ракеты — боеприпас флота и стройматериал станций; верфь кораблей остаётся без чертежа.',
    prestigeRequired: 5,
    cost: 50,
    buildings: ['rocket_factory_mk1'],
  },

  // ── Глава 7: боковые ветки и всё, что за «Галактическим правлением» ────
  {
    id: 'bp_networks',
    name: 'Сети и облако',
    description: 'Дата-центры, поисковые кластеры, ИИ-лаборатории и криптовалюта.',
    prestigeRequired: 6,
    cost: 90,
    technologies: ['social_engineering', 'cloud_computing'],
  },
  {
    id: 'bp_biotech',
    name: 'Биотехнологии',
    description: 'Фармацевтика, импланты, генная терапия и крионика.',
    prestigeRequired: 6,
    cost: 120,
    technologies: ['biotechnology', 'genetic_engineering'],
  },
  {
    id: 'bp_megaengineering',
    name: 'Мегаинженерия',
    description: 'Восьмая эра: хабитаты и компоненты Дайсона.',
    prestigeRequired: 6,
    cost: 200,
    technologies: ['megastructure_engineering'],
  },
  {
    id: 'bp_warp',
    name: 'Варп и антиматерия',
    description: 'Варп-ядра, квантовые компьютеры, реактор антиматерии.',
    prestigeRequired: 6,
    cost: 400,
    technologies: ['warp_physics', 'antimatter_synthesis'],
  },
  {
    id: 'bp_singularity',
    name: 'Сингулярность',
    description: 'Девятая эра: ядра сингулярности и темпоральная кузница.',
    prestigeRequired: 6,
    cost: 800,
    technologies: ['singularity_science'],
  },
  {
    id: 'bp_transcendence',
    name: 'Трансцендентность',
    description: 'Последний чертёж архива: разрывы, омега-материя и алтарь вознесения.',
    prestigeRequired: 6,
    cost: 1500,
    technologies: ['transcendence'],
  },
];

/** Здание → чертёж, который его запирает. */
export const BLUEPRINT_BY_BUILDING: Readonly<Record<string, QuantumBlueprint>> = Object.fromEntries(
  QUANTUM_BLUEPRINTS.flatMap((bp) => (bp.buildings ?? []).map((id) => [id, bp]))
);

/** Технология → чертёж, который её запирает. */
export const BLUEPRINT_BY_TECHNOLOGY: Partial<Record<TechnologyId, QuantumBlueprint>> = Object.fromEntries(
  QUANTUM_BLUEPRINTS.flatMap((bp) => (bp.technologies ?? []).map((id) => [id, bp]))
);

export function blueprintForBuilding(buildingId: string): QuantumBlueprint | undefined {
  return BLUEPRINT_BY_BUILDING[buildingId];
}

export function blueprintForTechnology(techId: string): QuantumBlueprint | undefined {
  return BLUEPRINT_BY_TECHNOLOGY[techId as TechnologyId];
}

export function getBlueprint(id: string): QuantumBlueprint | undefined {
  return QUANTUM_BLUEPRINTS.find((bp) => bp.id === id);
}

/** Срез состояния, по которому решается, есть ли чертёж. */
export type BlueprintEvidence = Pick<GameState, 'prestige'> &
  Partial<Pick<GameState, 'grid' | 'research' | 'galaxies'>>;

/** Чертёж куплен за QP. */
export function isBlueprintBought(bp: QuantumBlueprint, state: BlueprintEvidence): boolean {
  return (state.prestige.blueprints ?? []).includes(bp.id);
}

/**
 * Чертёж есть: куплен ИЛИ его содержимое уже в сейве (здание стоит, технология исследована).
 * Второе — для сейвов, сделанных до чертежей: отбирать используемое нельзя.
 */
export function isBlueprintOwned(bp: QuantumBlueprint, state: BlueprintEvidence): boolean {
  if (isBlueprintBought(bp, state)) return true;

  for (const tech of bp.technologies ?? []) {
    if (state.research?.technologies?.[tech]) return true;
  }
  const buildings = bp.buildings ?? [];
  if (buildings.length > 0) {
    const placed = new Set<string>(Object.values(state.grid?.tiles ?? {}));
    for (const platform of state.galaxies?.platforms ?? []) {
      for (const id of Object.values(platform.grid?.tiles ?? {})) if (typeof id === 'string') placed.add(id);
    }
    if (buildings.some((id) => placed.has(id))) return true;
  }
  return false;
}

/** Можно ли строить здание с точки зрения чертежей. Здание без чертежа — всегда. */
export function isBuildingBlueprintOwned(buildingId: string, state: BlueprintEvidence): boolean {
  const bp = blueprintForBuilding(buildingId);
  return !bp || isBlueprintOwned(bp, state);
}

/** Можно ли исследовать технологию с точки зрения чертежей. */
export function isTechnologyBlueprintOwned(techId: string, state: BlueprintEvidence): boolean {
  const bp = blueprintForTechnology(techId);
  return !bp || isBlueprintOwned(bp, state);
}

/** Чертежи, видимые при таком престиже главы. */
export function availableBlueprints(chapterPrestige: number): QuantumBlueprint[] {
  return QUANTUM_BLUEPRINTS.filter((bp) => bp.prestigeRequired <= chapterPrestige);
}

/** Почему нельзя купить — или `null`, если можно. */
export function blueprintPurchaseBlock(
  bp: QuantumBlueprint,
  state: BlueprintEvidence,
  chapterPrestige: number
): string | null {
  if (isBlueprintOwned(bp, state)) return 'Уже есть';
  if (bp.prestigeRequired > chapterPrestige) return 'Ещё не в этой главе';
  if (state.prestige.availableQuantumPoints < bp.cost) {
    return `Недостаточно QP (нужно ${bp.cost}, есть ${state.prestige.availableQuantumPoints})`;
  }
  return null;
}

/**
 * Технологии магистрали до «Галактического правления» — их чертежи запирать нельзя.
 * Экспортируется ради теста, который это проверяет.
 */
export function mainlineTechnologies(): Set<TechnologyId> {
  const seen = new Set<TechnologyId>();
  const walk = (id: TechnologyId) => {
    if (seen.has(id)) return;
    seen.add(id);
    for (const prereq of TECHNOLOGIES[id]?.prerequisites ?? []) walk(prereq as TechnologyId);
  };
  walk('galactic_rule');
  return seen;
}
