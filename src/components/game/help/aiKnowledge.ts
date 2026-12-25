/**
 * ЗНАНИЯ ПЕРСОНАЖА «СВЯЗИ» (docs/CHARACTERS_PLAN.md, раздел 5) — справка, шаги сценария, здания и
 * технологии, нарезанные на куски для поиска.
 *
 * Сервер не читает код из src, поэтому результат лежит файлом server/ai-knowledge.json:
 * `npm run gen:knowledge`. Отстал от игры — краснеет aiKnowledge.test.ts.
 */

import { HELP_ARTICLES } from './articles';
import { buildBuildingReference, BUILDING_GROUPS, type RateEntry } from './buildingReference';
import { buildResourceReference, type ResourceLink } from './resourceReference';
import { BUILDINGS_WITH_PROXIMITY } from '../../../core/constants/buildings';
import { isBuildingPanelVisible } from '../../../core/constants/buildCategories';
import { CHAPTERS, maxEraForPrestige } from '../../../core/constants/chapters';
import { SCENARIO } from '../../../core/constants/scenario';
import { TECHNOLOGIES } from '../../../core/constants/technologies';
import { depositLabel, resourceLabel, technologyLabel } from '../../../core/i18n/label';
import { plural } from '../../../core/i18n/plural';

export interface KnowledgeChunk {
  title: string;
  /** С какого престижа это знание не раскрывает будущую главу. */
  prestige: number;
  text: string;
  /** Как об этом спрашивают: только для поиска, персонаж этого не читает. */
  asks?: string;
}

export interface AiKnowledge {
  steps: Record<string, { title: string; action: string; why: string; where: string }>;
  chunks: KnowledgeChunk[];
}

/**
 * Что нажать, чтобы закрыть цель. Названия целей образные — реплики ИКАРа, — и на «что делать?»
 * персонаж по ним не отвечал: сам действия не придумывает, а в знаниях его не было.
 */
const STEP_ACTIONS: Record<string, string> = {
  energy: 'Поставить «Аварийный Генератор» или солнечную панель.',
  mining: 'Поставить «Авто-Майнер» на клетку с рудой в радиусе энергосети генератора.',
  chains: 'Построить пять зданий.',
  research: 'Изучить технологию «Базовая переработка».',
  processing: 'Поставить «Плавильню: Сталь» и получить первую сталь.',
  storage: 'Построить «Складской Модуль».',
  automation: 'Включить любую подпрограмму на вкладке «Автоматика».',
  levels: 'Улучшить любое здание до третьего уровня.',
  defense: 'Построить турель или щит.',
  scale: 'Довести число зданий на карте до тридцати.',
  second_turret: 'Поставить вторую турель; если на неё не хватает места в накопителе — сначала «Малый Конденсатор».',
  market: 'Продать или купить что-нибудь на рынке вручную.',
  contracts: 'Сдать один контракт.',
  culture: 'Построить культурные здания и поднять культуру до второго уровня.',
  politics: 'Включить одну политику; влияние на неё даёт сданный контракт или политический центр.',
  expansion: 'Исследовать вторую галактику или построить платформу.',
  fleet: 'Построить один корабль.',
  fleet_battle: 'Дождаться, чтобы корабль побывал в бою и уцелел: у базы, у платформы или при караване.',
  fleet_escort: 'Построить платформу и отправить караван, выбрав в строке «Охрана» корабль.',
  mega_orbit: 'Изучить технологию «Космические станции».',
  mega_blueprint: 'Изучить технологию «Мегаструктуры».',
  mega_first: 'Внести любой взнос на Сферу Дайсона в разделе «Мегаструктуры».',
  mega_quarter: 'Довести взносы на Сферу Дайсона до четверти по каждой позиции.',
  mega_half: 'Довести взносы на Сферу Дайсона до половины по каждой позиции.',
  mega_three_quarters: 'Довести взносы на Сферу Дайсона до трёх четвертей по каждой позиции.',
  megastructure: 'Внести оставшееся на Сферу Дайсона и дождаться конца стройки.',
  endless: 'Нажать «ПРЕСТИЖ» в разделе «Престиж»: он начнёт станцию заново и откроет следующую главу.',
};

const PRESTIGES = CHAPTERS.map((c) => c.prestigeRequired);
const CATALOG = new Map(BUILDINGS_WITH_PROXIMITY.map((b) => [b.id, b]));
/** С какого престижа здание есть в каталоге игрока. */
const buildingPrestige = (id: string) => PRESTIGES.find((p) => isBuildingPanelVisible(CATALOG.get(id)!, p));

/** Без разметки и внутренних id: персонаж не должен их произносить. */
function plain(text: string): string {
  return text
    .replace(/\s*\(`[a-z][\w.]*`\)/g, '')
    .replace(/[`*]/g, '')
    .replace(/^[+!>] ?/gm, '')
    .replace(/^\|[-| ]+\|$/gm, '')
    .replace(/([^\n.:!?|])\n(?=[^\n|\-\d#])/g, '$1 ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function articleChunks(): KnowledgeChunk[] {
  // Лор пересказывает концовки: его игрок находит сам.
  return HELP_ARTICLES.filter((a) => a.section !== 'lore').flatMap((article) => {
    const [intro, ...parts] = `\n${article.body}`.split(/\n## /);
    const prestige = article.prestigeRequired ?? 0;
    const chunks: KnowledgeChunk[] = [
      { title: article.title, prestige, text: plain(`${article.summary}\n${intro}`) },
      ...parts.map((part) => {
        const end = part.indexOf('\n');
        return { title: `${article.title}: ${part.slice(0, end).trim()}`, prestige, text: plain(part.slice(end)) };
      }),
    ].filter((c) => c.text.length > 0);
    // Слова игрока — тому куску, где стоит ответ: «энергия на нуле» в самой статье не написано (bigplan 77).
    const answer = chunks[intro.trim() ? 0 : 1] ?? chunks[0];
    if (article.keywords) answer.asks = article.keywords;
    return chunks;
  });
}

const amounts = (entries: RateEntry[], suffix = '') =>
  entries.map((e) => `${resourceLabel(e.resource)} ${e.amount.toString()}${suffix}`).join(', ');

function buildingChunks(): KnowledgeChunk[] {
  return buildBuildingReference(BUILDINGS_WITH_PROXIMITY).flatMap((b) => {
    const prestige = buildingPrestige(b.id);
    if (prestige === undefined) return [];
    const group = BUILDING_GROUPS.find((g) => g.id === b.group)?.title;
    const lines = [
      b.description,
      `Группа: ${group}. ${b.unlockTechName ? `Открывает технология «${b.unlockTechName}».` : 'Доступно без исследований.'}${b.opens.length > 0 ? ` Нужно: ${b.opens.join(', ')}.` : ''}`,
      b.culture && `Даёт: ${b.culture}.`,
      b.requiredDeposit && `Ставится только на месторождение: ${depositLabel(b.requiredDeposit)}.`,
      `Первая постройка стоит: ${[amounts(b.costResources), b.costCredits && `${b.costCredits.toString()} ₡`].filter(Boolean).join(', ') || 'бесплатно'}. Каждая следующая дороже.`,
      b.production.length > 0 && `Производит на первом уровне: ${amounts(b.production, ' в секунду')}.`,
      b.researchPointsPerSecond && `Даёт очки исследований: ${b.researchPointsPerSecond} в секунду.`,
      b.influencePerSecond && `Даёт влияние: ${b.influencePerSecond} в секунду.`,
      b.creditsPerSecond && `Даёт кредиты: ${b.creditsPerSecond} ₡ в секунду.`,
      b.consumption.length > 0 && `Расходует: ${amounts(b.consumption, ' в секунду')}.`,
      (b.activeEnergy ?? b.passiveEnergy) && `Расход энергии: ${(b.activeEnergy ?? b.passiveEnergy)!.toString()} в секунду.`,
      b.powerGridRadius && `Питает здания в радиусе ${b.powerGridRadius} ${plural(b.powerGridRadius, 'клетки', 'клеток', 'клеток')}.`,
      b.storageBonus.length > 0 && `Добавляет вместимость склада: ${amounts(b.storageBonus)}.`,
    ];
    return [{ title: `Здание «${b.name}»`, prestige, text: lines.filter(Boolean).join('\n') }];
  });
}

/**
 * «Зачем нужен лёд» и «где взять стекло». Кусок — на каждую главу, где у ресурса появляются новые
 * здания: одним куском он назвал бы новичку здания, до которых ещё пять глав. Стройка — от дешёвых к
 * дорогим: первыми идут те, что у игрока уже есть или вот-вот будут.
 */
function resourceChunks(): KnowledgeChunk[] {
  const names = (links: ResourceLink[]) =>
    links.slice(0, 12).map((l) => `«${l.buildingName}»`).join(', ') + (links.length > 12 ? ' и другие' : '');
  return PRESTIGES.flatMap((prestige) => {
    const fresh = BUILDINGS_WITH_PROXIMITY.filter((b) => buildingPrestige(b.id) === prestige);
    return buildResourceReference({ buildings: fresh, baseCaps: {} })
      // Энергию тратит всё подряд: про неё отдельная статья.
      .filter((r) => r.id !== 'energy')
      .map((r) => ({
        title: `Ресурс «${r.label}»${prestige > 0 ? ': новые здания' : ''}`,
        prestige,
        text: [
          r.producedBy.length > 0 && `Где взять: ${names(r.producedBy)}.`,
          r.consumedBy.length > 0 && `Из него делают, его расходуют: ${names(r.consumedBy)}.`,
          r.usedInCostOf.length > 0 && `Нужен для постройки: ${names([...r.usedInCostOf].reverse())}.`,
        ].filter(Boolean).join('\n'),
      }));
  });
}

function technologyChunks(): KnowledgeChunk[] {
  return Object.values(TECHNOLOGIES).flatMap((tech) => {
    const prestige = PRESTIGES.find((p) => maxEraForPrestige(p) >= tech.era);
    if (prestige === undefined) return [];
    const list = (items: string[]) => items.map((x) => `«${x}»`).join(', ');
    const lines = [
      tech.description,
      `Стоит ${tech.cost} очков исследований.`,
      tech.prerequisites.length > 0 && `Сначала нужны: ${list(tech.prerequisites.map((id) => technologyLabel(id)))}.`,
      tech.unlocks.buildings?.length && `Открывает здания: ${list(tech.unlocks.buildings.map((id) => CATALOG.get(id)?.name ?? '').filter(Boolean))}.`,
    ];
    return [{ title: `Технология «${tech.name}»`, prestige, text: lines.filter(Boolean).join('\n') }];
  });
}

export function buildAiKnowledge(): AiKnowledge {
  return {
    steps: Object.fromEntries(
      SCENARIO.map((s) => [s.id, { title: plain(s.title), action: STEP_ACTIONS[s.id] ?? '', why: plain(s.why), where: plain(s.where ?? '') }]),
    ),
    chunks: [...articleChunks(), ...buildingChunks(), ...resourceChunks(), ...technologyChunks()],
  };
}
