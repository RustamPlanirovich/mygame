/**
 * СТРОКИ СПРАВОЧНИКА ДЛЯ ПОИСКА: название и короткий ответ под ним (bigplan 77).
 *
 * На «энергия» первой строкой стояло «делает Атомная Электростанция, Космическая Колония» — в третьей главе, где их ещё
 * нет, а Солнечная Панель и генератор под рукой. На «мусор» — «здания его не делают», хотя делает каждый завод. Теперь
 * сначала называется то, что открыто игроку, а отходы названы тем, что они есть.
 */
import type { Building } from '../../../core/gameTypes';
import { isBuildingPanelVisible } from '../../../core/constants/buildCategories';
import { maxEraForPrestige } from '../../../core/constants/chapters';
import { ERA_NAMES, TECHNOLOGIES } from '../../../core/constants/technologies';
import { resourceLabel } from '../../../core/i18n/label';
import { BASE_RESOURCE_MAX } from '../../../core/systems/baseStorage';
import { buildBuildingReference } from './buildingReference';
import { buildResourceReference, type ResourceFacts, type ResourceLink } from './resourceReference';
import type { CatalogItem } from './helpSearch';

export type CatalogRow = CatalogItem & { note: string };

/** Как ресурс зовут, когда не знают его имени в игре. */
const RESOURCE_ASKS: Partial<Record<string, string>> = {
  ore: 'железо железная металл',
  energy: 'электричество ток',
  ice: 'вода',
  carbon: 'уголь',
  waste: 'отходы грязь',
  glass: 'стекла',
  semiconductors: 'чипы микросхемы',
};

const NAMED = 2;

/** «Солнечная Панель, Аварийный Генератор и ещё 4»: сначала то, что игрок может поставить. */
function makers(links: readonly ResourceLink[], isOpen: (id: string) => boolean): string {
  // Внутри открытых — от слабых к сильным: слабое по карману раньше.
  const sorted = [...links].sort((a, b) => Number(isOpen(b.buildingId)) - Number(isOpen(a.buildingId)) || a.amount.cmp(b.amount));
  const rest = sorted.length - NAMED;
  return sorted.slice(0, NAMED).map((link) => link.buildingName).join(', ') + (rest > 0 ? ` и ещё ${rest}` : '');
}

export function resourceNote(facts: ResourceFacts, isOpen: (id: string) => boolean): string {
  if (facts.producedBy.length === 0) return 'Ресурс · здания его не делают: рынок, награды, экспедиции';
  if (facts.id === 'waste') return 'Отходы · побочный продукт почти каждого завода и шахты';
  if (facts.byproduct) return `Отходы · побочный продукт: ${makers(facts.producedBy, isOpen)}`;
  const later = facts.producedBy.every((link) => !isOpen(link.buildingId));
  return `Ресурс · ${later ? 'сделают в следующих главах' : 'делает'} ${makers(facts.producedBy, isOpen)}`;
}

/** Всё, что игрок может найти по имени в этой главе: здания и технологии будущих глав в игре пока не существуют. */
export function catalogRows(buildings: readonly Building[], prestige: number): CatalogRow[] {
  const visible = new Set(buildings.filter((b) => isBuildingPanelVisible(b, prestige)).map((b) => b.id));
  const isOpen = (id: string) => visible.has(id);
  const maxEra = maxEraForPrestige(prestige);

  const resources = buildResourceReference({ buildings, baseCaps: BASE_RESOURCE_MAX }).map((facts): CatalogRow => ({
    kind: 'resources',
    id: facts.id,
    name: facts.label,
    asks: RESOURCE_ASKS[facts.id],
    note: resourceNote(facts, isOpen),
  }));
  const facts = buildBuildingReference(buildings.filter((b) => isOpen(b.id))).map((b): CatalogRow => ({
    kind: 'buildings',
    id: b.id,
    name: b.name,
    note: b.production.length > 0
      ? `Здание · выпускает: ${b.production.map((rate) => resourceLabel(rate.resource)).join(', ')}`
      : b.culture
        ? `Здание · ${b.culture}`
        : 'Здание',
  }));
  const technologies = Object.values(TECHNOLOGIES)
    .filter((tech) => tech.era <= maxEra)
    .map((tech): CatalogRow => ({
      kind: 'technologies',
      id: tech.id,
      name: tech.name,
      note: `Технология${ERA_NAMES[tech.era] ? ` · ${ERA_NAMES[tech.era]}` : ''}`,
    }));
  return [...resources, ...facts, ...technologies];
}
