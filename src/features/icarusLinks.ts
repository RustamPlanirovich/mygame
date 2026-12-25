/**
 * РЕПЛИКА ИКАРА → МЕСТО В ИНТЕРФЕЙСЕ (просьба Rustam).
 *
 * ИКАР говорит о конкретных вещах — «Найдены чертежи корабля», «Подпрограмма „Архивариус“…
 * вкладка „Автоматика“», — а искать, где это, игроку приходилось самому. Теперь у реплики есть
 * ссылка: клик открывает раздел, о котором речь.
 *
 * Связь живёт здесь, а не в самих репликах (core/icarus/lines.ts): реплики — чистые данные
 * сценария и ничего не знают об оболочке интерфейса, а открывает раздел uiStore. Ключ — id реплики:
 * он же лежит в каждой записи лога (`icarus.log[].id`), поэтому ссылку получают и реплики из
 * старых сейвов, без новой секции сохранения.
 */

import type { BuildPanelCategory } from '../core/gameTypes';
import { CHAPTERS } from '../core/constants/chapters';
import { CHAPTER_SECTION_LABEL } from '../core/constants/sectionLabels';
import { followGoalLink } from './goalNavigation';
import { showBaseTile } from './mapNavigation';
import { platformOutOfFuel } from '../core/systems/platformFuel';
import { useGameStore } from './gameStore';
import { useUiStore, type IcarusTabId, type MarketTabId, type PanelSectionId, type PrestigeTabId } from './uiStore';

export type IcarusTarget =
  | {
      kind: 'section';
      section: PanelSectionId;
      buildCategory?: BuildPanelCategory;
      /** Здание, о котором реплика: каталог базы покажет его первой строкой (bigplan 77). */
      buildingId?: string;
      marketTab?: MarketTabId;
      prestigeTab?: PrestigeTabId;
    }
  | { kind: 'icarus'; tab: IcarusTabId }
  /** Клетка базы, о которой реплика: хранится в самой записи лога (bigplan 77). */
  | { kind: 'tile'; key: string }
  /** Форма каравана с топливом для той платформы, о которой речь (bigplan 77). */
  | { kind: 'fuel'; section: 'logistics' }
  /** Окно «Склад» поверх карты (bigplan 77). */
  | { kind: 'warehouse' };

export interface IcarusLink {
  /** Подпись кнопки: куда ведёт, двумя-тремя словами. */
  label: string;
  target: IcarusTarget;
}

const section = (
  label: string,
  id: PanelSectionId,
  extra: { buildCategory?: BuildPanelCategory; buildingId?: string; marketTab?: MarketTabId; prestigeTab?: PrestigeTabId } = {},
): IcarusLink => ({ label, target: { kind: 'section', section: id, ...extra } });

/** Реплики с фиксированным id. Реплики-настроение (flavor_*) и пролог ссылок не имеют — им некуда вести. */
const LINKS: Readonly<Record<string, IcarusLink>> = {
  prologue_8: section('Поставить генератор', 'build', { buildingId: 'generator_mk1' }),
  energy_starving: section('Поставить генератор', 'build', { buildingId: 'generator_mk1' }),
  energy_balance: section('Энергия и экология', 'power'),
  base_under_fire: section('Бой', 'combat'),
  wave_in_three_minutes: section('Поставить турель', 'build', { buildingId: 'turret_mk1' }),
  first_wave_incoming: section('Поставить турель', 'build', { buildingId: 'turret_mk1' }),
  first_wave_repelled: section('Бой', 'combat'),
  wave_unpowered: section('Энергия и экология', 'power'),
  wave_outmatched: section('Бой', 'combat'),
  threat_grows: section('Бой', 'combat'),
  // Обе реплики — про сам перезапуск, а не про магазин улучшений (bigplan 73).
  prestige_offer: section('Престиж', 'prestige', { prestigeTab: 'prestige' }),
  archive_exhausted: section('Престиж', 'prestige', { prestigeTab: 'prestige' }),
  proximity_rules: section('Строительство', 'build'),
  quests_ready: section('Забрать награды', 'quests'),
  research_points: section('Исследования', 'research'),
  // В «Складе» видно, что полно, что продать и где поставить место; каталог отвечал только на последнее (bigplan 77).
  storage_caps: { label: 'Склад', target: { kind: 'warehouse' } },
  archivist_hint: { label: 'Ядро ИКАРа → Автоматика', target: { kind: 'icarus', tab: 'automation' } },
  market_prices: section('Рынок', 'market', { marketTab: 'spot' }),
  contracts_hint: section('Контракты', 'market', { marketTab: 'contracts' }),
  culture_meaning: section('Культура', 'culture'),
  policies_slots: section('Политика', 'politics'),
  galaxies_differ: section('Галактики', 'galaxies'),
  // Планета выбирается на экране перезапуска — туда и ведёт реплика про другие планеты.
  maps_differ: section('Выбор планеты', 'prestige', { prestigeTab: 'prestige' }),
  ecology_low: section('Энергия и экология', 'power'),
  platform_out_of_fuel: { label: 'Отправить караван', target: { kind: 'fuel', section: 'logistics' } },
  fleet_roles: section('Флот', 'fleet'),
  megastructures_meaning: section('Мегаструктуры', 'megastructures'),
  // Сцена торговца (gameStore.updateNpcTrader): раздел появляется вместе с ней.
  trader_discovery: section('Торговец', 'trader'),
  trader_signal: section('Торговец', 'trader'),
  trader_offer: section('Торговец', 'trader'),
  trader_income: section('Торговец', 'trader'),
  trader_thanks: section('Торговец', 'trader'),
};

/** Id реплик со ссылкой по фиксированному ключу — для теста против настоящих реплик. */
export function linkedLineIds(): string[] {
  return Object.keys(LINKS);
}

/**
 * Куда ведёт реплика. `null` — никуда: говорить про место в интерфейсе ей не о чем.
 *
 * Реплики глав (`chapter_N`) выводятся из CHAPTERS, как и сами реплики: «Найдены чертежи
 * корабля» — строка шестой главы, и её раздел (флот) берётся оттуда же, а не вторым списком.
 */
export function icarusLineLink(lineId: string, tile?: string): IcarusLink | null {
  if (tile) return { label: 'Показать', target: { kind: 'tile', key: tile } };
  const fixed = LINKS[lineId];
  if (fixed) return fixed;

  // Уведомление о фрагменте архива: сам текст ждёт в журнале.
  if (lineId.startsWith('archive_notice_')) return section('Архив', 'archive');

  const chapterMatch = /^chapter_(\d+)$/.exec(lineId);
  if (chapterMatch) {
    const chapter = CHAPTERS.find((c) => c.number === Number(chapterMatch[1]));
    const first = chapter?.sections[0];
    const label = first ? CHAPTER_SECTION_LABEL[first] : undefined;
    if (first && label) return section(label, first);
    // Глава без раздела в списке подписей — ведём в постройку, если она открыла здания.
    if (chapter?.buildings?.length) return section('Строительство', 'build');
  }
  return null;
}

/** Выполнить переход. */
export function followIcarusLink(target: IcarusTarget): void {
  const ui = useUiStore.getState();
  if (target.kind === 'tile') {
    showBaseTile(target.key);
    return;
  }
  if (target.kind === 'warehouse') {
    ui.setWarehouseOpen(true);
    return;
  }
  if (target.kind === 'icarus') {
    ui.openIcarus(target.tab);
    return;
  }
  if (target.kind === 'fuel') {
    const dry = platformOutOfFuel(useGameStore.getState().galaxies.platforms);
    if (dry) ui.openCaravan(dry.platform.id, dry.fuel.map((f) => f.resource).join(','));
    else ui.open(target.section);
    return;
  }
  if (target.buildingId) {
    // Реплика — о базе: с платформы сначала вернёмся на неё, турели базы в каталоге платформы нет.
    followGoalLink({ target: { to: 'building', buildingId: target.buildingId } });
    return;
  }
  if (target.buildCategory) {
    ui.openCatalog(target.buildCategory);
    return;
  }
  if (target.marketTab) {
    ui.openMarket(target.marketTab);
    return;
  }
  if (target.prestigeTab) {
    ui.openPrestige(target.prestigeTab);
    return;
  }
  ui.open(target.section);
}
