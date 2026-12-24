/**
 * КАТЕГОРИИ ПАНЕЛИ СТРОИТЕЛЬСТВА (Scens/17-Интерфейс-и-механики-2.0.md, §3.9).
 *
 * ЗАЧЕМ
 * Панель была одним списком на сотню зданий с тремя чекбоксами. Игрок, которому нужна
 * «ещё энергия», листал его целиком. Вкладки делят каталог по тому, ЧТО здание делает
 * для базы, — ровно по тому вопросу, с которым панель открывают.
 *
 * ПРАВИЛО — ПО ПАСПОРТУ ЗДАНИЯ, А НЕ ПО НАЗВАНИЮ
 * Категория выводится из данных: что здание производит, нужна ли ему жила, есть ли у него
 * боевой блок, во что оно добавляет ёмкость. Подстрока в имени врёт: «Квантовая
 * Лаборатория v2» производит квантовые компьютеры, то есть это завод, а не наука, а
 * «Щитовой Генератор» ничего не генерирует. Таблица-исключение здесь одна
 * (DEFENSE_WITHOUT_STATS) — для зданий, эффект которых в паспорт ещё не вынесен.
 *
 * Правила проверяются по порядку, первое совпавшее решает. Порядок не случаен: у майнера
 * есть и жила, и производство — он «добыча», а не «переработка»; у генератора есть и
 * производство энергии, и радиус сети — он «энергия», а не «склад».
 */

import type { Building, BuildPanelCategory, ResourceType } from '../gameTypes';
import { BUILDING_DEPOSIT_REQUIREMENT } from '../systems/deposits';
import { PLATFORM_RADAR_IDS } from '../systems/platformDefense';
import { RP_PER_SECOND } from '../production/currencyRates';
import { isCultureBuilding } from './cultureBuildings';
import { isBuildingChapterVisible, isSectionUnlocked } from './chapters';

/** Категория конкретного здания: «Все» — это вкладка, а не категория. */
export type BuildingCategory = Exclude<BuildPanelCategory, 'all'>;

/** Поля паспорта, по которым решается категория. Полное `Building` тоже подходит. */
export type BuildingPassport = Pick<
  Building,
  'id' | 'production' | 'productionMultipliers' | 'powerGridRadius' | 'logisticsRadius' | 'combat' | 'defense'
>;

/**
 * Вкладки в порядке показа: первой строкой — хозяйство, второй — остальное (bigplan 73). «Прочее» —
 * последней: туда попадает то, что не подошло никуда.
 */
export const BUILD_CATEGORY_TABS: readonly { id: BuildPanelCategory; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'energy', label: 'Энергия' },
  { id: 'mining', label: 'Добыча' },
  { id: 'processing', label: 'Переработка' },
  { id: 'storage', label: 'Склады' },
  { id: 'defense', label: 'Оборона' },
  { id: 'science', label: 'Наука' },
  { id: 'culture', label: 'Культура' },
  { id: 'other', label: 'Прочее' },
];

/**
 * Оборона без боевого блока в паспорте. Радар и бронепластины влияют на бой платформы
 * (core/systems/platformDefense.ts), но их эффект в `combat`/`defense` не описан — без этой
 * таблицы они ушли бы в «Прочее», хотя игрок ищет их рядом с турелями.
 */
const DEFENSE_WITHOUT_STATS: ReadonlySet<string> = new Set<string>([
  ...PLATFORM_RADAR_IDS,
  'armor_plating_mk1',
]);

/**
 * Культурные товары — группа «Искусство и ремёсла» (их открывает технология «Культурный
 * ренессанс»). Здание, которое делает только их, — культурное, а не очередной завод: его
 * продукция нужна музеям и театрам, а не цепочкам переработки.
 */
const CULTURE_GOODS: ReadonlySet<ResourceType> = new Set<ResourceType>([
  'artwork',
  'sculpture',
  'literature',
  'architecture',
  'fashion',
  'jewelry',
]);

const keysOf = (dict?: Partial<Record<ResourceType, unknown>>): ResourceType[] =>
  dict ? (Object.keys(dict) as ResourceType[]) : [];

/** В какую вкладку панели строительства попадает здание. Никогда не возвращает 'all'. */
export function buildingCategory(building: BuildingPassport): BuildingCategory {
  const outputs = keysOf(building.production);
  const capacity = keysOf(building.productionMultipliers);

  // Культурные здания (cultureBuildings.ts) живут отдельным каталогом со своими полями
  // (культура, счастье); в паспорте `Building` их эффект не виден, поэтому — по id.
  if (isCultureBuilding(building.id)) return 'culture';

  if (building.combat || building.defense || DEFENSE_WITHOUT_STATS.has(building.id)) return 'defense';

  // Очки исследований считаются по таблице ставок, а не по `production`: у лабораторий
  // производство пустое, и без этой проверки они ушли бы в «Прочее».
  if (RP_PER_SECOND[building.id] !== undefined) return 'science';

  // Нужна жила — добытчик, что бы он ни производил.
  if (BUILDING_DEPOSIT_REQUIREMENT[building.id]) return 'mining';

  const onlyEnergyOut = outputs.length > 0 && outputs.every((r) => r === 'energy');
  const onlyEnergyCap = capacity.length > 0 && capacity.every((r) => r === 'energy');
  // Генераторы, накопители и подстанции: всё, что меняет энергобаланс, а не склад.
  if (onlyEnergyOut) return 'energy';
  if (outputs.length === 0 && (onlyEnergyCap || (building.powerGridRadius ?? 0) > 0)) return 'energy';

  if (outputs.length === 0 && (capacity.length > 0 || (building.logisticsRadius ?? 0) > 0)) return 'storage';

  if (outputs.length > 0 && outputs.every((r) => CULTURE_GOODS.has(r))) return 'culture';

  // Всё, что превращает одно в другое (или производит без жилы, как переработчик мусора).
  if (outputs.length > 0) return 'processing';

  // Особые здания: ферма кредитов, ускоритель, охлаждение, политический центр.
  return 'other';
}

/**
 * Показывается ли здание в панели строительства в этой главе.
 *
 * Поверх главы (isBuildingChapterVisible) — раздел «Культура»: культурные здания приходят
 * вместе с ним (третья глава), а не раньше. Иначе вкладка «Культура» открылась бы в первом
 * забеге и предлагала строить здания для системы, которой ещё нет на экране.
 */
export function isBuildingPanelVisible(building: BuildingPassport, prestigeCount: number): boolean {
  if (!isBuildingChapterVisible(building.id, prestigeCount)) return false;
  if (buildingCategory(building) === 'culture' && !isSectionUnlocked('culture', prestigeCount)) return false;
  return true;
}
