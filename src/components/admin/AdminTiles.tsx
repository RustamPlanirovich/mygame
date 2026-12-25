/**
 * РЕДАКТОР ИГРЫ: ТАЙЛЫ, ЗДАНИЯ, ЦВЕТА, БАЛАНС, ТЕКСТЫ.
 *
 * Вырос из редактора тайлов карты. Всё, что тут правится, — одна конфигурация на сервере
 * (server/tile-visuals.js): внешний вид клеток и иконок плюс параметры игры (core/tuning) —
 * числа баланса, цвета палитры, подписи, характеристики зданий. Одна кнопка сохранения и одна
 * история: «вернуть как было вчера» возвращает мир целиком, а не половину.
 *
 * ТАЙЛЫ.
 * ЗАЧЕМ. Как выглядит клетка — картинка, размер, сдвиг, прозрачность — было зашито в код
 * рендера. Подвинуть иконку или подставить арт художника можно было только правкой исходников
 * и деплоем. Здесь это делается мышью, а сохранение становится ЗНАЧЕНИЕМ ПО УМОЛЧАНИЮ ДЛЯ
 * ВСЕХ игроков: сервер рассылает правку по SSE, и открытые вкладки перерисовываются сами.
 *
 * ПОЧЕМУ ПРЕВЬЮ РИСУЕТСЯ СРЕДСТВАМИ DOM, А НЕ PIXI. Второй канвас в модалке означал бы вторую
 * копию логики отрисовки, которая неизбежно разъедется с настоящей. Здесь повторяется ровно
 * одна формула из FactoryGrid (вписать по узкой стороне, сдвинуть от центра клетки), а сам
 * рисунок берётся из ТОГО ЖЕ загрузчика (tileArt.ts) и с теми же настройками — иначе превью
 * показывало бы не то, что окажется на карте.
 *
 * ПОЧЕМУ ПРАВКА СРАЗУ УХОДИТ В ЧЕРНОВИК СТОРА. Чтобы посмотреть тайл на настоящей карте,
 * достаточно закрыть панель: черновик виден только этому администратору и не уходит на
 * сервер до кнопки «Сохранить для всех». С параметрами так же: сдвинул ползунок интервала
 * волн или цвет палитры — игра в этой вкладке уже живёт по нему.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Check,
  ChevronDown,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileUp,
  FolderOpen,
  Image as ImageIcon,
  Pencil,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { Alert, Badge, EmptyState, Field, Panel, Tabs, type TabItem } from '../ui';
import { EMOJI_GLYPH, GLYPH_ALIASES, GLYPH_PATHS, GameIcon, NAMED_GLYPH } from '../ui/icons';
import { DEPOSIT_EMOJI, getBuildingEmoji } from '../../core/constants/buildingEmoji';
import { depositLabel } from '../../core/i18n/label';
import { useGameStore } from '../../features/gameStore';
import { useAdminWindow } from '../../features/adminWindow';
import { useTileVisualStore } from '../../features/tileVisualStore';
import {
  TILE_SPECIALS,
  TILE_VISUAL_LIMITS,
  collectOverrides,
  defaultScale,
  defaultTileVisual,
  isDefaultVisual,
  normalizeTileVisual,
  parseTileVisualKey,
  resolveTileVisual,
  tileVisualKey,
  type TileVisual,
  type TileVisualKind,
} from '../../core/tiles/tileVisual';
import {
  collectTuningOverrides,
  describeTuningKey,
  getTuningRegistryVersion,
  isDefaultTuningValue,
  listTuningParams,
  normalizeTuningTable,
  type TuningKind,
  type TuningValue,
} from '../../core/tuning/tuning';
import { getBaseBuildingCatalog, parseBuildingTuningKey } from '../../core/tuning/buildingTuning';
import { matchesWords, searchParams, searchWords } from '../../core/tuning/paramSearch';
import { TuningParamBrowser, type FoundElsewhere } from './gameEditor/TuningParamBrowser';
import { BuildingTuningEditor } from './gameEditor/BuildingTuningEditor';
import { ColorPreview } from './gameEditor/ColorPreview';
import { getTileArt, loadTileArt, tileArtDataUrl } from '../game/tileArt';
import { TERRAIN_ART_OPTS, TERRAIN_URL, hexTerrainDataUrl, terrainArtFrame } from '../game/terrainTexture';
import { hexPolygonPoints } from '../../core/math/hexLayout';
import {
  createTilePreset,
  deleteTilePreset,
  fetchTileAssets,
  fetchTilePreset,
  fetchTilePresets,
  renameTilePreset,
  uploadTileAsset,
  TileApiError,
  type TileAsset,
  type TilePreset,
} from '../../utils/tileVisualApi';
import type { AdminRole } from '../../utils/adminApi';
import { UI_BACKGROUND_IMAGE, isInterfaceTuningKey } from '../../core/tuning/interfaceParams';
import { InterfaceEditor } from './gameEditor/InterfaceEditor';
import { ColorInput } from './gameEditor/TuningFields';
import { ChangesList, ConfirmChanges } from './gameEditor/ChangesList';
import { changesSummary, describeTileVisual, diffConfig, type ConfigChanges, type ConfigTables } from '../../core/tuning/configChanges';
import { askConfirm } from '../../features/confirmStore';
import { formatFull, formatWhen } from '../../utils/adminFormat';
import { useEscape } from './useEscape';

/**
 * Клетка превью — высота соты (та же единица, что у карты: HEX_HEIGHT). Крупнее игровой (~48),
 * иначе не видно, что именно двигаешь.
 */
const PREVIEW_CELL = 92;
/** Радиус соты превью: высота соты — √3·R. */
const PREVIEW_R = PREVIEW_CELL / Math.sqrt(3);
/** Зазор между сотами превью, как и на карте: плитка чуть меньше соты. */
const PREVIEW_TILE_K = 1 - 2 / PREVIEW_CELL;

/*
 * Центр и шесть соседей — так видно, как тайл ложится на соседей. Раньше это была сетка 3×3
 * квадратов; квадратных карт больше нет (bigplan 50). Порядок — по возрастанию y: плитки и
 * рисунки нижних сот ложатся поверх верхних, как на карте (см. terrainTexture.ts).
 */
const PREVIEW_CELLS: ReadonlyArray<{ dx: number; dy: number }> = [
  { dx: 0, dy: -PREVIEW_CELL },
  { dx: -1.5 * PREVIEW_R, dy: -PREVIEW_CELL / 2 },
  { dx: 1.5 * PREVIEW_R, dy: -PREVIEW_CELL / 2 },
  { dx: 0, dy: 0 },
  { dx: -1.5 * PREVIEW_R, dy: PREVIEW_CELL / 2 },
  { dx: 1.5 * PREVIEW_R, dy: PREVIEW_CELL / 2 },
  { dx: 0, dy: PREVIEW_CELL },
];
/** Габарит соцветия: пять радиусов в ширину, три высоты соты в высоту. */
const PREVIEW_W = 5 * PREVIEW_R;
const PREVIEW_H = 3 * PREVIEW_CELL;

interface TileEntry {
  key: string;
  kind: TileVisualKind;
  title: string;
  glyph: string;
}

/**
 * Каталог зданий «как в коде». Берём базовый (без правок названий), а пока gameStore его не
 * передал — то, что лежит в сторе: список обязан быть полным с первого открытия.
 */
function useBuildingCatalog() {
  const storeBuildings = useGameStore((s) => s.buildings);
  return useMemo(() => {
    const base = getBaseBuildingCatalog();
    return base.length > 0 ? base : storeBuildings;
  }, [storeBuildings]);
}

function useCatalog(visuals: Readonly<Record<string, TileVisual>>): TileEntry[] {
  const buildings = useBuildingCatalog();
  // Ключи правок нужны только списком: пересобирать каталог на каждый сдвиг ползунка незачем.
  const visualKeys = Object.keys(visuals).join('|');
  return useMemo(() => {
    const deposits: TileEntry[] = Object.keys(DEPOSIT_EMOJI).map((id) => ({
      key: tileVisualKey('deposit', id),
      kind: 'deposit',
      title: depositLabel(id),
      glyph: DEPOSIT_EMOJI[id],
    }));

    /*
     * Здания — из КАТАЛОГА ИГРЫ, тем же списком, что показывает витрина карты. Раньше список
     * строился по таблице эмодзи BUILDING_EMOJI, и тридцати зданиям без своего эмодзи
     * (культура, оборона, политцентр) в редакторе просто не было места, хотя на карте и на
     * витрине они есть. Значок — тот, что реально рисует карта (getBuildingEmoji с запасным 🏗️).
     */
    const known = new Set<string>();
    const buildingEntries: TileEntry[] = buildings
      // База — служебный тайл: её рисует отдельная ветка рендера, и ключ у неё свой.
      .filter((b) => b.id !== 'base')
      .map((b) => {
        known.add(b.id);
        return {
          key: tileVisualKey('building', b.id),
          kind: 'building' as const,
          // Название — из каталога зданий, а не id: сырой id в интерфейсе запрещён.
          title: b.name,
          glyph: getBuildingEmoji(b.id),
        };
      });
    /*
     * Правка здания, которого в каталоге этой сборки нет (переименовали id), остаётся в списке
     * с пометкой: иначе её нельзя было бы ни увидеть, ни сбросить, и она жила бы в базе вечно.
     */
    for (const key of visualKeys ? visualKeys.split('|') : []) {
      const parsed = parseTileVisualKey(key);
      if (parsed?.kind !== 'building' || parsed.id === 'base' || known.has(parsed.id)) continue;
      buildingEntries.push({
        key,
        kind: 'building',
        title: 'Здание не из каталога (устаревшая правка)',
        glyph: getBuildingEmoji(parsed.id),
      });
    }

    const specials: TileEntry[] = TILE_SPECIALS.map((s) => ({
      key: tileVisualKey('special', s.id),
      kind: 'special',
      title: s.label,
      glyph: s.glyph,
    }));

    return [...deposits, ...buildingEntries, ...specials, ...UI_ICON_ENTRIES];
  }, [buildings, visualKeys]);
}

/** Файл → data URL для ручки загрузки ассетов. */
function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Не удалось прочитать файл.'));
    reader.readAsDataURL(file);
  });
}

/** Верхние вкладки редактора. */
type EditorMode = 'tiles' | 'buildings' | 'colors' | 'interface' | 'balance' | 'texts' | 'history';

/** Формат файла экспорта: чтобы импорт не принял за конфигурацию случайный JSON. */
const EXPORT_FORMAT = 'yggdrasil-game-config';

/** Сколько правок параметров приходится на вкладку. */
function countTuning(table: Readonly<Record<string, TuningValue>>) {
  const counts = { buildings: 0, colors: 0, interface: 0, balance: 0, texts: 0 };
  for (const key of Object.keys(table)) {
    if (parseBuildingTuningKey(key)) {
      counts.buildings += 1;
      continue;
    }
    // Раньше считались только ui.background.*, и правка стиля попадала в счётчик «Текстов».
    if (isInterfaceTuningKey(key)) {
      counts.interface += 1;
      continue;
    }
    const kind = describeTuningKey(key)?.kind;
    if (kind === 'color') counts.colors += 1;
    else if (kind === 'text' || kind === 'longtext') counts.texts += 1;
    else counts.balance += 1;
  }
  return counts;
}

/**
 * Иконки интерфейса — всё, что компоненты передают в GameIcon: эмодзи из данных игры,
 * смысловые имена («market», «research») и имена значков набора («grid_view», «bolt»).
 *
 * Список собирается из самих таблиц набора, а не пишется руками: иначе он разошёлся бы с
 * реальностью на первой же новой иконке. Считается один раз на модуль — таблицы статические.
 */
const UI_ICON_ENTRIES: TileEntry[] = (() => {
  const seen = new Set<string>();
  const out: TileEntry[] = [];
  const push = (id: string, group: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push({
      key: tileVisualKey('icon', id),
      kind: 'icon',
      title: `${id} · ${group}`,
      glyph: id,
    });
  };
  for (const emoji of Object.keys(EMOJI_GLYPH)) push(emoji, 'эмодзи данных');
  for (const name of Object.keys(NAMED_GLYPH)) push(name, 'смысловое имя');
  for (const name of Object.keys(GLYPH_ALIASES)) push(name, 'алиас набора');
  for (const name of Object.keys(GLYPH_PATHS)) push(name, 'значок набора');
  return out;
})();

/** Какие виды параметров показывает каждая вкладка. Константы — чтобы не пересоздавать массив. */
const COLOR_KINDS = ['color'] as const;
const NUMBER_KINDS = ['number', 'int'] as const;
const TEXT_KINDS = ['text', 'longtext'] as const;

/** Имена значков для выпадающего списка «другой значок». */
const GLYPH_NAMES: string[] = Object.keys(GLYPH_PATHS).sort();

/**
 * Размер и положение рисунка в превью — та же формула, что и в FactoryGrid: у картинки
 * единица размера — холст художника (калиброванный по плитке грунта), у значка — клетка.
 * `left`/`top` — от центра соты.
 */
function layoutIcon(visual: TileVisual, aspect: number | null) {
  const width = aspect
    ? (PREVIEW_CELL / terrainArtFrame()) * visual.scale
    : PREVIEW_CELL * visual.scale;
  const height = aspect ? width * aspect : width;
  return {
    width,
    height,
    left: visual.offsetX * PREVIEW_CELL - width / 2,
    top: visual.offsetY * PREVIEW_CELL - height / 2,
  };
}

/** Почему кнопки сохранения выключены. */
const NOT_READY_HINT = 'Сначала должна загрузиться действующая конфигурация: сохранение заменяет её целиком';

/** Строка `points` для SVG. */
function svgHex(cx: number, cy: number, radius: number): string {
  const flat = hexPolygonPoints(cx, cy, radius);
  const pairs: string[] = [];
  for (let i = 0; i < flat.length; i += 2) pairs.push(`${flat[i]},${flat[i + 1]}`);
  return pairs.join(' ');
}

export function AdminTiles({
  viewerRole,
  onPreviewOnMap,
}: {
  viewerRole: AdminRole;
  /** Открыть витрину карты (bigplan 47): все здания и жилы во всех состояниях. */
  onPreviewOnMap?: () => void;
}) {
  const entries = useTileVisualStore((s) => s.entries);
  const savedTuning = useTileVisualStore((s) => s.tuning);
  const status = useTileVisualStore((s) => s.status);
  const version = useTileVisualStore((s) => s.version);
  const appliedPresetId = useTileVisualStore((s) => s.appliedPresetId);
  const setDraft = useTileVisualStore((s) => s.setDraft);
  const setTuningDraft = useTileVisualStore((s) => s.setTuningDraft);
  const clearDraft = useTileVisualStore((s) => s.clearDraft);
  const save = useTileVisualStore((s) => s.save);
  const reload = useTileVisualStore((s) => s.reload);

  /*
   * Рабочие наборы берутся из черновика стора, если он есть: панель закрыли посмотреть карту
   * и открыли снова — правки должны остаться на месте, а не молча откатиться к сохранённому.
   */
  const [working, setWorking] = useState<Record<string, TileVisual>>(
    () => useTileVisualStore.getState().draft ?? entries,
  );
  const [workingTuning, setWorkingTuning] = useState<Record<string, TuningValue>>(
    () => useTileVisualStore.getState().tuningDraft ?? savedTuning,
  );
  // Раздел чисел, на который привели с другого экрана («ИИ и персонажи» → «Персонажи сети»).
  const [initialGroup] = useState(() => useAdminWindow.getState().editorGroup);
  const [mode, setMode] = useState<EditorMode>(initialGroup === null ? 'tiles' : 'balance');
  const [search, setSearch] = useState('');
  useEffect(() => useAdminWindow.setState({ editorGroup: null }), []);

  const catalog = useCatalog(working);
  const buildingCatalog = useBuildingCatalog();

  const [selectedKey, setSelectedKey] = useState<string>(catalog[0]?.key ?? '');
  const [kindTab, setKindTab] = useState<TileVisualKind>('deposit');
  const [query, setQuery] = useState('');
  const [assets, setAssets] = useState<TileAsset[]>([]);
  const [presets, setPresets] = useState<TilePreset[]>([]);
  /** Название, под которым уйдёт ближайшее сохранение. Пусто — снимок по дате. */
  const [saveName, setSaveName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  /** Что уйдёт игрокам после ответа «Разослать всем»; `presetId` — возврат набора из истории. */
  const [toSend, setToSend] = useState<(ConfigTables & { changes: ConfigChanges; presetId?: number }) | null>(null);
  /** Что действовало до последней отправки — для «Отменить». */
  const [undo, setUndo] = useState<(ConfigTables & { presetId?: number }) | null>(null);
  /** Растёт, когда доехала очередная картинка: превью пересобирается по нему. */
  const [artTick, setArtTick] = useState(0);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  const isAdmin = viewerRole === 'admin';

  // Черновик редактора живёт в сторе — карта под панелью показывает его сразу.
  useEffect(() => {
    setDraft(working);
  }, [working, setDraft]);

  // То же для параметров: игра в этой вкладке сразу живёт по черновику.
  useEffect(() => {
    setTuningDraft(workingTuning);
  }, [workingTuning, setTuningDraft]);

  // Конфигурация с сервера могла приехать позже, чем открылась вкладка.
  useEffect(() => {
    void useTileVisualStore.getState().ensureLoaded();
  }, []);

  /*
   * Правка другого администратора (или первая загрузка) — берём её за основу, свои остаются поверх. Первый прогон
   * пропускаем: на монтировании рабочий набор уже взят из черновика, и эффект перетёр бы его
   * сохранённым.
   */
  const seenEntries = useRef(entries);
  useEffect(() => {
    if (seenEntries.current === entries) return;
    seenEntries.current = entries;
    setWorking(useTileVisualStore.getState().draft ?? entries);
  }, [entries]);
  const seenTuning = useRef(savedTuning);
  useEffect(() => {
    if (seenTuning.current === savedTuning) return;
    seenTuning.current = savedTuning;
    setWorkingTuning(useTileVisualStore.getState().tuningDraft ?? savedTuning);
  }, [savedTuning]);

  useEffect(() => {
    if (!isAdmin) return;
    fetchTileAssets()
      .then(setAssets)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [isAdmin]);

  const reloadPresets = useCallback(() => {
    if (!isAdmin) return;
    fetchTilePresets()
      .then((r) => setPresets(r.presets))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [isAdmin]);

  // Список перечитываем и после сохранения: версия конфигурации меняется — значит в истории
  // появилась новая строка (или применилась старая).
  useEffect(() => {
    reloadPresets();
  }, [reloadPresets, version]);

  /**
   * Картинки превью грузим тем же загрузчиком, что и карта: арт — целиком, с прозрачными
   * полями, грунт — обрезанным. Иначе превью показывало бы не то, что окажется на карте.
   */
  useEffect(() => {
    const urls = new Set<string>();
    for (const visual of Object.values(working)) if (visual.art) urls.add(visual.art);
    for (const asset of assets) urls.add(asset.url);
    let alive = true;
    const bump = () => {
      if (alive) setArtTick((t) => t + 1);
    };
    if (!getTileArt(TERRAIN_URL, TERRAIN_ART_OPTS)) void loadTileArt(TERRAIN_URL, TERRAIN_ART_OPTS).then(bump);
    for (const url of urls) {
      if (getTileArt(url)) continue;
      void loadTileArt(url).then(bump);
    }
    return () => {
      alive = false;
    };
  }, [working, assets]);

  const selected = catalog.find((t) => t.key === selectedKey) ?? catalog[0];
  const visual = selected ? resolveTileVisual(selected.key, working) : null;

  const changedKeys = useMemo(() => new Set(Object.keys(collectOverrides(working))), [working]);
  const tuningOverrides = useMemo(() => collectTuningOverrides(workingTuning), [workingTuning]);
  const tuningCounts = useMemo(() => countTuning(tuningOverrides), [tuningOverrides]);
  /** Что здесь отличается от действующего у игроков. */
  const mine = useMemo(
    () => diffConfig({ entries, tuning: collectTuningOverrides(savedTuning) }, { entries: collectOverrides(working), tuning: tuningOverrides }),
    [working, entries, tuningOverrides, savedTuning],
  );
  const dirty = mine.length > 0;

  // Реестр параметров наполняется при загрузке модулей; версия — чтобы увидеть поздние объявления.
  const registryVersion = getTuningRegistryVersion();
  const tuningParams = useMemo(() => listTuningParams(), [registryVersion]);
  // Параметры вкладки «Интерфейс» в общих «Цветах», «Балансе» и «Текстах» дублировались бы
  // голыми полями без превью — там их нет.
  const generalParams = useMemo(() => tuningParams.filter((p) => !isInterfaceTuningKey(p.key)), [tuningParams]);

  /** Правка одного параметра. null или значение по умолчанию — правка удаляется. */
  const setTuning = useCallback((key: string, value: TuningValue | null) => {
    setSaved(false);
    setWorkingTuning((prev) => {
      const param = describeTuningKey(key);
      const copy = { ...prev };
      if (value === null || (param && isDefaultTuningValue(param, value))) delete copy[key];
      else copy[key] = value;
      return copy;
    });
  }, []);

  const resetTuningKeys = useCallback((keys: string[]) => {
    setSaved(false);
    setWorkingTuning((prev) => {
      const copy = { ...prev };
      for (const key of keys) delete copy[key];
      return copy;
    });
  }, []);

  const patch = useCallback(
    (change: Partial<TileVisual>) => {
      if (!selected) return;
      setSaved(false);
      setWorking((prev) => {
        const current = resolveTileVisual(selected.key, prev);
        const next = { ...current, ...change };
        const copy = { ...prev };
        // Значение по умолчанию не храним: пустая запись в базе — это будущий сюрприз,
        // когда значение по умолчанию в коде изменится, а «правка» его молча перебьёт.
        if (isDefaultVisual(selected.key, next)) delete copy[selected.key];
        else copy[selected.key] = next;
        return copy;
      });
    },
    [selected],
  );

  /**
   * Смена картинки тайла. Вместе с ней возвращается штатный размер: у картинки и у значка
   * единицы разные (холст художника против доли клетки), и перенос числа между ними давал
   * рисунок вдвое мельче нужного — ровно то, из-за чего арт приходилось калибровать руками.
   */
  const changeArt = useCallback(
    (next: string | null) => {
      if (!selected) return;
      setSaved(false);
      setWorking((prev) => {
        const current = resolveTileVisual(selected.key, prev);
        if (current.art === next) return prev;
        const flipped = (current.art === null) !== (next === null);
        const value: TileVisual = {
          ...current,
          art: next,
          scale: flipped ? defaultScale(selected.key, next !== null) : current.scale,
        };
        const copy = { ...prev };
        if (isDefaultVisual(selected.key, value)) delete copy[selected.key];
        else copy[selected.key] = value;
        return copy;
      });
    },
    [selected],
  );

  const resetTile = useCallback(() => {
    if (!selected) return;
    setSaved(false);
    setWorking((prev) => {
      const copy = { ...prev };
      delete copy[selected.key];
      return copy;
    });
  }, [selected]);

  const onUpload = useCallback(
    async (file: File) => {
      setBusy(true);
      setError(null);
      try {
        const asset = await uploadTileAsset(file.name, await readFileAsDataUrl(file));
        setAssets((prev) => [...prev.filter((a) => a.url !== asset.url), asset]);
        changeArt(asset.url);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [changeArt],
  );

  const onBackgroundUpload = useCallback(
    async (file: File) => {
      setBusy(true);
      setError(null);
      try {
        // Фон — такой же ассет, как картинка тайла: та же ручка загрузки и тот же список файлов.
        const asset = await uploadTileAsset(file.name, await readFileAsDataUrl(file));
        setAssets((prev) => [...prev.filter((a) => a.url !== asset.url), asset]);
        setTuning(UI_BACKGROUND_IMAGE.key, asset.url);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [setTuning],
  );

  /*
   * Сохранять можно только поверх загруженной конфигурации (аудит 12.2026, п. 123): запись
   * заменяет её целиком, и с пустым набором в руках одна правка стирала все остальные.
   */
  const ready = status === 'ready';
  const onSave = () =>
    setToSend({ entries: collectOverrides(working), tuning: tuningOverrides, changes: { total: mine.length, list: mine } });

  /** Ответили «Разослать всем»: правка уходит игрокам, а действовавшее до неё остаётся под рукой. */
  const send = async (next: ConfigTables & { presetId?: number; isUndo?: boolean }) => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    const before = { entries, tuning: collectTuningOverrides(savedTuning), presetId: appliedPresetId ?? undefined };
    try {
      await save(next.entries, next.tuning, {
        presetId: next.presetId,
        label: next.presetId === undefined ? saveName.trim() || undefined : undefined,
      });
      setSaveName('');
      // Отменённая отправка второй раз не отменяется: иначе кнопка переключала бы игрокам баланс туда-сюда.
      setUndo(next.isUndo ? null : before);
      setSaved(true);
    } catch (e) {
      setError(
        e instanceof TileApiError && e.code === 'CONFIG_OUTDATED'
          ? 'Пока вы правили, настройки сохранил другой администратор. Ваши правки целы и лежат поверх его — проверьте и сохраните ещё раз.'
          : e instanceof Error ? e.message : String(e),
      );
    } finally {
      setBusy(false);
      setToSend(null);
    }
  };

  const discard = async () => {
    const agreed = await askConfirm({
      title: `Отменить правки: ${mine.length}`,
      message: 'Всё, что вы изменили и не сохранили, пропадёт. У игроков ничего не поменяется.',
      confirmText: 'Отменить правки',
      cancelText: 'Оставить',
      type: 'warning',
    });
    if (!agreed) return;
    clearDraft();
    setWorking(entries);
    setWorkingTuning(savedTuning);
    setSaved(false);
  };

  /** Взять набор из истории в редактор: применение — отдельным действием. */
  const onLoadPreset = useCallback(async (id: number) => {
    setBusy(true);
    setError(null);
    try {
      const preset = await fetchTilePreset(id);
      setWorking(preset.entries);
      setWorkingTuning(normalizeTuningTable(preset.tuning));
      setSaved(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  /** Вернуть набор всем игрокам — после того же вопроса. presetId передаётся, чтобы возврат не плодил копии в истории. */
  const onApplyPreset = useCallback(
    async (id: number) => {
      setBusy(true);
      setError(null);
      try {
        const preset = await fetchTilePreset(id);
        const next = { entries: collectOverrides(preset.entries), tuning: collectTuningOverrides(normalizeTuningTable(preset.tuning)) };
        const list = diffConfig({ entries, tuning: collectTuningOverrides(savedTuning) }, next);
        setToSend({ ...next, changes: { total: list.length, list }, presetId: id });
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [entries, savedTuning],
  );

  /** Отложить текущий набор под именем, не показывая его игрокам. */
  const onSaveAsPreset = useCallback(async () => {
    const name = saveName.trim();
    if (!name) {
      setError('Введите название набора в поле рядом с кнопкой сохранения.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createTilePreset(name, collectOverrides(working), tuningOverrides);
      setSaveName('');
      reloadPresets();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [saveName, working, tuningOverrides, reloadPresets]);

  /**
   * Выгрузка всей конфигурации файлом: резервная копия перед смелой правкой баланса и перенос
   * настроек между серверами (тестовый → боевой) без ручного повторения сотни ползунков.
   */
  const onExport = useCallback(() => {
    const payload = {
      format: EXPORT_FORMAT,
      exportedAt: new Date().toISOString(),
      entries: collectOverrides(working),
      tuning: tuningOverrides,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `game-config-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [working, tuningOverrides]);

  /** Загрузка файла в редактор — как «Открыть» из истории: игрокам уходит только по кнопке. */
  const onImport = useCallback(async (file: File) => {
    setError(null);
    try {
      const raw = JSON.parse(await file.text()) as Record<string, unknown>;
      if (raw?.format !== EXPORT_FORMAT) throw new Error('Это не файл конфигурации игры.');
      const visuals: Record<string, TileVisual> = {};
      const rawEntries = (raw.entries ?? {}) as Record<string, Partial<TileVisual>>;
      for (const [key, value] of Object.entries(rawEntries)) {
        if (!parseTileVisualKey(key)) continue;
        visuals[key] = normalizeTileVisual(value, defaultTileVisual(key));
      }
      setWorking(visuals);
      setWorkingTuning(normalizeTuningTable(raw.tuning));
      setSaved(false);
    } catch (e) {
      setError(e instanceof Error ? `Импорт: ${e.message}` : String(e));
    }
  }, []);

  const onRenamePreset = useCallback(
    async (id: number, name: string) => {
      setError(null);
      try {
        await renameTilePreset(id, name);
        reloadPresets();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [reloadPresets],
  );

  const onDeletePreset = useCallback(
    async (id: number) => {
      setError(null);
      try {
        await deleteTilePreset(id);
        reloadPresets();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [reloadPresets],
  );

  if (!isAdmin) {
    return (
      <Alert tone="info" title="Недоступно для модератора">
        Внешний вид карты меняет только администратор: правка применяется ко всем игрокам.
      </Alert>
    );
  }

  const visibleTiles = catalog.filter((tile) => {
    if (tile.kind !== kindTab) return false;
    const q = query.trim().toLowerCase();
    return q === '' || tile.title.toLowerCase().includes(q) || tile.key.includes(q);
  });

  // Подписи короткие, ряд прокручивается: в колонке 280px четыре полных слова не помещались,
  // и вкладка «Интерфейс» просто уезжала за край без единого признака, что она есть.
  const tabs: ReadonlyArray<TabItem<TileVisualKind>> = [
    { id: 'deposit', label: 'Жилы' },
    { id: 'building', label: 'Здания' },
    { id: 'special', label: 'Служебные' },
    { id: 'icon', label: 'Интерфейс' },
  ];

  const modeTabs: ReadonlyArray<TabItem<EditorMode>> = [
    { id: 'tiles', label: 'Тайлы и иконки', badge: changedKeys.size || undefined },
    { id: 'buildings', label: 'Здания', badge: tuningCounts.buildings || undefined },
    { id: 'colors', label: 'Цвета', badge: tuningCounts.colors || undefined },
    { id: 'interface', label: 'Интерфейс', badge: tuningCounts.interface || undefined },
    { id: 'balance', label: 'Баланс', badge: tuningCounts.balance || undefined },
    { id: 'texts', label: 'Тексты', badge: tuningCounts.texts || undefined },
    { id: 'history', label: 'История', badge: presets.length || undefined },
  ];

  /** Где ещё нашлось то же самое: ищут «завод», стоя в «Балансе», а он — на вкладке «Здания». */
  const foundOutside = (here: EditorMode): FoundElsewhere[] => {
    const words = searchWords(search);
    if (words.length === 0) return [];
    const count = (kinds: readonly TuningKind[]) => searchParams(generalParams.filter((p) => kinds.includes(p.kind)), search).length;
    const places: { id: EditorMode; label: string; count: number }[] = [
      { id: 'buildings', label: 'Здания', count: buildingCatalog.filter((b) => matchesWords(b.name, words)).length },
      { id: 'balance', label: 'Баланс', count: count(NUMBER_KINDS) },
      { id: 'colors', label: 'Цвета', count: count(COLOR_KINDS) },
      { id: 'texts', label: 'Тексты', count: count(TEXT_KINDS) },
    ];
    return places.filter((p) => p.id !== here && p.count > 0).map((p) => ({ ...p, open: () => setMode(p.id) }));
  };

  const isUiIcon = selected?.kind === 'icon';
  const artData = visual?.art ? tileArtDataUrl(visual.art) : null;
  const artAspect = visual?.art ? (getTileArt(visual.art)?.aspect ?? null) : null;
  const terrain = hexTerrainDataUrl();
  const box = visual ? layoutIcon(visual, artAspect) : null;

  return (
    <div className="flex min-h-0 flex-col gap-3 lg:h-full" data-art-tick={artTick}>
      <Alert tone="warning">
        «Сохранить для всех» меняет игру у всех игроков сразу. До сохранения правки видите только вы —
        закройте панель, чтобы посмотреть их в игре.
        {/*
          На своей базе редко стоит всё, что правишь: витрина показывает каждое здание и жилу,
          причём во всех состояниях (пауза, стройка, руина), — черновик виден и там.
        */}
        {isAdmin && onPreviewOnMap && (
          <div className="mt-2">
            <button type="button" className="btn btn-xs" onClick={onPreviewOnMap}>
              Показать на витрине карты
            </button>
          </div>
        )}
      </Alert>

      {error && (
        <Alert tone="danger" title="Не выполнено">
          {error}
        </Alert>
      )}
      {saved && !dirty && (
        <Alert tone="info" title="Сохранено у всех игроков">
          {undo && (
            <button type="button" className="btn btn-xs mt-1" disabled={busy || !ready} onClick={() => void send({ ...undo, isUndo: true })}>
              <RotateCcw size={11} aria-hidden="true" />
              Отменить
            </button>
          )}
        </Alert>
      )}

      {/* Режимы прокручиваются: в узкой админке шесть подписей в ряд не помещаются. */}
      <div className="shrink-0 overflow-x-auto">
        <Tabs
          items={modeTabs}
          value={mode}
          onChange={(next) => {
            // Запрос остаётся, только когда по нему и перешли: иначе вкладка откроется полупустой.
            setSearch('');
            setMode(next);
          }}
          size="sm"
          scroll
        />
      </div>

      {mode === 'tiles' && (
      /*
        * grid-rows-[minmax(0,1fr)]: без явной строки нулевой минимальной высоты ряд грида
        * растягивается под содержимое, и список из четырёхсот иконок утаскивал вниз всю
        * админ-панель — прокручивалось окно целиком, а не список. Одного этого мало: высота
        * должна быть определённой по всей цепочке, поэтому у окна админки `fixedHeight` —
        * от одного max-height проценты не считаются, и `h-full` выше молча становился auto.
        *
        * Всё это только с lg, где колонки стоят рядом. В одну колонку явная строка отдала бы
        * списку остаток после правой колонки, то есть ноль, — там список просто получает
        * свою высоту и прокручивается сам, а вкладка — целиком. lg:min-h — чтобы на низком
        * экране ряд не сплющивался в ноль: тогда прокручивается вкладка, но список — отдельно.
        */
      <div className="grid min-h-0 flex-1 gap-3 lg:min-h-[24rem] lg:grid-cols-[280px_1fr] lg:grid-rows-[minmax(0,1fr)]">
        {/* Список тайлов */}
        <Panel title="Тайлы и иконки" className="h-[60vh] min-h-0 overflow-hidden lg:h-auto">
          <div className="flex h-full min-h-0 flex-col gap-2">
            <div className="shrink-0 overflow-x-auto">
              <Tabs items={tabs} value={kindTab} onChange={setKindTab} size="sm" scroll />
            </div>
            <div className="relative shrink-0">
              <Search
                size={12}
                className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-content-faint"
                aria-hidden="true"
              />
              <input
                className="input input-xs w-full pl-6"
                placeholder="Поиск"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
              {visibleTiles.length === 0 && <EmptyState title="Ничего не найдено" />}
              {visibleTiles.map((tile) => {
                const tileVisual = resolveTileVisual(tile.key, working);
                const thumb = tileVisual.art ? tileArtDataUrl(tileVisual.art) : null;
                const active = tile.key === selectedKey;
                return (
                  <button
                    key={tile.key}
                    type="button"
                    onClick={() => setSelectedKey(tile.key)}
                    className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-2xs transition ${
                      active ? 'bg-surface-raised text-content' : 'text-content-muted hover:bg-surface-raised/60'
                    }`}
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center">
                      {thumb ? (
                        <img src={thumb} alt="" className="max-h-6 max-w-6 object-contain" />
                      ) : (
                        <GameIcon icon={tile.glyph} size={14} />
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{tile.title}</span>
                    {tileVisual.hidden && <EyeOff size={11} className="shrink-0 text-content-faint" />}
                    {changedKeys.has(tile.key) && (
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </Panel>

        {/*
          * Превью, настройки и история. Превью и настройки — в полную высоту, без своих
          * прокруток: пока они делили колонку с историей (у той фиксированные max-h-72),
          * на обычном ноутбуке от них оставалась полоса в полторы сотни пикселей, и крутить
          * ползунок, не видя соту, было нельзя. Не влезает — прокручивается колонка целиком.
          */}
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
        <div className="grid shrink-0 gap-3 xl:grid-cols-[auto_1fr]">
          <Panel
            bodyClassName="overflow-x-auto"
            title={selected ? selected.title : 'Тайл'}
            subtitle={
              isUiIcon
                ? 'Иконка в тех размерах, в которых её показывает интерфейс'
                : 'Сота и шесть соседей: так видно, как тайл ложится на соседей'
            }
          >
            {isUiIcon && visual && selected ? (
              <UiIconPreview iconId={selected.glyph} hidden={visual.hidden} />
            ) : (
            <div className="relative mx-auto" style={{ width: PREVIEW_W, height: PREVIEW_H }}>
              <svg width={PREVIEW_W} height={PREVIEW_H} className="absolute inset-0">
                {PREVIEW_CELLS.map(({ dx, dy }, i) => {
                  const cx = PREVIEW_W / 2 + dx;
                  const cy = PREVIEW_H / 2 + dy;
                  const w = 2 * PREVIEW_R * PREVIEW_TILE_K;
                  const h = PREVIEW_CELL * PREVIEW_TILE_K;
                  return terrain ? (
                    <image
                      key={i}
                      href={terrain.url}
                      x={cx - w / 2}
                      y={cy - h / 2}
                      width={w}
                      height={h * terrain.heightRatio}
                      preserveAspectRatio="none"
                    />
                  ) : (
                    <polygon key={i} points={svgHex(cx, cy, PREVIEW_R * PREVIEW_TILE_K)} fill="#1b1d27" />
                  );
                })}
                {/* Центральная сота — та, которую настраиваем. */}
                <polygon
                  points={svgHex(PREVIEW_W / 2, PREVIEW_H / 2, PREVIEW_R - 0.5)}
                  fill="none"
                  stroke="rgba(255,255,255,0.35)"
                  strokeWidth={1}
                />
              </svg>
              {visual && box && !visual.hidden &&
                PREVIEW_CELLS.map(({ dx, dy }, i) => (
                  <span
                    key={i}
                    className="pointer-events-none absolute flex items-center justify-center"
                    style={{
                      left: PREVIEW_W / 2 + dx + box.left,
                      top: PREVIEW_H / 2 + dy + box.top,
                      width: box.width,
                      height: box.height,
                      opacity: visual.opacity,
                    }}
                  >
                    {artData ? (
                      <img
                        src={artData}
                        alt=""
                        style={{ width: '100%', height: '100%', objectFit: 'fill' }}
                      />
                    ) : (
                      <GameIcon icon={selected?.glyph ?? ''} size={Math.round(box.width)} />
                    )}
                  </span>
                ))}
            </div>
            )}
          </Panel>

          {/* Без overflow: выпадающий список картинок и значков не должен обрезаться панелью. */}
          <Panel
            title="Настройки"
            actions={
              <button type="button" className="btn-ghost btn-xs" onClick={resetTile}>
                <RotateCcw size={11} aria-hidden="true" />
                Сбросить тайл
              </button>
            }
          >
            {!visual || !selected ? (
              <EmptyState title="Выберите тайл слева" />
            ) : (
              // С xl панель стоит справа от превью и шире 600px: поля по одному в строку
              // растягивали её выше колонки, и низ настроек уходил под прокрутку.
              <div className="space-y-3 xl:grid xl:grid-cols-2 xl:gap-x-4 xl:gap-y-3 xl:space-y-0">
                <Field label="Картинка" hint="Без картинки рисуется значок">
                  <OptionPicker
                    value={visual.art ?? ''}
                    onChange={(next) => changeArt(next === '' ? null : next)}
                    searchable={assets.length > 8}
                    options={[
                      {
                        value: '',
                        label: 'Значок (без картинки)',
                        preview: <RawGlyph name={visual.glyph ?? selected.glyph} />,
                      },
                      ...assets.map((asset) => ({
                        value: asset.url,
                        label: asset.name,
                        hint: asset.source === 'upload' ? 'загружен' : undefined,
                        preview: <AssetThumb url={asset.url} />,
                      })),
                    ]}
                  />
                </Field>

                <div className="flex flex-wrap gap-2 xl:self-end">
                  <button
                    type="button"
                    className="btn-ghost btn-xs"
                    disabled={busy}
                    onClick={() => fileRef.current?.click()}
                  >
                    <Upload size={11} aria-hidden="true" />
                    Загрузить картинку
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/webp,image/jpeg"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void onUpload(file);
                    }}
                  />
                  <button
                    type="button"
                    className="btn-ghost btn-xs"
                    onClick={() => patch({ hidden: !visual.hidden })}
                  >
                    {visual.hidden ? <Eye size={11} aria-hidden="true" /> : <EyeOff size={11} aria-hidden="true" />}
                    {visual.hidden ? 'Показывать' : 'Скрыть с карты'}
                  </button>
                </div>

                <Field
                  label="Другой значок из набора"
                  hint="Действует, когда картинка не назначена"
                >
                  <OptionPicker
                    value={visual.glyph ?? ''}
                    onChange={(next) => patch({ glyph: next === '' ? null : next })}
                    searchable
                    options={[
                      {
                        value: '',
                        label: 'Штатный значок',
                        preview: <RawGlyph name={selected.glyph} />,
                      },
                      ...GLYPH_NAMES.map((name) => ({
                        value: name,
                        label: name,
                        preview: <RawGlyph name={name} />,
                      })),
                    ]}
                  />
                </Field>

                <Field label="Цвет" hint="Пусто — цвет берётся из темы">
                  <div className="flex items-center gap-2">
                    <ColorInput
                      key={selected.key}
                      value={visual.color ?? ''}
                      onChange={(color) => patch({ color })}
                      onEmpty={() => patch({ color: null })}
                    />
                    <button
                      type="button"
                      className="btn-ghost btn-xs"
                      onClick={() => patch({ color: null })}
                    >
                      Цвет темы
                    </button>
                  </div>
                </Field>

                <SliderField
                  label={isUiIcon ? 'Размер (множитель от вёрстки)' : 'Размер (доля клетки)'}
                  value={visual.scale}
                  min={TILE_VISUAL_LIMITS.scaleMin}
                  max={3}
                  step={0.01}
                  onChange={(scale) => patch({ scale })}
                />
                {/* Сдвиг имеет смысл только на клетке: в потоке вёрстки иконку двигать нечем. */}
                {!isUiIcon && (
                  <>
                    <SliderField
                      label="Сдвиг по горизонтали"
                      value={visual.offsetX}
                      min={-1.5}
                      max={1.5}
                      step={0.01}
                      onChange={(offsetX) => patch({ offsetX })}
                    />
                    <SliderField
                      label="Сдвиг по вертикали"
                      value={visual.offsetY}
                      min={-1.5}
                      max={1.5}
                      step={0.01}
                      onChange={(offsetY) => patch({ offsetY })}
                    />
                  </>
                )}
                <SliderField
                  label="Прозрачность"
                  value={visual.opacity}
                  min={TILE_VISUAL_LIMITS.opacityMin}
                  max={1}
                  step={0.01}
                  onChange={(opacity) => patch({ opacity })}
                />

                <p className="text-3xs leading-relaxed text-content-faint xl:col-span-2">
                  {isUiIcon ? (
                    <>
                      Настройка действует везде, где интерфейс показывает эту иконку: верхняя
                      панель, левый рельс, списки, всплывающие сообщения. Размер — множитель к
                      тому, что задаёт вёрстка: 1 — как сейчас, 1.5 — в полтора раза крупнее.
                    </>
                  ) : (
                    <>
                      Размер и сдвиг заданы в долях клетки (высоты соты), поэтому не разъезжаются
                      при зуме. Значения больше единицы выводят рисунок за
                      клетку — это разрешено: высокий арт ложится на соседний ряд, нижние ряды
                      рисуются поверх верхних. У картинки размер 1 — это «как нарисовано»:
                      холст файла вместе с прозрачными полями ложится на клетку так же, как
                      холст плитки грунта, поэтому ассеты художника не нужно подгонять.
                    </>
                  )}{' '}
                  Значение по умолчанию: {describeTileVisual(defaultTileVisual(selected.key))}.
                </p>
              </div>
            )}
          </Panel>
        </div>
        </div>
      </div>
      )}

      {mode === 'buildings' && (
        <BuildingTuningEditor
          catalog={buildingCatalog}
          table={workingTuning}
          onChange={setTuning}
          onResetKeys={resetTuningKeys}
          query={search}
          onQuery={setSearch}
          onOpenTile={(buildingId) => {
            setKindTab('building');
            setSelectedKey(tileVisualKey('building', buildingId));
            setQuery('');
            setMode('tiles');
          }}
        />
      )}

      {mode === 'colors' && (
        <TuningParamBrowser
          params={generalParams}
          kinds={COLOR_KINDS}
          query={search}
          onQuery={setSearch}
          elsewhere={foundOutside('colors')}
          table={workingTuning}
          onChange={setTuning}
          onResetKeys={resetTuningKeys}
          emptyHint="Цвета объявляются в коде через defineColor (core/tuning/tuning.ts)."
          preview={<ColorPreview />}
        />
      )}

      {mode === 'interface' && (
        <InterfaceEditor
          table={workingTuning}
          onChange={setTuning}
          onResetKeys={resetTuningKeys}
          assets={assets}
          busy={busy}
          onUpload={(file) => void onBackgroundUpload(file)}
        />
      )}

      {mode === 'balance' && (
        <TuningParamBrowser
          params={generalParams}
          kinds={NUMBER_KINDS}
          query={search}
          onQuery={setSearch}
          elsewhere={foundOutside('balance')}
          initialGroup={initialGroup ?? undefined}
          table={workingTuning}
          onChange={setTuning}
          onResetKeys={resetTuningKeys}
          emptyHint="Числа объявляются в коде через defineNumber (core/tuning/tuning.ts)."
        />
      )}

      {mode === 'texts' && (
        <TuningParamBrowser
          params={generalParams}
          kinds={TEXT_KINDS}
          query={search}
          onQuery={setSearch}
          elsewhere={foundOutside('texts')}
          table={workingTuning}
          onChange={setTuning}
          onResetKeys={resetTuningKeys}
          emptyHint="Подписи объявляются в core/i18n/label.ts."
        />
      )}

      {mode === 'history' && (
        <PresetList
          presets={presets}
          appliedPresetId={appliedPresetId}
          busy={busy}
          onLoad={onLoadPreset}
          onApply={onApplyPreset}
          onRename={onRenamePreset}
          onDelete={onDeletePreset}
        />
      )}

      {/*
        Нижняя панель действий — общая для всех вкладок: сохраняется конфигурация целиком. Прилипает к низу: сообщение
        «Сохранено» над списком сдвигало её под край окна (bigplan 77). На телефоне — только пока есть что сохранять, и лишь
        «отменить» с «сохранить»: пять рядов кнопок закрывали список.
      */}
      <div className={`${dirty ? 'sticky' : 'md:sticky'} -bottom-3 z-10 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-edge bg-surface-2 py-2`}>
        <span className="flex flex-wrap items-center gap-2 text-2xs text-content-faint">
          <span className="flex items-center gap-2 max-md:hidden">
            <ImageIcon size={12} aria-hidden="true" />
            Изменено тайлов: <Badge tone={changedKeys.size > 0 ? 'accent' : 'neutral'}>{changedKeys.size}</Badge>
            параметров:{' '}
            <Badge tone={Object.keys(tuningOverrides).length > 0 ? 'accent' : 'neutral'}>
              {Object.keys(tuningOverrides).length}
            </Badge>
          </span>
          {dirty && <Badge tone="warning">есть несохранённое</Badge>}
          {status === 'error' && (
            <>
              <Badge tone="danger">конфигурация не загрузилась — сохранение выключено</Badge>
              <button
                type="button"
                className="btn-ghost btn-xs"
                onClick={() => void reload()}
                title="Несохранённые правки заменятся загруженной конфигурацией"
              >
                Загрузить ещё раз
              </button>
            </>
          )}
          {(status === 'loading' || status === 'idle') && <Badge tone="neutral">конфигурация загружается…</Badge>}
        </span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={`btn-ghost btn-xs ${dirty ? 'max-md:hidden' : ''}`}
            onClick={onExport}
            title="Скачать всю конфигурацию файлом — резервная копия или перенос на другой сервер"
          >
            <Download size={11} aria-hidden="true" />
            Экспорт
          </button>
          <button
            type="button"
            className={`btn-ghost btn-xs ${dirty ? 'max-md:hidden' : ''}`}
            disabled={busy}
            onClick={() => importRef.current?.click()}
            title="Загрузить конфигурацию из файла в редактор (игрокам — только после сохранения)"
          >
            <FileUp size={11} aria-hidden="true" />
            Импорт
          </button>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void onImport(file);
            }}
          />
          <button
            type="button"
            className="btn-ghost btn-xs hud-touch"
            disabled={busy || !dirty}
            onClick={() => void discard()}
          >
            <RotateCcw size={11} aria-hidden="true" />
            Отменить мои правки{dirty ? ` (${mine.length})` : ''}
          </button>
          <input
            className="input input-xs w-56 max-md:hidden"
            placeholder="Название сохранения"
            maxLength={80}
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
          />
          <button
            type="button"
            className="btn-ghost btn-xs max-md:hidden"
            disabled={busy || !ready || saveName.trim() === ''}
            onClick={() => void onSaveAsPreset()}
            title={ready ? 'Сохранить набор в список, не показывая его игрокам' : NOT_READY_HINT}
          >
            <FolderOpen size={11} aria-hidden="true" />
            Отложить под названием
          </button>
          <button
            type="button"
            className="btn-primary btn-xs hud-touch"
            disabled={busy || !dirty || !ready}
            onClick={onSave}
            title={ready ? undefined : NOT_READY_HINT}
          >
            <Save size={11} aria-hidden="true" />
            Сохранить для всех
          </button>
        </div>
      </div>

      {toSend && (
        <ConfirmChanges changes={toSend.changes} busy={busy} onConfirm={() => void send(toSend)} onCancel={() => setToSend(null)} />
      )}
    </div>
  );
}

/**
 * Значок набора без учёта правок администратора.
 *
 * Именно «сырой»: в списке выбора нужно видеть, ЧТО ты выбираешь. GameIcon применил бы к нему
 * настройку с тем же ключом — и скрытый значок в списке выглядел бы пустой строкой, а
 * перекрашенный врал бы про свой вид.
 */
function RawGlyph({ name, size = 16 }: { name: string; size?: number }) {
  const d = GLYPH_PATHS[GLYPH_ALIASES[name] ?? name];
  if (!d) return <span className="text-3xs text-content-faint">—</span>;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** Миниатюра картинки из набора арта: тот же обрезанный рисунок, что ляжет на карту. */
function AssetThumb({ url }: { url: string }) {
  const data = tileArtDataUrl(url);
  if (!data) return <span className="text-3xs text-content-faint">…</span>;
  return <img src={data} alt="" className="max-h-5 max-w-5 object-contain" />;
}

interface PickerOption {
  value: string;
  label: string;
  hint?: string;
  preview: ReactNode;
}

/**
 * Выпадающий список, в котором видно сам вариант.
 *
 * Нативный <select> не умеет рисовать внутри себя ни SVG, ни картинку — а выбирать значок или
 * тайл по одному имени файла невозможно. Поэтому кнопка + всплывающий список: с превью,
 * с поиском (значков полторы сотни) и закрытием по клику мимо и по Esc.
 */
function OptionPicker({
  value,
  options,
  onChange,
  searchable = false,
}: {
  value: string;
  options: PickerOption[];
  onChange: (value: string) => void;
  searchable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const current = options.find((o) => o.value === value) ?? options[0];
  const q = query.trim().toLowerCase();
  const visible = q === '' ? options : options.filter((o) => o.label.toLowerCase().includes(q));

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        className="input input-xs flex w-full items-center gap-2 text-left"
        onClick={() => {
          setOpen((v) => !v);
          setQuery('');
        }}
      >
        <span className="flex h-4 w-4 shrink-0 items-center justify-center">{current?.preview}</span>
        <span className="min-w-0 flex-1 truncate">{current?.label ?? '—'}</span>
        <ChevronDown size={11} className="shrink-0 text-content-faint" aria-hidden="true" />
      </button>

      {open && (
        <div
          className="absolute left-0 right-0 top-full z-30 mt-1 rounded border shadow-lg"
          style={{ background: 'var(--surface-2)', borderColor: 'var(--edge)' }}
        >
          {searchable && (
            <input
              className="input input-xs m-1 w-[calc(100%-0.5rem)]"
              autoFocus
              placeholder="Поиск"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          <div className="max-h-64 overflow-y-auto p-1">
            {visible.length === 0 && (
              <p className="px-2 py-1 text-3xs text-content-faint">Ничего не найдено</p>
            )}
            {visible.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left text-2xs ${
                  option.value === value
                    ? 'bg-surface-raised text-content'
                    : 'text-content-muted hover:bg-surface-raised/60'
                }`}
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                  {option.preview}
                </span>
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                {option.hint && (
                  <span className="shrink-0 text-3xs text-content-faint">{option.hint}</span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Превью иконки интерфейса в тех размерах, которыми её реально рисуют панели.
 *
 * Ничего не пересчитывает руками: рисует ОБЫЧНЫЙ GameIcon с тем же ключом. Правка уже лежит
 * в черновике стора, а значит применяется здесь ровно тем же кодом, что и в самой игре —
 * второй реализации «как это будет выглядеть», способной разойтись с настоящей, не заводим.
 */
function UiIconPreview({ iconId, hidden }: { iconId: string; hidden: boolean }) {
  const sizes = [11, 13, 17, 24, 48];
  return (
    <div className="flex flex-wrap items-end justify-center gap-4 py-3">
      {sizes.map((size) => (
        <div key={size} className="flex flex-col items-center gap-1">
          <span className="flex items-center justify-center" style={{ minHeight: 48 }}>
            {hidden ? (
              <span className="text-3xs text-content-faint">скрыта</span>
            ) : (
              <GameIcon icon={iconId} size={size} />
            )}
          </span>
          <span className="text-3xs text-content-faint">{size}px</span>
        </div>
      ))}
    </div>
  );
}

/**
 * История конфигураций.
 *
 * Версия в подвале — это счётчик сохранений, по нему нельзя ни выбрать, ни вернуть прошлый
 * вид карты. Здесь лежат сами наборы: каждое сохранение попадает сюда целиком, с названием
 * (или снимком по дате, если названия не дали), и любой можно вернуть в один клик.
 */
function PresetList({
  presets,
  appliedPresetId,
  busy,
  onLoad,
  onApply,
  onRename,
  onDelete,
}: {
  presets: TilePreset[];
  appliedPresetId: number | null;
  busy: boolean;
  onLoad: (id: number) => void;
  onApply: (id: number) => void;
  onRename: (id: number, name: string) => void;
  onDelete: (id: number) => void;
}) {
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');
  // Удаление подтверждается вторым кликом по той же кнопке: набор восстановить неоткуда.
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  /** Раскрытая строка: полный список «было → стало» едет вместе с набором. */
  const [opened, setOpened] = useState<{ id: number; changes: ConfigChanges | null } | null>(null);
  useEscape(renamingId !== null, () => setRenamingId(null));
  const toggle = (id: number) => {
    if (opened?.id === id) return setOpened(null);
    setOpened({ id, changes: null });
    fetchTilePreset(id)
      .then((full) => setOpened((now) => (now?.id === id ? { id, changes: full.changes } : now)))
      .catch(() => setOpened(null));
  };

  return (
    // bodyClassName flex: без него у списка ниже не работали flex-1/min-h-0, панель
    // обрезала его по max-h, и сохранения ниже шестого были недостижимы — прокрутки не было.
    // С lg панель забирает остаток колонки под настройками, но не меньше 12rem.
    <Panel
      title="Сохранённые конфигурации"
      subtitle="Каждое сохранение попадает сюда целиком — любое можно вернуть"
      className="max-h-72 overflow-hidden lg:max-h-none lg:min-h-[12rem] lg:flex-1"
      bodyClassName="flex flex-col"
    >
      {presets.length === 0 ? (
        <EmptyState
          title="Пока ничего не сохранено"
          hint="Первое сохранение появится здесь автоматически — с названием, которое вы введёте внизу."
        />
      ) : (
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
          {presets.map((preset) => {
            const applied = preset.id === appliedPresetId;
            return (
              <div
                key={preset.id}
                className={`flex flex-wrap items-center gap-2 rounded px-2 py-1.5 text-2xs ${
                  applied ? 'bg-surface-raised' : 'hover:bg-surface-raised/60'
                }`}
              >
                <Clock size={11} className="shrink-0 text-content-faint" aria-hidden="true" />

                {renamingId === preset.id ? (
                  <input
                    className="input input-xs min-w-0 flex-1"
                    autoFocus
                    maxLength={80}
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && renameValue.trim() !== '') {
                        onRename(preset.id, renameValue.trim());
                        setRenamingId(null);
                      }
                    }}
                    onBlur={() => setRenamingId(null)}
                  />
                ) : (
                  <span className="min-w-0 flex-1 truncate text-content">{preset.name}</span>
                )}

                {applied && (
                  <Badge tone="accent">
                    <Check size={10} aria-hidden="true" /> сейчас у игроков
                  </Badge>
                )}
                <span className="shrink-0 text-content-faint" title={formatFull(preset.createdAt)}>
                  {preset.author ? `${preset.author} · ` : ''}
                  {formatWhen(preset.createdAt)}
                </span>

                <span className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    className="btn-ghost btn-xs"
                    disabled={busy}
                    onClick={() => onLoad(preset.id)}
                    title="Открыть этот набор в редакторе, не применяя игрокам"
                  >
                    <FolderOpen size={11} aria-hidden="true" />
                    Открыть
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-xs"
                    disabled={busy || applied}
                    onClick={() => onApply(preset.id)}
                    title="Вернуть этот набор всем игрокам"
                  >
                    <RotateCcw size={11} aria-hidden="true" />
                    Вернуть всем
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-xs"
                    onClick={() => {
                      setRenamingId(preset.id);
                      setRenameValue(preset.name);
                    }}
                    title="Переименовать"
                  >
                    <Pencil size={11} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={confirmDeleteId === preset.id ? 'btn-danger btn-xs' : 'btn-ghost btn-xs'}
                    onClick={() => {
                      if (confirmDeleteId === preset.id) {
                        onDelete(preset.id);
                        setConfirmDeleteId(null);
                      } else {
                        setConfirmDeleteId(preset.id);
                      }
                    }}
                    title="Удалить набор"
                  >
                    <Trash2 size={11} aria-hidden="true" />
                    {confirmDeleteId === preset.id ? 'Точно?' : ''}
                  </button>
                </span>
                {preset.changes && preset.changes.total > 0 ? (
                  <button
                    type="button"
                    className="btn-xs w-full text-left text-content-muted hover:text-content-primary"
                    aria-expanded={opened?.id === preset.id}
                    onClick={() => toggle(preset.id)}
                  >
                    {changesSummary(preset.changes)}
                    <ChevronDown size={11} className={`ml-1 inline ${opened?.id === preset.id ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </button>
                ) : (
                  <span className="w-full px-2 text-3xs text-content-faint">
                    Отличий от кода в наборе: {preset.entryCount + preset.tuningCount}
                  </span>
                )}
                {opened?.id === preset.id && opened.changes && (
                  <div className="max-h-64 w-full overflow-y-auto">
                    <ChangesList changes={opened.changes} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

/** Ползунок с числом рядом: мышью — грубо, полем ввода — точно. */
function SliderField({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <Field label={label}>
      <div className="flex items-center gap-2">
        <input
          type="range"
          className="flex-1"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <input
          type="number"
          className="input input-xs w-20"
          min={min}
          max={max}
          step={step}
          value={Number(value.toFixed(3))}
          onChange={(e) => {
            const next = Number(e.target.value);
            if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next)));
          }}
        />
      </div>
    </Field>
  );
}
