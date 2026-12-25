/**
 * ЧТО МЕНЯЕТ ПРАВКА ИГРЫ — СЛОВАМИ (bigplan 77).
 *
 * «Сохранить для всех» отправляло правку всем игрокам без единого вопроса, а история и журнал писали только счётчик. Один
 * и тот же список «было → стало» теперь стоит в вопросе перед отправкой, в истории, в журнале и в полосе над игрой.
 * На сервере правку считает `server/config-changes.js`: названий он не знает, поэтому слова — здесь.
 */
import { depositLabel } from '../i18n/label';
import { TILE_SPECIALS, parseTileVisualKey, type TileVisual } from '../tiles/tileVisual';
import { getBaseBuildingCatalog } from './buildingTuning';
import { describeTuningKey, type TuningValue } from './tuning';
import { tuningNumberText } from './tuningText';

/** null — «как в коде»: такую правку не хранят. */
export interface ConfigChange {
  area: 'tuning' | 'tile';
  key: string;
  from: TuningValue | Partial<TileVisual> | null;
  to: TuningValue | Partial<TileVisual> | null;
}

export interface ConfigChanges {
  total: number;
  list: ConfigChange[];
}

export interface ConfigTables {
  entries: Readonly<Record<string, TileVisual>>;
  tuning: Readonly<Record<string, TuningValue>>;
}

export interface ChangeText {
  title: string;
  /** Где параметр живёт: у цены «Сборочного цеха» и цены «Фермы» подпись одна. */
  place: string;
  from: string;
  to: string;
  /** Число изменилось втрое или сильнее — чаще всего это лишний ноль. */
  strong: boolean;
}

const STRONG = 3;

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const diff = (area: ConfigChange['area'], before: Readonly<Record<string, unknown>>, after: Readonly<Record<string, unknown>>) =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => !same(before[key], after[key]))
    .map((key) => ({ area, key, from: before[key] ?? null, to: after[key] ?? null }) as ConfigChange);

/** Обе таблицы — только отличия от кода (`collectOverrides`, `collectTuningOverrides`). */
export function diffConfig(before: ConfigTables, after: ConfigTables): ConfigChange[] {
  return [...diff('tuning', before.tuning, after.tuning), ...diff('tile', before.entries, after.entries)];
}

/**
 * Мои правки поверх чужого сохранения: что я менял — остаётся моим, остальное берётся с сервера. Раньше сохранение второго
 * администратора молча стирало черновик первого.
 */
export function rebaseTable<T>(base: Readonly<Record<string, T>>, mine: Readonly<Record<string, T>>, remote: Readonly<Record<string, T>>): Record<string, T> {
  const out = { ...remote };
  for (const key of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    if (same(base[key], mine[key])) continue;
    if (key in mine) out[key] = mine[key];
    else delete out[key];
  }
  return out;
}

function tileTitle(key: string): string {
  const parsed = parseTileVisualKey(key);
  switch (parsed?.kind) {
    case 'building':
      return getBaseBuildingCatalog().find((b) => b.id === parsed.id)?.name ?? (parsed.id === 'base' ? 'База' : 'Здание не из каталога');
    case 'deposit':
      return depositLabel(parsed.id);
    case 'special':
      return TILE_SPECIALS.find((s) => s.id === parsed.id)?.label ?? 'Служебный значок';
    default:
      return parsed ? `Значок «${parsed.id}»` : 'Тайл';
  }
}

/** Вид тайла одной строкой: в превью, в вопросе перед сохранением и в журнале. */
export function describeTileVisual(visual: Partial<TileVisual>): string {
  const parts = [`размер ${visual.scale ?? 1}`];
  if (visual.offsetX || visual.offsetY) parts.push(`сдвиг ${visual.offsetX ?? 0} / ${visual.offsetY ?? 0}`);
  if (visual.opacity !== undefined && visual.opacity !== 1) parts.push(`прозрачность ${visual.opacity}`);
  if (visual.hidden) parts.push('скрыт');
  if (visual.color) parts.push(`цвет ${visual.color}`);
  parts.push(visual.art ? 'своя картинка' : visual.glyph ? 'другой значок' : 'штатный значок');
  return parts.join(', ');
}

const clip = (text: string): string => (text.length > 80 ? `${text.slice(0, 80)}…` : text);

const isStrong = (from: unknown, to: unknown): boolean => {
  if (typeof from !== 'number' || typeof to !== 'number' || from === to) return false;
  // Ноль — «выключено»: сильнее изменения не бывает.
  if (from === 0 || to === 0 || Math.sign(from) !== Math.sign(to)) return true;
  const ratio = Math.abs(to / from);
  return ratio >= STRONG || ratio <= 1 / STRONG;
};

export function describeChange(change: ConfigChange): ChangeText {
  if (change.area === 'tile') {
    const text = (v: ConfigChange['from']) => (v !== null && typeof v === 'object' ? describeTileVisual(v) : 'как в коде');
    return { title: tileTitle(change.key), place: 'Вид на карте', from: text(change.from), to: text(change.to), strong: false };
  }
  const param = describeTuningKey(change.key);
  const from = change.from ?? param?.default ?? null;
  const to = change.to ?? param?.default ?? null;
  const text = (v: ConfigChange['from']): string =>
    v === null ? 'как в коде' : typeof v === 'number' ? tuningNumberText(v) : `«${clip(String(v))}»`;
  return {
    // Параметра нет в этой сборке: его убрали из кода, а строка в журнале осталась.
    title: param?.label ?? `Параметр, которого больше нет (${change.key})`,
    place: [param?.group, param?.section].filter(Boolean).join(' › '),
    from: text(from),
    to: typeof to === 'number' && param?.unit ? `${text(to)} ${param.unit}` : text(to),
    strong: isStrong(from, to),
  };
}

/** «Мин. отсутствие для окна: 60 → 61 с, ещё 3». */
export function changesSummary(changes: ConfigChanges | null | undefined, shown = 2): string {
  if (!changes || changes.total === 0) return '';
  const named = changes.list.slice(0, shown).map((change) => {
    const t = describeChange(change);
    return `${t.title}: ${t.from} → ${t.to}`;
  });
  const rest = changes.total - named.length;
  return named.join('; ') + (rest > 0 ? `, ещё ${rest}` : '');
}
