/**
 * НАЗВАНО МЕСТО В СТАТЬЕ — ОНО НАЖИМАЕТСЯ (bigplan 77).
 *
 * «Откройте „Исследования“» было жирным, но не кнопкой: закрой справку, открой меню, найди раздел. Ставить ссылки в
 * каждую статью руками значило бы держать второй список названий, поэтому ссылка — это само имя в «кавычках»: раздел,
 * вкладка, место, здание, технология или другая статья. Имена берутся из тех же каталогов, что и подписи на экране:
 * переименовали раздел — ссылка в статье пропала, и это видно тесту.
 *
 * Чистый модуль: рисует HelpArticle.tsx.
 */
import type { GameState } from '../../../core/gameTypes';
import { AEGIS_UPGRADE_DEFS } from '../../../core/constants/aegis';
import { BUILDINGS_WITH_PROXIMITY } from '../../../core/constants/buildings';
import { isBuildingPanelVisible } from '../../../core/constants/buildCategories';
import { maxEraForPrestige } from '../../../core/constants/chapters';
import { PLACES, type Place } from '../../../core/constants/places';
import { POLICIES } from '../../../core/constants/policies';
import { PRESTIGE_UPGRADES } from '../../../core/constants/prestige';
import { PRODUCTION_MATRIX_UPGRADE_DEFS } from '../../../core/constants/productionMatrix';
import { UPGRADE_DEFS } from '../../../core/constants/progression';
import { MARKET_TAB_LABEL, SECTION_LABEL } from '../../../core/constants/sectionLabels';
import { STAR_CHART_UPGRADE_DEFS } from '../../../core/constants/starChart';
import { TECHNOLOGIES } from '../../../core/constants/technologies';
import { canPlaceOnGrid } from '../../../core/systems/defensePlacement';
import { targetSection, type GoalTarget } from '../../../core/systems/goalLinks';
import { canOpenSection } from '../../../core/systems/sectionAccess';
import type { MarketTabId, PanelSectionId } from '../../../features/uiStore';
import { HELP_ENTRIES } from './articles';
import { stem } from './helpSearch';

export interface HelpLink {
  target: GoalTarget;
  isOpen?: Place['isOpen'];
}

const STEP = ' → ';

/**
 * Последний шаг дороги тоже имя: «Концовки», «Сейф». Но «Оборона» есть и в каталоге, и в «Ядре ИКАРа» — такое имя само
 * по себе никуда не ведёт, пока перед ним не назван раздел.
 */
function lastSteps(): Map<string, HelpLink | null> {
  const names = new Map<string, HelpLink | null>();
  for (const { path, target, isOpen } of PLACES) {
    const steps = path.split(STEP);
    if (steps.length < 2) continue;
    const name = steps[steps.length - 1];
    const known = names.get(name);
    if (known === undefined) names.set(name, { target, isOpen });
    else if (known && JSON.stringify(known.target) !== JSON.stringify(target)) names.set(name, null);
  }
  return names;
}

const EXTRA: Record<string, GoalTarget> = {
  Склад: { to: 'warehouse' },
  Профиль: { to: 'window', window: 'profile' },
  Сохранения: { to: 'window', window: 'saves' },
};

/** Улучшения и политики: своей страницы у них нет, ведёт имя туда, где их покупают. */
const BOUGHT_AT: readonly [Record<string, { name: string }>, GoalTarget][] = [
  [{ combat_protocols: UPGRADE_DEFS.combat_protocols }, { to: 'icarus', tab: 'defense' }],
  [AEGIS_UPGRADE_DEFS, { to: 'icarus', tab: 'defense' }],
  [STAR_CHART_UPGRADE_DEFS, { to: 'icarus', tab: 'recon' }],
  [UPGRADE_DEFS, { to: 'icarus', tab: 'production' }],
  [PRODUCTION_MATRIX_UPGRADE_DEFS, { to: 'icarus', tab: 'production' }],
  [PRESTIGE_UPGRADES, { to: 'prestige', tab: 'upgrades' }],
  [POLICIES, { to: 'section', section: 'politics' }],
];

/** Ступень в конце имени здания: «v1», «Mk.II». */
const STAGE = / (?:v\d+|Mk\.[IVX]+)$/;

let index: Map<string, HelpLink> | null = null;
let articles: Map<string, HelpLink> | null = null;

/** Название → место. Раньше записанное главнее: раздел «Культура» — раздел, а не вкладка каталога. */
function placeIndex(): Map<string, HelpLink> {
  if (index) return index;
  const names = new Map<string, HelpLink>();
  const add = (name: string, link: HelpLink) => {
    if (!names.has(name)) names.set(name, link);
  };
  for (const [section, label] of Object.entries(SECTION_LABEL) as [PanelSectionId, string][]) {
    if (section !== 'menu') add(label, { target: { to: 'section', section } });
  }
  for (const [tab, label] of Object.entries(MARKET_TAB_LABEL) as [MarketTabId, string][]) {
    add(label, { target: { to: 'market', tab } });
  }
  for (const [name, target] of Object.entries(EXTRA)) add(name, { target });
  for (const { path, title, target, isOpen } of PLACES) {
    add(path, { target, isOpen });
    add(title, { target, isOpen });
  }
  for (const [name, link] of lastSteps()) if (link) add(name, link);
  for (const b of BUILDINGS_WITH_PROXIMITY) add(b.name, { target: { to: 'building', buildingId: b.id } });
  // «Поставьте „Авто-Майнер“»: ступень в статье не пишут, а ведёт имя к первой.
  for (const b of BUILDINGS_WITH_PROXIMITY) add(b.name.replace(STAGE, ''), { target: { to: 'building', buildingId: b.id } });
  for (const tech of Object.values(TECHNOLOGIES)) add(tech.name, { target: { to: 'technology', technologyId: tech.id } });
  for (const [defs, target] of BOUGHT_AT) for (const { name } of Object.values(defs)) add(name, { target });
  return (index = names);
}

let sections: Map<string, HelpLink> | null = null;
const stems = (name: string): string => name.split(' ').map((word) => stem(word.toLowerCase())).join(' ');

/** «В „Настройках“»: раздел назван в другом падеже. Только разделы — у остальных имён чужое окончание меняет смысл. */
function sectionIndex(): Map<string, HelpLink> {
  if (sections) return sections;
  const labels = [...Object.values(SECTION_LABEL), ...Object.keys(EXTRA)];
  return (sections = new Map(labels.flatMap((label) => {
    const link = placeIndex().get(label);
    return link ? [[stems(label), link] as const] : [];
  })));
}

function articleIndex(): Map<string, HelpLink> {
  if (articles) return articles;
  return (articles = new Map(HELP_ENTRIES.map((entry) => [entry.title, { target: { to: 'help', article: entry.id } }])));
}

/** Перед названием сказано «статья» — ведём в статью, даже если так же зовётся раздел. */
const ARTICLE_BEFORE = /стать[а-яё]+[\s*]*$/i;

/** Куда ведёт имя в кавычках или дорога «Раздел → Вкладка»; null — это просто слово. */
export function linkOf(name: string, before = ''): HelpLink | null {
  if (ARTICLE_BEFORE.test(before)) return articleIndex().get(name) ?? null;
  return placeIndex().get(name) ?? articleIndex().get(name) ?? sectionIndex().get(stems(name)) ?? null;
}

/** Можно ли туда попасть сейчас: ссылка в закрытую главу обещала бы то, чего в игре ещё нет. */
export function canFollow({ target, isOpen }: HelpLink, state: GameState, prestige: number): boolean {
  const section = targetSection(target);
  if (section !== null && !canOpenSection(state, section, prestige)) return false;
  if (isOpen && !isOpen(state, prestige)) return false;
  switch (target.to) {
    case 'building': {
      const building = state.buildings.find((b) => b.id === target.buildingId);
      // Каталог открываем на базе: здание, которое ставят только на платформе, в нём не стоит.
      return building !== undefined && isBuildingPanelVisible(building, prestige) && canPlaceOnGrid(building.id, 'base');
    }
    case 'technology': {
      const tech = TECHNOLOGIES[target.technologyId as keyof typeof TECHNOLOGIES];
      return tech !== undefined && tech.era <= maxEraForPrestige(prestige);
    }
    case 'help': {
      const entry = HELP_ENTRIES.find((e) => e.id === target.article);
      return entry !== undefined && prestige >= (entry.prestigeRequired ?? 0);
    }
    default:
      return true;
  }
}

/** Кусок строки статьи: обычный текст или название, которое может быть ссылкой. */
export interface TextPart {
  text: string;
  /** Имя без кавычек; нет — обычный текст. */
  name?: string;
}

/** «Имя» и «Раздел» → «Вкладка» в одной строке. Кавычки остаются в тексте: ссылка на вид — то же название. */
const QUOTED = /«[^«»]+»(?: → «[^«»]+»)*/g;

const nameIn = (quoted: string): string => quoted.replace(/[«»]/g, '');

export function splitNames(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(QUOTED)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ text: match[0], name: nameIn(match[0]) });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
