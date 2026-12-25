/**
 * КАКАЯ СТАТЬЯ — О КАКОМ РАЗДЕЛЕ (bigplan 77).
 *
 * Слово «достаток» в «Культуре» и «угроза» в «Бое» искали в справке сами: ни в одном разделе не было «?». Таблица одна
 * на кнопку «?» в шапке раздела и на F1. Статьи здесь только названы: их текст грузится вместе со справкой.
 */
import type { PanelTabs } from '../../../core/systems/panelTrail';
import type { PanelSectionId } from '../../../features/uiStore';

type Tabs = Pick<PanelTabs, 'marketTab' | 'prestigeTab' | 'researchTab' | 'icarusTab' | 'megaTab' | 'analyticsTab'>;

const ARTICLE: Record<Exclude<PanelSectionId, 'menu' | 'help'>, string | ((tabs: Tabs) => string)> = {
  build: 'buildings',
  inspector: 'production-chain',
  chains: 'chains-plans',
  plans: 'chains-plans',
  analytics: 'chains-plans',
  power: 'energy',
  research: (tabs) => (tabs.researchTab === 'repeatable' ? 'repeatable-research' : 'research'),
  demons: (tabs) => ({ automation: 'demons', defense: 'aegis', production: 'core-upgrades', recon: 'expedition' })[tabs.icarusTab],
  prestige: (tabs) => (tabs.prestigeTab === 'ascension' ? 'ascension' : 'prestige'),
  culture: 'culture',
  politics: 'politics',
  artifacts: 'artifacts',
  megastructures: 'megastructures',
  combat: 'combat-waves',
  fleet: 'fleet',
  expedition: 'expedition',
  galaxies: 'galaxies',
  platforms: 'platforms',
  logistics: 'logistics-galactic',
  market: (tabs) => ({ spot: 'market', contracts: 'contracts', trading: 'exchange', global: 'exchange' })[tabs.marketTab],
  trader: 'trader',
  finance: 'finance',
  quests: 'scenario',
  rewards: 'rewards',
  daily: 'daily-map',
  achievements: 'achievements',
  archive: 'journal',
  chat: 'multiplayer',
  guild: 'guild',
  contact: 'contact',
  settings: 'settings',
};

/** Статья раздела; null — у раздела её нет: «Меню» и сама «Справка». */
export function sectionArticle(section: PanelSectionId | null, tabs: Tabs): string | null {
  if (section === null || section === 'menu' || section === 'help') return null;
  const article = ARTICLE[section];
  return typeof article === 'string' ? article : article(tabs);
}

/** Все статьи, на которые ведёт «?»: тест сверяет, что каждая есть. */
export const SECTION_ARTICLE_IDS: readonly string[] = [
  ...Object.values(ARTICLE).filter((article): article is string => typeof article === 'string'),
  'repeatable-research', 'research', 'demons', 'aegis', 'core-upgrades', 'expedition', 'ascension', 'prestige', 'market', 'contracts', 'exchange',
];
