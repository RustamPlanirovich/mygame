/**
 * ДОРОГА НАЗАД ПО РАЗДЕЛАМ (bigplan 77).
 *
 * Названное место нажимается, и ссылок в каждом разделе стало много, а «‹» всегда вела в «Меню»: «Флот» →
 * «Исследовать ▸» → назад — и корабль приходилось искать заново. Теперь переход по ссылке запоминает место, откуда
 * ушли: раздел с его вкладкой, клетку и прокрутку. Меню, полоса, шапка и крестик начинают дорогу заново.
 *
 * Здесь только правила; хранит их uiStore, возвращает — features/panelBack.ts.
 */
import type { BuildPanelCategory } from '../gameTypes';
import type {
  AnalyticsTabId,
  FinanceTabId,
  FleetTabId,
  GuildTabId,
  HelpView,
  IcarusTabId,
  InvestTabId,
  JournalTabId,
  LoansTabId,
  MarketTabId,
  MegaTabId,
  PanelSectionId,
  PrestigeTabId,
  ResearchTabId,
  SettingsTabId,
} from '../../features/uiStore';
import { BUILD_CATEGORY_TABS } from '../constants/buildCategories';
import { MARKET_TAB_LABEL, SECTION_LABEL } from '../constants/sectionLabels';

/** Дальше пяти шагов назад не ходят, а длинная дорога держала бы «Назад» телефона внутри панели. */
export const TRAIL_DEPTH = 5;

/** Открытые вкладки разделов: вернуть раздел без них значило бы вернуть не туда. */
export interface PanelTabs {
  /** Что читали в «Справке»: из места, названного статьёй, возвращаются к этой же статье. */
  helpView: HelpView | null;
  settingsTab: SettingsTabId;
  marketTab: MarketTabId;
  prestigeTab: PrestigeTabId | null;
  researchTab: ResearchTabId;
  megaTab: MegaTabId | null;
  journalTab: JournalTabId | null;
  financeTab: FinanceTabId;
  investTab: InvestTabId;
  loansTab: LoansTabId;
  guildTab: GuildTabId;
  fleetTab: FleetTabId | null;
  icarusTab: IcarusTabId;
  analyticsTab: AnalyticsTabId;
  /** Вкладка каталога, названная ссылкой; null — та, что выбрал игрок. */
  catalogCategory: BuildPanelCategory | null;
  /** Здание первой строкой каталога, названное ссылкой. */
  catalogBuilding: string | null;
}

export interface TileAt {
  x: number;
  y: number;
}

/** Что было на экране: этого хватает, чтобы вернуть его таким же. */
export interface PanelPlace {
  section: PanelSectionId;
  tabs: PanelTabs;
  /** Клетка, которую показывал раздел; у остальных разделов — null. */
  tile: TileAt | null;
  /** Чья это карта: платформа или база. */
  platformId: string | null;
  scroll: number;
}

const TABS: readonly (keyof PanelTabs)[] = [
  'helpView', 'settingsTab',
  'marketTab', 'prestigeTab', 'researchTab', 'megaTab', 'journalTab', 'financeTab',
  'investTab', 'loansTab', 'guildTab', 'fleetTab', 'icarusTab', 'analyticsTab', 'catalogCategory',
  'catalogBuilding',
];

export function tabsOf(state: PanelTabs): PanelTabs {
  return Object.fromEntries(TABS.map((key) => [key, state[key]])) as unknown as PanelTabs;
}

/** Разделы, которые показывают выбранную на карте клетку. */
export const showsTile = (section: PanelSectionId | null): boolean => section === 'inspector' || section === 'build';

const push = (trail: readonly PanelPlace[], here: PanelPlace): PanelPlace[] => [...trail, here].slice(-TRAIL_DEPTH);

/**
 * Дорога после перехода по ссылке. `tabs` — вкладки, которые ссылка назвала: «Купить 5 ▸» из контракта ведёт на
 * «Торговлю» того же «Рынка», и вернуться надо к контракту. Тот же раздел на той же вкладке — не переход.
 */
export function trailAfterLink(
  trail: readonly PanelPlace[],
  here: PanelPlace | null,
  to: { section: PanelSectionId; tabs?: Partial<PanelTabs> },
): readonly PanelPlace[] {
  // Меню — начало любой дороги, и возвращать в него же некуда: на пустой дороге туда ведёт сама «‹».
  if (to.section === 'menu' || !here || here.section === 'menu') return [];
  const moved =
    here.section !== to.section ||
    (Object.keys(to.tabs ?? {}) as (keyof PanelTabs)[]).some((key) => here.tabs[key] !== to.tabs![key]);
  return moved ? push(trail, here) : trail;
}

/**
 * Дорога после нажатия на клетку. С карточки на карточку ходят по карте, и копить их незачем: назад — к списку
 * зданий или туда, откуда на карту ушли.
 */
export function trailAfterTile(
  trail: readonly PanelPlace[],
  here: PanelPlace | null,
  panel: 'inspector' | 'build',
): readonly PanelPlace[] {
  if (!here || here.section === 'menu') return [];
  if (!showsTile(here.section)) return push(trail, here);
  const fromList = here.section === 'inspector' && here.tile === null && panel === 'inspector';
  return fromList ? push(trail, here) : trail;
}

/**
 * Подпись у «‹»: «Флот», «Плавильня Стали», «Контракты». Пустая дорога ведёт в «Меню», а с карточки здания,
 * выбранного на карте, — к списку «Здания».
 */
export function backLabel(
  place: PanelPlace | null,
  here: { section: PanelSectionId; tile: TileAt | null },
  tileName: string | null,
): string {
  if (!place) return here.section === 'inspector' && here.tile ? SECTION_LABEL.inspector : SECTION_LABEL.menu;
  if (place.section === 'inspector' && place.tile && tileName) return tileName;
  // «Контракты» в меню стоят своим пунктом; остальные вкладки называем, только когда раздел тот же самый.
  if (place.section === 'market' && (here.section === 'market' || place.tabs.marketTab === 'contracts')) {
    return MARKET_TAB_LABEL[place.tabs.marketTab];
  }
  if (place.section !== here.section) return SECTION_LABEL[place.section];
  // Вкладка того же раздела: «‹ Строительство» рядом с «Строительством» не говорит, куда вернёт.
  const category = place.section === 'build' && BUILD_CATEGORY_TABS.find((tab) => tab.id === (place.tabs.catalogCategory ?? 'all'));
  return category ? category.label : 'Назад';
}
