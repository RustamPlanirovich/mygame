/**
 * ПОТОКИ НА КАРТЕ (Scens/17, §4.6).
 *
 * Тик на каждом шаге записывает фактические перевозки (`grid.activeTransports`): кто, кому,
 * что и сколько передал за этот шаг. Рисовать их как есть нельзя: потребитель тянет входы,
 * только когда его буфер опустился ниже пятисекундного запаса, поэтому перевозки идут рывками,
 * и стрелки мигали бы 20 раз в секунду. Здесь они копятся в скользящем окне, и на карту
 * попадает устойчивая картина: объём в секунду за последние несколько секунд.
 *
 * Модуль чистый: окно — обычный объект, который держит вызывающий (FactoryGrid), и тесты
 * проверяют арифметику без стора и без pixi.
 */

export interface TransportSample {
  from: { x: number; y: number };
  to: { x: number; y: number };
  resource: string;
  /** Сколько передано за шаг тика (строка Decimal или число). */
  amount: string | number;
}

export interface FlowEdge {
  fromKey: string;
  toKey: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  resource: string;
  /** Средний объём в секунду за окно. */
  perSecond: number;
}

/** Длина окна сглаживания, мс. Три секунды — дольше пятисекундного буфера потребителя не нужно. */
export const FLOW_WINDOW_MS = 3000;

interface WindowEntry {
  edge: Omit<FlowEdge, 'perSecond'>;
  /** Отсчёты: время и объём. Старше окна — выбрасываются. */
  samples: Array<{ at: number; amount: number }>;
}

export type FlowWindow = Map<string, WindowEntry>;

export function createFlowWindow(): FlowWindow {
  return new Map();
}

// Служебный ключ ребра, не подпись: в интерфейс не попадает.
const edgeKey = (fromKey: string, toKey: string, resourceId: string) => [fromKey, toKey, resourceId].join('|');

/** Добавить перевозки одного шага тика. */
export function recordTransports(window: FlowWindow, transports: readonly TransportSample[], at: number): void {
  for (const t of transports) {
    const amount = typeof t.amount === 'number' ? t.amount : Number(t.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const fromKey = `${t.from.x},${t.from.y}`;
    const toKey = `${t.to.x},${t.to.y}`;
    // Перевозка «сам себе» бывает у базы, отдающей в собственную клетку, — стрелки у неё нет.
    if (fromKey === toKey) continue;
    const key = edgeKey(fromKey, toKey, t.resource);
    let entry = window.get(key);
    if (!entry) {
      entry = { edge: { fromKey, toKey, from: t.from, to: t.to, resource: t.resource }, samples: [] };
      window.set(key, entry);
    }
    entry.samples.push({ at, amount });
  }
}

/**
 * Рёбра окна с объёмом в секунду. Старые отсчёты выбрасываются здесь же, и ребро без отсчётов
 * исчезает: снесённое здание не должно оставлять стрелку.
 */
export function flowEdges(window: FlowWindow, now: number, windowMs = FLOW_WINDOW_MS): FlowEdge[] {
  const out: FlowEdge[] = [];
  const cutoff = now - windowMs;
  for (const [key, entry] of window) {
    entry.samples = entry.samples.filter((s) => s.at > cutoff);
    if (entry.samples.length === 0) {
      window.delete(key);
      continue;
    }
    const total = entry.samples.reduce((sum, s) => sum + s.amount, 0);
    out.push({ ...entry.edge, perSecond: total / (windowMs / 1000) });
  }
  return out;
}

/** Прямоугольник на поле в тех же единицах, что и `center`. */
export interface FlowViewport {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Что нарисовать: перевозки, задевающие экран, самые крупные первыми, не больше `limit`.
 * `hidden` — сколько не поместилось: об этом говорит легенда, иначе игрок ищет завод без стрелки и
 * считает его сломанным (аудит 12.2026, п. 198).
 */
export function pickFlows(
  edges: readonly FlowEdge[],
  center: (x: number, y: number) => { px: number; py: number },
  view: FlowViewport,
  limit: number,
): { shown: FlowEdge[]; hidden: number } {
  const onScreen = edges.filter(({ from, to }) => {
    const a = center(from.x, from.y);
    const b = center(to.x, to.y);
    return (
      Math.max(a.px, b.px) >= view.left &&
      Math.min(a.px, b.px) <= view.right &&
      Math.max(a.py, b.py) >= view.top &&
      Math.min(a.py, b.py) <= view.bottom
    );
  });
  if (onScreen.length <= limit) return { shown: onScreen, hidden: 0 };
  onScreen.sort((a, b) => b.perSecond - a.perSecond);
  return { shown: onScreen.slice(0, limit), hidden: onScreen.length - limit };
}

/**
 * Толщина стрелки по объёму: логарифм, а не линия — объёмы на одной карте различаются на
 * порядки (руда против микросхем), и линейная шкала рисовала бы либо канаты, либо нитки.
 */
export function flowWidth(perSecond: number): number {
  if (!(perSecond > 0)) return 0;
  return Math.min(6, 1 + Math.log2(1 + perSecond));
}

/**
 * Дефицит на входе: у потребителя в локальном буфере меньше секунды работы по этому ресурсу.
 * Потребитель держит пятисекундный запас; опустился ниже секунды — источники не успевают.
 */
export function isInputStarved(buffered: number, perSecondNeed: number): boolean {
  if (!(perSecondNeed > 0)) return false;
  return !(buffered >= perSecondNeed);
}
