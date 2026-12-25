/**
 * КУДА ВЕДЁТ «ПОКАЗАТЬ ГДЕ» (bigplan 73).
 *
 * Кнопка открывала раздел шага — и только. «Поставьте плавильню» приводило в каталог на вкладке
 * прошлого раза, «30 зданий» — в «Аналитику», «сдайте контракт» — на «Торговлю», а «Вознесение» — на вкладку
 * с красной кнопкой сброса. Ссылка обязана привести к тому, что названо в задании: к зданию первой
 * строкой, к клетке на карте, к нужной вкладке. Где задание можно закрыть двумя путями — кнопок две.
 *
 * Здесь решается только «куда»; открывает — features/goalNavigation.ts.
 */
import type { BuildPanelCategory, DepositType, GameState, TradeResourceType } from '../gameTypes';
import type {
  AnalyticsTabId,
  AppWindowId,
  BuildingsFilter,
  FinanceTabId,
  GuildTabId,
  IcarusTabId,
  JournalTabId,
  LoansTabId,
  MarketTabId,
  MegaTabId,
  PanelSectionId,
  PrestigeTabId,
  ResearchTabId,
  SettingsTabId,
} from '../../features/uiStore';
import type { PlayersTabId } from '../gameTypes.market';
import { hasOwnProduction, placedCount } from '../constants/scenario';
import { STEP_VEIN } from './mapFocus';
import { firstTarget, type PlanStep } from './goalPlan';
import { ascensionAim, stepAim, type ScenarioGoal } from './scenarioGoal';

export type GoalTarget =
  /** Каталог: здание первой строкой и в рамке. `near` — ставить его рядом с этой жилой: карта к ней и подъедет. */
  | { to: 'building'; buildingId: string; near?: DepositType }
  /** Каталог на вкладке. */
  | { to: 'catalog'; category: BuildPanelCategory }
  /** Свободная клетка с жилой. */
  | { to: 'deposit'; deposit: DepositType; buildingId: string }
  /** Стоящее на поле здание этого вида. */
  | { to: 'placed'; buildingId: string }
  /** Здание, которое дешевле всего поднять до уровня. */
  | { to: 'upgrade'; level: number }
  /** Дерево исследований, прокрученное к технологии. */
  | { to: 'technology'; technologyId: string }
  | { to: 'icarus'; tab: IcarusTabId }
  /** Окно «Склад» поверх любого раздела. */
  | { to: 'warehouse' }
  /**
   * Рынок на вкладке; для «Торговли» — ещё и товар с количеством: «Купить 5 за 834 ₡» (bigplan 77). `players` — вкладка
   * внутри «Игроков»: сделку сервера открывают на сейфе, а предложение — на предложениях.
   */
  | { to: 'market'; tab: MarketTabId; good?: TradeResourceType; amount?: string; players?: PlayersTabId }
  | { to: 'finance'; tab: FinanceTabId; loans?: LoansTabId }
  | { to: 'guild'; tab: GuildTabId }
  | { to: 'journal'; tab: JournalTabId }
  | { to: 'analytics'; tab: AnalyticsTabId }
  /** «Сохранения» или «Профиль» — окна поверх игры. */
  | { to: 'window'; window: AppWindowId }
  /** Клетка базы на карте. */
  | { to: 'tile'; key: string }
  | { to: 'prestige'; tab: PrestigeTabId }
  | { to: 'research'; tab: ResearchTabId }
  | { to: 'megastructures'; tab: MegaTabId }
  /** «Караваны» с заполненной формой: получатель и что ему привезти, id через запятую (bigplan 77). */
  | { to: 'caravan'; platformId: string; cargo: string }
  /** Сама платформа на карте. */
  | { to: 'platform'; platformId: string }
  /** «Здания» без выбранной клетки, сразу с отбором. */
  | { to: 'buildings'; filter: BuildingsFilter }
  /** «Энергия и экология», прокрученная к экологии. */
  | { to: 'ecology' }
  /** Статья «Справки» или один предмет из её справочника. */
  | { to: 'help'; article: string; item?: string }
  | { to: 'settings'; tab: SettingsTabId }
  | { to: 'section'; section: PanelSectionId };

export interface GoalLink {
  label: string;
  target: GoalTarget;
}

const SHOW = 'Показать где';
const show = (target: GoalTarget): GoalLink[] => [{ label: SHOW, target }];

/** Шаги седьмой главы про взносы: «Концовки», открытые в прошлый раз, прятали бы стройку. */
const megaBuild = () => show({ to: 'megastructures', tab: 'build' });

const catalogAll = show({ to: 'catalog', category: 'all' });

/** Шаги, у которых раздела мало. Остальные ведут в раздел, названный самим шагом. */
const STEP_LINKS: Record<string, (state: GameState) => GoalLink[]> = {
  energy: () => show({ to: 'building', buildingId: 'generator_mk1', near: STEP_VEIN.energy }),
  mining: () => show({ to: 'deposit', deposit: 'ore', buildingId: 'miner_mk1' }),
  chains: () => catalogAll,
  processing: (s) =>
    placedCount(s, 'steel_smelter_mk1') > 0
      ? show({ to: 'placed', buildingId: 'steel_smelter_mk1' })
      : show({ to: 'building', buildingId: 'steel_smelter_mk1' }),
  defense: () => show({ to: 'building', buildingId: 'turret_mk1' }),
  second_turret: () => show({ to: 'building', buildingId: 'turret_mk1' }),
  storage: () => show({ to: 'building', buildingId: 'warehouse_mk1' }),
  automation: () => show({ to: 'icarus', tab: 'automation' }),
  levels: () => show({ to: 'upgrade', level: 3 }),
  scale: () => catalogAll,
  market: () => show({ to: 'market', tab: 'spot' }),
  contracts: (s) => (hasOwnProduction(s) ? show({ to: 'market', tab: 'contracts' }) : catalogAll),
  culture: (s) =>
    s.culture.culturePerSecond.gt(0)
      ? show({ to: 'section', section: 'culture' })
      : show({ to: 'building', buildingId: 'library_mk1' }),
  politics: (s) =>
    s.politics.activePolicies.length > 0
      ? [
          { label: 'К контрактам', target: { to: 'market', tab: 'contracts' } },
          { label: 'Центр в каталоге', target: { to: 'building', buildingId: 'political_center_mk1' } },
        ]
      : show({ to: 'section', section: 'politics' }),
  expansion: (s) =>
    hasOwnProduction(s)
      ? [
          { label: 'К галактикам', target: { to: 'section', section: 'galaxies' } },
          { label: 'К платформам', target: { to: 'section', section: 'platforms' } },
        ]
      : catalogAll,
  // Обе технологии названы в шаге — дерево открывается на них, а не на первой эре.
  mega_orbit: () => show({ to: 'technology', technologyId: 'space_stations' }),
  mega_blueprint: () => show({ to: 'technology', technologyId: 'megastructures' }),
  mega_first: megaBuild,
  mega_quarter: megaBuild,
  mega_half: megaBuild,
  mega_three_quarters: megaBuild,
  megastructure: megaBuild,
};

/** Шаги со своей ссылкой — для теста. */
export const STEPS_WITH_LINK: readonly string[] = Object.keys(STEP_LINKS);

const ASCENSION: GoalLink = { label: 'Открыть «Вознесение»', target: { to: 'prestige', tab: 'ascension' } };

type GoalRef = Pick<ScenarioGoal, 'kind' | 'stepId' | 'section'>;

const aimOf = (state: GameState, { kind, stepId }: GoalRef) =>
  kind === 'ascension' ? ascensionAim(state) : stepId ? stepAim({ id: stepId, title: '' }, state) : null;

/** Место самого задания, без того, что нужно сделать до него. */
function ownLinks(state: GameState, goal: GoalRef): GoalLink[] {
  if (goal.kind === 'restart') return [{ label: 'Открыть «Престиж»', target: { to: 'prestige', tab: 'prestige' } }];
  const target = aimOf(state, goal)?.target;
  if (target?.to === 'prestige' && target.tab === 'ascension') return [ASCENSION];
  if (target) return show(target);
  const own = goal.stepId ? STEP_LINKS[goal.stepId]?.(state) : undefined;
  if (own) return own;
  return goal.section ? show({ to: 'section', section: goal.section }) : [];
}

/**
 * Кнопки перехода на карточке цели: одна или две, пусто — вести некуда. Что-то мешает — ведём к первому делу: кнопка
 * приводила к плавильне, которую взять было нельзя, а не к генератору, без которого её не поставить (bigplan 77).
 */
export function goalLinks(state: GameState, goal: GoalRef): GoalLink[] {
  const first = firstTarget(aimOf(state, goal)?.plan ?? []);
  const links = first ? show(first) : ownLinks(state, goal);
  // До вознесения ещё ступени, но что нужно всего, написано только на его вкладке.
  if (goal.kind !== 'ascension' || links[0]?.label === ASCENSION.label) return links;
  return [...links, ASCENSION];
}

/** Порядок действий для карточки: что мешает и последним — само задание. Одно дело или одно ожидание списка не стоят. */
export function goalSteps(state: GameState, goal: GoalRef & Pick<ScenarioGoal, 'brief'>): PlanStep[] {
  const plan = aimOf(state, goal)?.plan ?? [];
  if (!plan.some((step) => step.kind === 'do')) return [];
  return [...plan, { kind: 'do', text: goal.brief, target: ownLinks(state, goal)[0]?.target ?? null }];
}

/** Раздел, который откроет ссылка: закрытый не предлагают (sectionAccess.ts). null — окно, а не раздел. */
export function targetSection(target: GoalTarget): PanelSectionId | null {
  switch (target.to) {
    case 'section':
      return target.section;
    case 'market':
    case 'finance':
    case 'guild':
    case 'prestige':
    case 'research':
    case 'megastructures':
    case 'analytics':
    case 'help':
    case 'settings':
      return target.to;
    case 'caravan':
      return 'logistics';
    case 'journal':
      return 'archive';
    case 'technology':
      return 'research';
    case 'icarus':
      return 'demons';
    case 'warehouse':
    case 'window':
    case 'tile':
    case 'platform':
      return null;
    case 'ecology':
      return 'power';
    case 'placed':
    case 'upgrade':
    case 'buildings':
      return 'inspector';
    default:
      return 'build';
  }
}
