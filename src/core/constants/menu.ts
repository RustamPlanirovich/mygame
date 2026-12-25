/**
 * МЕНЮ: ЧТО ГДЕ ЛЕЖИТ (bigplan 73).
 *
 * Было пять групп, и последняя, «Прочее», держала десять пунктов: из 37 заданий «найди, где…»
 * четырнадцать начинались не с того места, и почти все промахи приходились на неё, на «Рынок» и на
 * «Логистику». Теперь групп шесть, каждая отвечает на один вопрос, а то, что ищут на любом экране, —
 * профиль, сохранения, настройки, справка — прибито нижним рядом и видно всегда.
 *
 * «Планы» — про то, что построить, и лежат рядом со «Строительством»: среди наград их не искали (bigplan 77).
 *
 * Пункт меню — не обязательно раздел: «Склад» открывается и из шапки, «Контракты» — вкладка «Рынка», «Профиль» и
 * «Сохранения» — окна поверх игры. Что открыть, решает SidePanel; здесь только порядок и названия.
 */
import type { PanelSectionId } from '../../features/uiStore';
import { SECTION_LABEL } from './sectionLabels';

export type MenuExtraId = 'warehouse' | 'contracts' | 'profile' | 'saves';
export type MenuItemId = PanelSectionId | MenuExtraId;

export interface MenuGroup {
  title: string;
  items: readonly MenuItemId[];
}

export const MENU_GROUPS: readonly MenuGroup[] = [
  { title: 'Фабрика', items: ['build', 'plans', 'inspector', 'warehouse', 'chains', 'power', 'analytics'] },
  {
    title: 'Развитие',
    items: ['research', 'demons', 'prestige', 'culture', 'politics', 'artifacts', 'megastructures'],
  },
  { title: 'Космос и бой', items: ['combat', 'fleet', 'expedition', 'galaxies', 'platforms', 'logistics'] },
  { title: 'Экономика', items: ['market', 'contracts', 'trader', 'finance'] },
  { title: 'Задания и награды', items: ['quests', 'rewards', 'daily', 'achievements', 'archive'] },
  { title: 'Люди', items: ['chat', 'guild', 'contact'] },
];

/** Нижний ряд: не прокручивается. */
export const MENU_FOOTER: readonly MenuItemId[] = ['profile', 'saves', 'settings', 'help'];

const EXTRA_LABEL: Record<MenuExtraId, string> = {
  warehouse: 'Склад',
  contracts: 'Контракты',
  profile: 'Профиль',
  saves: 'Сохранения',
};

export const isMenuExtra = (id: MenuItemId): id is MenuExtraId => id in EXTRA_LABEL;

export const menuItemLabel = (id: MenuItemId): string => (isMenuExtra(id) ? EXTRA_LABEL[id] : SECTION_LABEL[id]);

/** Раздел, от которого зависит, виден ли пункт; `null` — виден всегда. */
export function menuItemSection(id: MenuItemId): PanelSectionId | null {
  if (!isMenuExtra(id)) return id;
  return id === 'contracts' ? 'market' : null;
}

/** Значки — набор GameIcon. */
export const MENU_ICON: Record<MenuItemId, string> = {
  menu: 'grid_view',
  build: 'crane',
  inspector: 'factory',
  warehouse: 'crate',
  chains: 'network',
  power: 'bolt',
  analytics: 'chartBars',
  research: 'research',
  demons: 'memory',
  prestige: 'starburst',
  culture: 'statue',
  politics: 'crown',
  artifacts: 'gem',
  megastructures: 'megastructure',
  combat: 'swords',
  fleet: 'rocket',
  expedition: 'telescope',
  galaxies: 'galaxy',
  platforms: 'platform',
  logistics: 'truck',
  market: 'market',
  contracts: 'scroll',
  trader: 'handshake',
  finance: 'bank',
  quests: 'quest',
  rewards: 'gift',
  plans: 'clipboard',
  daily: 'event',
  achievements: 'trophy',
  archive: 'book',
  chat: 'chat',
  guild: 'castle',
  contact: 'support',
  profile: 'person',
  saves: 'save',
  settings: 'gear',
  help: 'question',
};
