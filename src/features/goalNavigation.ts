/**
 * ПЕРЕХОД ПО ССЫЛКЕ ЦЕЛИ (bigplan 73). Куда — решает core/systems/goalLinks.ts, здесь — открыть это:
 * связать партию (где клетка) и оболочку интерфейса (какая вкладка). Одна функция на карточку цели и
 * окно новой главы: раньше каждая открывала раздел по-своему, и из окна главы каталог вставал не туда.
 */
import type { BuildPanelCategory } from '../core/gameTypes';
import { cheapestUpgradeTile } from '../core/systems/upgradePlan';
import type { GoalLink } from '../core/systems/goalLinks';
import { openGlobalMarket } from './marketNavigation';
import { bringVeinIntoView, showBaseTile, showBuildingTile, showDepositTile } from './mapNavigation';
import { useGameStore } from './gameStore';
import { goToPlatform } from './platformNavigation';
import { useUiStore } from './uiStore';

const openCatalog = (buildingId: string | null, category: BuildPanelCategory | null = null): void =>
  useUiStore.getState().openCatalog(category, buildingId);

/** Выбрать стоящее здание и привести к нему карту: на компьютере рядом откроется оно само. */
export function openTile(key: string): void {
  const [x, y] = key.split(',').map(Number);
  // Здание в руке: нажатие на клетку читалось бы как «поставить сюда».
  useGameStore.getState().selectBuild(null);
  useGameStore.getState().selectTile({ x, y });
  useUiStore.getState().open('inspector');
  showBuildingTile(key, { keepPanel: true });
}

/**
 * `stayOnGrid` — ссылка про ту сетку, на которой игрок сейчас: «Электростанции» из карточки платформы уводили на базу, и
 * станция вставала там (bigplan 77). Клетки ищем только на базе, поэтому оставаться умеет лишь каталог.
 */
export function followGoalLink({ target, stayOnGrid = false }: Pick<GoalLink, 'target'> & { stayOnGrid?: boolean }): void {
  const ui = useUiStore.getState();
  // Цели — про базу: на платформе каталог другой, и турели базы в нём нет.
  const catalog = target.to === 'building' || target.to === 'catalog';
  const onMap = catalog || ['deposit', 'placed', 'upgrade', 'buildings'].includes(target.to);
  if (onMap && !(catalog && stayOnGrid) && useGameStore.getState().galaxies.activePlatformId) useGameStore.getState().setActivePlatform(null);
  const state = useGameStore.getState();

  switch (target.to) {
    case 'building':
      openCatalog(target.buildingId);
      if (target.near) bringVeinIntoView(target.near);
      return;
    case 'catalog':
      openCatalog(null, target.category);
      return;
    case 'deposit':
      // Шаг про руду показывает саму жилу, а не каталог (bigplan 71); добытчик в каталоге — первым.
      if (!showDepositTile(target.deposit, target.buildingId)) openCatalog(target.buildingId);
      return;
    case 'placed': {
      const key = Object.keys(state.grid.tiles).find((k) => state.grid.tiles[k] === target.buildingId);
      if (key) openTile(key);
      else openCatalog(target.buildingId);
      return;
    }
    case 'upgrade': {
      const key = cheapestUpgradeTile(state, target.level);
      if (key) openTile(key);
      else openCatalog(null, 'all');
      return;
    }
    case 'technology':
      ui.openTechnology(target.technologyId);
      return;
    case 'icarus':
      ui.openIcarus(target.tab);
      return;
    case 'warehouse':
      ui.setWarehouseOpen(true);
      return;
    case 'market':
      if (target.players) openGlobalMarket({ tab: target.players, resource: target.good });
      else ui.openMarket(target.tab, target.good, target.amount);
      return;
    case 'finance':
      ui.openFinance(target.tab);
      // После перехода: дорога назад помнит вкладку, с которой ушли.
      if (target.loans) ui.setLoansTab(target.loans);
      return;
    case 'analytics':
      ui.openAnalytics(target.tab);
      return;
    case 'guild':
      ui.openGuild(target.tab);
      return;
    case 'journal':
      ui.openJournal(target.tab);
      return;
    case 'window':
      ui.openWindow(target.window);
      return;
    case 'tile':
      showBaseTile(target.key);
      return;
    case 'prestige':
      ui.openPrestige(target.tab);
      return;
    case 'research':
      ui.openResearch(target.tab);
      return;
    case 'megastructures':
      ui.openMegastructures(target.tab);
      return;
    case 'caravan':
      ui.openCaravan(target.platformId, target.cargo);
      return;
    case 'platform':
      // Сообщение переживает платформу: погибшей на карте нет, остаётся запись о ней в разделе.
      if (state.galaxies.platforms.some((p) => p.id === target.platformId)) goToPlatform(target.platformId);
      else ui.open('platforms');
      return;
    case 'buildings':
      // Выбранная клетка подменила бы список карточкой здания.
      useGameStore.getState().selectTile(null);
      ui.openBuildings(target.filter);
      return;
    case 'ecology':
      ui.openEcology();
      return;
    case 'help':
      ui.openHelp({ entryId: target.article, itemId: target.item ?? null });
      return;
    case 'settings':
      ui.openSettings(target.tab);
      return;
    case 'section':
      ui.open(target.section);
  }
}
