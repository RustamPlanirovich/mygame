/**
 * ПОСТАВИТЬ ЗДАНИЕ — ОДНА ДОРОГА ДЛЯ КАРТЫ И КАТАЛОГА (bigplan 71, А5).
 *
 * Клик по карте спрашивал «вне энергосети, работать не будет — всё равно?», а клик по строке каталога при
 * выбранной клетке ставил молча. После «Отмены» клетка оставалась выбранной, и следующий щелчок по
 * каталогу строил на ней же — ровно то, от чего игрок отказался.
 *
 * Перестановка (bigplan 80) идёт той же дорогой: здание в руке, те же вопросы о клетке, — только ставят не новое, а
 * снятое с поля (`uiStore.moving`), и платят долю цены.
 */
import { checkBuildingPlacement, warnAboutVein } from '../utils/placementCheck';
import type { DepositType, GameState, GridCoord } from '../core/gameTypes';
import { storyPrestigeOf } from '../core/constants/chapters';
import { isSandboxMap } from '../core/constants/maps';
import { currentScenarioStep, isStepAnswered, type ScenarioStep } from '../core/constants/scenario';
import { hexDistance } from '../core/math/hexGeometry';
import { activeGridOf } from '../core/systems/activeGrid';
import { requiredDepositForBuilding } from '../core/systems/deposits';
import { plural } from '../core/i18n/plural';
import { cutOffByMove, moveBlock } from '../core/systems/moveBuilding';
import { veinUnder } from '../core/systems/placement';
import { isPanelFullscreen } from '../hooks/usePanelFullscreen';
import { moveRefusalAt, placementRefusalAt, useGameStore } from './gameStore';
import { useUiStore, type PanelSectionId } from './uiStore';

/**
 * Клетка, с которой переставляют здание в руке; null — ставят новое. Сверяем с рукой и полем: снести его могли и тем
 * временем, и тогда «переставить» значило бы построить даром.
 */
export function movingFrom(): GridCoord | null {
  const { moving } = useUiStore.getState();
  if (!moving) return null;
  const state = useGameStore.getState();
  const { grid } = activeGridOf(state);
  const same =
    grid.selectedBuildId === moving.buildingId &&
    grid.tiles[`${moving.x},${moving.y}`] === moving.buildingId &&
    (state.galaxies.activePlatformId ?? null) === moving.platformId;
  return same ? { x: moving.x, y: moving.y } : null;
}

/** Предупреждения для здания «в руке» на клетке активной сетки; null — ставить нечего. */
export function placementCheckAt(pos: GridCoord) {
  const state = useGameStore.getState();
  const { kind, grid } = activeGridOf(state);
  const building = state.buildings.find((b) => b.id === grid.selectedBuildId);
  if (!building) return null;
  const from = movingFrom();
  // Переезжающее самому себе не сосед и не источник тока.
  const { [from ? `${from.x},${from.y}` : '']: _moved, ...others } = grid.tiles;
  // На платформе энергопокрытие не проверяем: там своя сеть.
  const check = checkBuildingPlacement(pos.x, pos.y, building, state.buildings, from ? others : grid.tiles, kind === 'platform');
  const cutOff = from && kind === 'base' ? cutOffByMove(grid, state.buildings, from, pos) : 0;
  if (cutOff > 0) {
    if (!check.warnings.some((w) => w.level !== 'info')) check.quality = 'cutoff';
    check.warnings.push({
      level: 'warning',
      icon: '🔌',
      message: `${plural(cutOff, 'Без энергии останется', 'Без энергии останутся', 'Без энергии останется')} ${cutOff} ${plural(cutOff, 'здание', 'здания', 'зданий')}: сейчас ток ${plural(cutOff, 'ему', 'им', 'им')} даёт только эта станция.`,
    });
  }
  return { building, moving: from !== null, check: warnAboutVein(check, building.name, veinUnder(grid, pos, building.id)) };
}

/** Текущий шаг цели, если он ещё не выполнен: по нему видно, что закрыла его именно эта постройка. */
function openStep(state: GameState): ScenarioStep | null {
  if (isSandboxMap(state.maps?.currentMapId)) return null;
  const step = currentScenarioStep(storyPrestigeOf(state), state.scenario.completedIds);
  return step && !isStepAnswered(step, state) ? step : null;
}

/**
 * Поставить то, что в руке, и решить, что в ней останется (bigplan 77). Обычно — то же здание: серией ставят десять
 * плавилен. Но постройка, закрывшая шаг цели, руку освобождает: следующий шаг просит уже другое, и «выберите клетку с
 * рудой» ставило на руду второй генератор.
 */
function place(pos: GridCoord): void {
  const before = useGameStore.getState();
  const from = movingFrom();
  if (from) {
    if (before.moveBuilding(from, pos) !== null) return;
    dropBuilding();
    // Где оно теперь: рука пуста, а глаз ещё на прежнем месте.
    useUiStore.getState().showTile({ ...pos, building: true });
    return;
  }
  const step = openStep(before);
  const { kind, grid } = activeGridOf(before);
  const building = before.buildings.find((b) => b.id === grid.selectedBuildId);
  if (before.placeSelectedBuildAt(pos) !== null || !building) return;

  const { handReturn } = useUiStore.getState();
  if (handReturn && kind === 'base' && hexDistance(pos.x, pos.y, handReturn.x, handReturn.y) <= (building.powerGridRadius ?? 0)) {
    if (handReturn.from) takeToMove(handReturn.from);
    else takeBuilding(handReturn.buildingId);
    useUiStore.getState().showTile({ x: handReturn.x, y: handReturn.y });
    return;
  }
  // Шаг засчитается, когда здание достроят, а рука свободна уже теперь.
  if (step && isStepAnswered(step, useGameStore.getState())) dropBuilding();
}

/**
 * Поставить выбранное здание или сначала спросить. Окно — только когда есть о чём предупредить: строка
 * «бонус есть» — не повод для лишнего клика. Если здание всё равно не встанет, спрашивать не о чем —
 * пусть стор назовёт причину.
 */
export function requestPlacement(pos: GridCoord): void {
  const store = useGameStore.getState();
  const found = placementCheckAt(pos);
  const from = movingFrom();
  const mustAsk =
    found !== null &&
    found.check.warnings.some((w) => w.level !== 'info') &&
    (from ? moveRefusalAt(store, from, pos) : placementRefusalAt(store, pos, found.building)) === null;
  if (mustAsk) useUiStore.getState().setPendingPlacement({ ...pos });
  else place(pos);
}

export function confirmPlacement(): void {
  const pos = useUiStore.getState().pendingPlacement;
  useUiStore.getState().setPendingPlacement(null);
  if (pos) place(pos);
}

/**
 * «Взять» из каталога: здание в руке, дальше — нажатие на клетку. На телефоне каталог закрывает поле
 * целиком, поэтому уходит сам: где ставить, иначе не увидеть.
 */
export function takeBuilding(buildingId: string): void {
  const store = useGameStore.getState();
  // Выделенные клетки ждут своего действия, и нажатие по карте было бы сразу про два дела.
  useUiStore.getState().clearSelectedTiles();
  // «Рядом с «…»» относится к одной ссылке, а не к каждому генератору после неё.
  if (useUiStore.getState().mapHint?.beside) useUiStore.setState({ mapHint: null });
  useUiStore.getState().setHandReturn(null);
  useUiStore.getState().setMoving(null);
  store.selectBuild(buildingId);
  store.setHighlightedBuilding(buildingId);
  // Клетку отпускаем и до постройки: откажи стор — выбранная, она ждала бы нажатия, чтобы построить на ней же.
  store.selectTile(null);
  if (isPanelFullscreen()) useUiStore.getState().close();
}

/** «Переставить» из карточки здания: оно в руке, но стоит и работает, пока игрок не нажмёт новую клетку (bigplan 80). */
export function takeToMove(from: GridCoord): void {
  const state = useGameStore.getState();
  const { grid } = activeGridOf(state);
  const key = `${from.x},${from.y}`;
  const building = state.buildings.find((b) => b.id === grid.tiles[key]);
  const blocked = moveBlock(grid, key, building?.name ?? '');
  if (blocked || !building) {
    if (blocked) state.addNotification({ type: 'warning', title: 'Переставить нельзя', message: blocked });
    return;
  }
  takeBuilding(building.id);
  // Стор мог не дать здание в руку: на чужой сетке такому не место.
  if (activeGridOf(useGameStore.getState()).grid.selectedBuildId !== building.id) return;
  useUiStore.getState().setMoving({ buildingId: building.id, ...from, platformId: state.galaxies.activePlatformId ?? null });
  // Карточка описывала клетку, которую отпустили: на её месте встал бы список зданий.
  if (useUiStore.getState().section === 'inspector') useUiStore.getState().close();
}

/**
 * «Сначала поставить генератор» из окна «здесь работать не будет»: выбранное здание не забываем, а откладываем
 * (bigplan 77). Генератор достанет до его клетки — оно само вернётся в руку.
 */
export function takeGeneratorFirst(): void {
  const { pendingPlacement } = useUiStore.getState();
  const waiting = activeGridOf(useGameStore.getState()).grid.selectedBuildId;
  const from = movingFrom();
  cancelPlacement();
  takeBuilding('generator_mk1');
  if (pendingPlacement && waiting) {
    useUiStore.getState().setHandReturn({ ...pendingPlacement, buildingId: waiting, ...(from ? { from } : {}) });
  }
}

/** «Поставить» из каталога: на клетку, которую игрок уже выбрал. Здание остаётся в руке. */
export function placeFromCatalog(buildingId: string, pos: GridCoord): void {
  takeBuilding(buildingId);
  // Стор мог не дать это здание в руку (чужая сетка) — ставить тогда было бы прежнее.
  if (activeGridOf(useGameStore.getState()).grid.selectedBuildId === buildingId) requestPlacement(pos);
}

/** Отказ снимает и клетку: здание остаётся в руке, но место игрок выберет заново. */
export function cancelPlacement(): void {
  useUiStore.getState().setPendingPlacement(null);
  useGameStore.getState().selectTile(null);
}

/** Убрать здание из руки; false — рука и так пуста. */
export function dropBuilding(): boolean {
  const store = useGameStore.getState();
  if (useUiStore.getState().pendingPlacement) {
    cancelPlacement();
    return true;
  }
  if (!activeGridOf(store).grid.selectedBuildId) return false;
  useUiStore.getState().setHandReturn(null);
  useUiStore.getState().setMoving(null);
  store.selectBuild(null);
  store.setHighlightedBuilding(null);
  return true;
}

/** Разделы, ради которых здание из руки не убираем: каталог и меню, из которого ещё никуда не ушли. */
const HAND_STAYS: readonly PanelSectionId[] = ['build', 'menu'];

/**
 * Игрок открыл другой раздел — рука пустеет (bigplan 77): закрыв «Исследования», он касался карты и ставил третий
 * генератор, о котором уже не помнил.
 */
export function leaveHandFor(section: PanelSectionId | null): void {
  if (section === null || HAND_STAYS.includes(section)) return;
  // Карточка здания, нажатого на карте, — не уход: ряд продолжают. Список «Здания» открывают без клетки.
  if (section === 'inspector' && activeGridOf(useGameStore.getState()).grid.selected) return;
  emptyHand();
}

/** Рука своя у базы и у каждой платформы: взятое на поле, с которого ушли, ждало бы там возвращения (bigplan 77). */
export function emptyHand(): void {
  useUiStore.getState().setPendingPlacement(null);
  dropBuilding();
}

/** «Показать где» ведёт к жиле: в руке остаётся только её добытчик — любое другое здание встало бы на жилу. */
export function keepOnlyMinerOf(deposit: DepositType): void {
  const { selectedBuildId } = activeGridOf(useGameStore.getState()).grid;
  if (requiredDepositForBuilding(selectedBuildId) !== deposit) dropBuilding();
}
