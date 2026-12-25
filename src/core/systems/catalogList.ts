/**
 * РАСКЛАДКА КАТАЛОГА «СТРОИТЕЛЬСТВА» (bigplan 77): что в каком порядке и под каким заголовком.
 *
 * Список обещал «доступное — первым», а первыми стояли склады не по карману, шахты без единой свободной жилы и всё, что
 * на выбранную клетку не встаёт. Поиск «сталь» первым показывал не плавильню, а тех, кто сталь тратит. Здесь — чистые
 * правила; рисует `BuildPanel`.
 */
import type { Building, BuildPanelCategory, ResourceType } from '../gameTypes';
import { blueprintForBuilding } from '../constants/blueprints';
import type { BuildingCategory } from '../constants/buildCategories';
import { resourceLabel } from '../i18n/label';
import { compareLocks, type BuildingLock } from './buildCatalog';

export interface CatalogItem {
  building: Building;
  lock: BuildingLock | null;
  /** `elsewhere` — не на выбранную клетку, `nowhere` — свободных жил не осталось. */
  place: 'ok' | 'elsewhere' | 'nowhere';
  /** Хватало на него, когда список открыли. */
  affordable: boolean;
}

export interface CatalogSection {
  id: 'open' | 'elsewhere' | 'nowhere' | 'later' | 'name' | 'makes' | 'takes' | 'costs' | 'other';
  /** null — без заголовка. */
  title: string | null;
  buildings: Building[];
}

const plain = (text: string): string => text.toLowerCase().replace(/ё/g, 'е').trim();

const hits = (resource: string, q: string): boolean => plain(resourceLabel(resource)).includes(q) || resource.includes(q);
const mentions = (dict: Partial<Record<ResourceType, unknown>> | undefined, q: string): boolean =>
  Object.keys(dict ?? {}).some((resource) => hits(resource, q));

/** Подходит ли здание под запрос: «руда» находит и добытчик, и тех, кому она нужна. */
export function matchesQuery(b: Building, query: string): boolean {
  const q = plain(query);
  return (
    plain(b.name).includes(q) ||
    plain(b.description ?? '').includes(q) ||
    mentions(b.production, q) ||
    mentions(b.consumption, q) ||
    mentions(b.baseCost, q)
  );
}

/** «Поле», «расширить», «сектор» ищут не здание: поле растёт в «Ядре ИКАРа». */
export const isFieldQuery = (query: string): boolean =>
  /^(пол[еяю]( |$)|расшир|сектор|размер)/i.test(query.trim()) && !/склад/i.test(query);

const group = (id: CatalogSection['id'], title: string | null, items: readonly CatalogItem[]): CatalogSection => ({
  id,
  title,
  buildings: items.map((item) => item.building),
});
const filled = (sections: CatalogSection[]): CatalogSection[] => sections.filter((section) => section.buildings.length > 0);

/** Здание за своим чертежом — выбор игрока, а не «ещё рано»: оно в общем списке, после доступных. */
const waitsForPurchase = ({ building, lock }: CatalogItem): boolean =>
  lock?.kind === 'blueprint' && blueprintForBuilding(building.id) === lock.blueprint;

/** Кто открыт — раньше, за чертежом — после них, закрытые — в порядке, в каком откроются. Равные стоят, как пришли. */
function byReach(items: readonly CatalogItem[]): { ready: CatalogItem[]; forSale: CatalogItem[]; later: CatalogItem[] } {
  return {
    ready: items.filter((item) => !item.lock),
    forSale: items.filter((item) => item.lock && waitsForPurchase(item)),
    later: items.filter((item) => item.lock && !waitsForPurchase(item)).sort((a, b) => compareLocks(a.lock!, b.lock!)),
  };
}

/** Каталог без запроса: `pinned` — первыми, мимо остальных правил. `affordableFirst` — порядок по названию, а не выбранный игроком. */
export function browseSections(
  items: readonly CatalogItem[],
  { pinned = [], affordableFirst }: { pinned?: readonly Building[]; affordableFirst: boolean },
): CatalogSection[] {
  const { ready, forSale, later } = byReach(items.filter((item) => !pinned.includes(item.building)));
  const here = ready.filter((item) => item.place === 'ok');
  const first = affordableFirst ? here.filter((item) => item.affordable) : here;
  const rest = affordableFirst ? here.filter((item) => !item.affordable) : [];
  const open = group('open', null, [...first, ...rest, ...forSale]);
  return filled([
    { ...open, buildings: [...pinned, ...open.buildings] },
    group('elsewhere', 'На эту клетку не поставить', ready.filter((item) => item.place === 'elsewhere')),
    group('nowhere', 'Свободных жил нет', ready.filter((item) => item.place === 'nowhere')),
    group('later', 'Откроются позже', later),
  ]);
}

/**
 * Каталог по запросу. Назвали ресурс — сначала те, кто его делает, хоть и закрытые: за ними и пришли. Чем строка подошла,
 * говорит заголовок.
 */
export function searchSections(items: readonly CatalogItem[], query: string): CatalogSection[] {
  const q = plain(query);
  const found = items.filter((item) => matchesQuery(item.building, q));
  const named = new Set<string>();
  for (const { building: b } of found) {
    for (const dict of [b.production, b.consumption, b.baseCost]) {
      for (const resource of Object.keys(dict ?? {})) if (hits(resource, q)) named.add(resource);
    }
  }
  if (named.size === 0) return browseSections(found, { affordableFirst: true });

  const { ready, forSale, later } = byReach(found);
  // Внутри заголовка порядок тот же, что в списке: сначала то, что можно поставить сейчас.
  const rank = (item: CatalogItem) => (item.place !== 'ok' ? 2 : item.affordable ? 0 : 1);
  const rows = [...[...ready].sort((a, b) => rank(a) - rank(b)), ...forSale, ...later];
  const sectionOf = ({ building: b }: CatalogItem): CatalogSection['id'] => {
    if (mentions(b.production, q)) return 'makes';
    if (plain(b.name).includes(q)) return 'name';
    if (mentions(b.consumption, q)) return 'takes';
    return mentions(b.baseCost, q) ? 'costs' : 'other';
  };
  const of = (id: CatalogSection['id'], title: string) => group(id, title, rows.filter((item) => sectionOf(item) === id));
  const name = named.size === 1 ? ` «${resourceLabel([...named][0])}»` : '';
  return filled([
    of('name', 'По названию'),
    of('makes', `Делают${name}`),
    of('takes', 'Берут в работу'),
    of('costs', 'Нужно для постройки'),
    of('other', 'Упоминают'),
  ]);
}

/**
 * Какая вкладка горит. Здание из ссылки важнее вкладки, поиск идёт по всему каталогу. Вкладки, которой в этой главе нет
 * (пришла из сейва), как не было: открыто «Все».
 */
export function catalogTab(input: {
  searching: boolean;
  /** Раздел здания, за которым привела ссылка. */
  linked: BuildingCategory | undefined;
  wanted: BuildPanelCategory;
  tabs: readonly { id: BuildPanelCategory }[];
}): BuildPanelCategory {
  if (input.searching) return 'all';
  return input.linked ?? (input.tabs.some((tab) => tab.id === input.wanted) ? input.wanted : 'all');
}
