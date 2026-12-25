/**
 * РЕДАКТОР ТАЙЛОВ КАРТЫ: СЕРВЕРНАЯ ЧАСТЬ.
 *
 * ЗАЧЕМ. Арт клеток (месторождения, здания, служебные значки) раньше был вкомпилирован в
 * клиент: чтобы подвинуть иконку газа на два пикселя или подменить её картинкой художника,
 * нужен был программист, сборка и деплой. Здесь лежит общая для всех игроков таблица
 * «как рисовать тайл»: картинка, размер, сдвиг, прозрачность, скрытие. Администратор правит
 * её из админ-панели, сохранение становится ЗНАЧЕНИЕМ ПО УМОЛЧАНИЮ ДЛЯ ВСЕХ.
 *
 * ПОЧЕМУ ОТДЕЛЬНАЯ ТАБЛИЦА, А НЕ НАСТРОЙКИ ИГРОКА. Это не пользовательская преференция:
 * значение одно на весь мир, его правит персонал, и оно должно доезжать до уже открытых
 * вкладок. Поэтому — своя таблица, версия и рассылка по SSE.
 *
 * ПОЧЕМУ ЗАГРУЗКА ФАЙЛОВ БЕЗ MULTER. Тело запроса и так проходит через express.json с лимитом
 * 24 МБ, а тайл — это сотня килобайт. Base64 в JSON избавляет от второй схемы разбора тела
 * (multipart) и от зависимости, которой в проекте больше нигде не нужно.
 *
 * ПОЧЕМУ ЗАГРУЖЕННЫЕ ФАЙЛЫ РАЗДАЁТСЯ ЧЕРЕЗ /api. Каталог public/ попадает в клиент только на
 * сборке, а dist/ пересоздаётся при каждом деплое — файл, залитый в рантайме, оттуда исчез бы.
 * Поэтому загруженное лежит в отдельной папке (TILE_UPLOAD_DIR) и отдаётся ручкой /api/...:
 * в dev она проходит через тот же прокси, что и остальной API, а в production — тем же
 * процессом, что и статика.
 */

import express from 'express';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { realtimeHub } from './realtime.js';
import { setServerTuning } from './game-params.js';
import { configChanges } from './config-changes.js';
import { playerNameSql } from './player-names.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..');

/** Куда складываем загруженное из админки. Вне dist/ и вне public/ — см. шапку. */
const UPLOAD_DIR = process.env.TILE_UPLOAD_DIR
  ? path.resolve(process.env.TILE_UPLOAD_DIR)
  : path.join(REPO_ROOT, 'uploads', 'tiles');

/** Где ищем готовый арт, положенный в репозиторий руками. */
const PUBLIC_TILES_DIR = path.join(REPO_ROOT, 'public', 'tiles');
const BUILTIN_DIRS = [PUBLIC_TILES_DIR, path.join(REPO_ROOT, 'dist', 'tiles')];

/** Разрешённые форматы: то, что умеет и браузер, и наш загрузчик текстур. */
const ALLOWED_EXT = Object.freeze({
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
});

/** Сигнатуры файлов. Расширение — это подсказка, а содержимое проверяем всегда. */
const MAGIC = [
  { ext: '.png', bytes: [0x89, 0x50, 0x4e, 0x47] },
  { ext: '.jpg', bytes: [0xff, 0xd8, 0xff] },
  { ext: '.webp', bytes: [0x52, 0x49, 0x46, 0x46] },
];

/** Потолок на один файл. Тайл 1024×1024 PNG — около 100 КБ, запас десятикратный. */
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

/** Сколько записей принимаем за одно сохранение: ключей в игре сотни, не тысячи. */
export const MAX_ENTRIES = 2000;

/** Длина названия сохранённой конфигурации. Длиннее в список всё равно не влезет. */
export const MAX_PRESET_NAME = 80;

/**
 * Сколько безымянных снимков храним. Каждое сохранение кладёт снимок в историю, чтобы
 * «вернуть как было» работало, даже если админ не придумал названия; без потолка таблица
 * росла бы вечно. Названные вручную конфигурации не удаляются никогда — их удаляет человек.
 */
export const MAX_AUTO_PRESETS = 20;

/** Границы значений. Дублируют клиентские (core/tiles/tileVisual.ts) — сервер решает. */
export const LIMITS = Object.freeze({
  scaleMin: 0.05,
  scaleMax: 6,
  offsetMax: 4,
  opacityMin: 0.02,
  opacityMax: 1,
});

/**
 * Ключ настройки: `deposit:oil`, `building:oil_well_mk1`, `special:ruin` — клетки карты;
 * `icon:⚡`, `icon:grid_view` — иконки интерфейса. У иконок ключ — это то, что компонент
 * передаёт в GameIcon, а там встречаются и эмодзи, и имена, поэтому набор символов шире:
 * запрещены только пробелы.
 */
const KEY_RE = /^(?:(?:building|deposit|special):[a-z0-9_]{1,64}|icon:\S{1,64})$/u;

/** Имя значка из набора иконок. */
const GLYPH_RE = /^[A-Za-z0-9_]{1,64}$/;

/** Цвет: только шестнадцатеричная запись — её понимают и CSS, и тинт pixi. */
const COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/**
 * URL картинки. Разрешаем только свои пути: внешний адрес утащил бы игроков на чужой хост
 * (и сломался бы у всех разом, когда тот хост ляжет), а data: раздул бы таблицу до мегабайт.
 */
const ART_RE = /^\/(tiles|api\/tiles\/assets)\/[A-Za-z0-9._-]{1,120}$/;

/** Имя загружаемого файла. Без путей, пробелов и юникода — файл ляжет в общий каталог. */
const UPLOAD_NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;

function clampNumber(raw, min, max, fallback) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

/**
 * Приводит присланную запись к тому, что можно положить в базу.
 * null — запись непригодна целиком (плохой ключ): молча чинить её нельзя, иначе админ
 * сохранит одно, а увидит другое.
 */
export function normalizeEntry(key, raw) {
  if (typeof key !== 'string' || !KEY_RE.test(key)) return null;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;

  let art = null;
  if (typeof raw.art === 'string' && raw.art.trim() !== '') {
    if (!ART_RE.test(raw.art)) return null;
    art = raw.art;
  }

  // Значок и цвет: непригодное значение — не «почини как-нибудь», а отказ. Иначе админ
  // сохранит одно, а увидит другое, и будет искать причину в рендере.
  if (raw.glyph !== undefined && raw.glyph !== null && raw.glyph !== '') {
    if (typeof raw.glyph !== 'string' || !GLYPH_RE.test(raw.glyph)) return null;
  }
  if (raw.color !== undefined && raw.color !== null && raw.color !== '') {
    if (typeof raw.color !== 'string' || !COLOR_RE.test(raw.color)) return null;
  }

  return {
    key,
    art,
    glyph: typeof raw.glyph === 'string' && raw.glyph !== '' ? raw.glyph : null,
    color: typeof raw.color === 'string' && raw.color !== '' ? raw.color : null,
    scale: clampNumber(raw.scale, LIMITS.scaleMin, LIMITS.scaleMax, 1),
    offsetX: clampNumber(raw.offsetX, -LIMITS.offsetMax, LIMITS.offsetMax, 0),
    offsetY: clampNumber(raw.offsetY, -LIMITS.offsetMax, LIMITS.offsetMax, 0),
    opacity: clampNumber(raw.opacity, LIMITS.opacityMin, LIMITS.opacityMax, 1),
    hidden: raw.hidden === true,
  };
}

/**
 * Разбор всего тела сохранения.
 * Возвращает { entries } либо { error, message } — тогда сохранение не выполняется вовсе:
 * частично применённая правка хуже отклонённой, админ по карте не поймёт, что уехало.
 */
export function normalizeEntriesPayload(body) {
  const raw = body?.entries;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: 'INVALID_ENTRIES', message: 'Ожидается объект entries: { "<ключ>": {...} }.' };
  }
  const keys = Object.keys(raw);
  if (keys.length > MAX_ENTRIES) {
    return { error: 'TOO_MANY_ENTRIES', message: `Максимум ${MAX_ENTRIES} записей за раз.` };
  }
  const entries = [];
  for (const key of keys) {
    const entry = normalizeEntry(key, raw[key]);
    if (!entry) {
      return { error: 'INVALID_ENTRY', message: `Запись «${key}» не прошла проверку.` };
    }
    entries.push(entry);
  }
  return { entries };
}

// ============================================================================
// Параметры игры (числа, цвета, тексты)
// ============================================================================

/*
 * ПОЧЕМУ В ТОЙ ЖЕ КОНФИГУРАЦИИ, ЧТО И ТАЙЛЫ. Редактор один, кнопка «Сохранить для всех» одна,
 * и история должна возвращать мир целиком: «вернуть как было вчера» с отдельными историями
 * тайлов и баланса превратилось бы в поиск двух снимков с похожим временем.
 *
 * ПОЧЕМУ СЕРВЕР НЕ ЗНАЕТ СПИСКА ПАРАМЕТРОВ. Их объявляет клиентский код рядом с местом
 * использования (src/core/tuning/tuning.ts), и список растёт с каждой сборкой. Сервер проверяет
 * форму — ключ, тип и размер значения; вид конкретного параметра (цвет ли это, в каких
 * границах число) проверяет и прижимает клиент при применении. Опасного в неверном значении
 * нет: оно не исполняется, а лишь подставляется вместо числа или цвета.
 */

/** Фон интерфейса (src/core/tuning/interfaceParams.ts, UI_BACKGROUND_IMAGE). */
const UI_BACKGROUND_KEY = 'ui.background.image';

/** Ключ параметра: `combat.wave_interval_seconds`, `color.ui.ink.50`, `building.miner_mk1.production.ore`. */
const TUNING_KEY_RE = /^[A-Za-z0-9_.:-]{1,160}$/;

/** Параметров в игре тысячи (у каждого здания десяток), правок — много меньше. */
export const MAX_TUNING_ENTRIES = 10000;

/** Потолок длины текста: описание здания — абзац. Дублирует TUNING_TEXT_MAX клиента. */
export const MAX_TUNING_TEXT = 4000;

/**
 * Разбор таблицы параметров. `undefined` в теле — «не трогать»: так ведёт себя клиент, который
 * о параметрах ещё не знает, и его сохранение не должно стирать чужие правки баланса.
 * Возвращает { tuning } (null — не трогать) либо { error, message }.
 */
export function normalizeTuningPayload(body) {
  const raw = body?.tuning;
  if (raw === undefined || raw === null) return { tuning: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: 'INVALID_TUNING', message: 'Ожидается объект tuning: { "<ключ>": число | строка }.' };
  }
  const keys = Object.keys(raw);
  if (keys.length > MAX_TUNING_ENTRIES) {
    return { error: 'TOO_MANY_TUNING', message: `Максимум ${MAX_TUNING_ENTRIES} параметров за раз.` };
  }
  const tuning = {};
  for (const key of keys) {
    const value = raw[key];
    if (!TUNING_KEY_RE.test(key)) {
      return { error: 'INVALID_TUNING_KEY', message: `Параметр «${String(key).slice(0, 60)}»: недопустимый ключ.` };
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        return { error: 'INVALID_TUNING_VALUE', message: `Параметр «${key}»: число должно быть конечным.` };
      }
      tuning[key] = value;
      continue;
    }
    if (typeof value === 'string') {
      // Управляющие символы вырезаем, как в названиях: текст печатается в интерфейсе.
      const cleaned = value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
      /*
       * Единственное исключение из «сервер проверяет только форму»: фон интерфейса подставляется
       * в `url("…")` у каждого игрока, и внешний адрес или кавычка в нём — это запрос к чужому
       * серверу из всех вкладок игры. Принимаем только собственный файл, как у картинок тайлов.
       */
      if (key === UI_BACKGROUND_KEY && cleaned !== '' && !ART_RE.test(cleaned)) {
        return { error: 'INVALID_TUNING_VALUE', message: 'Фон интерфейса должен ссылаться на загруженный файл игры.' };
      }
      if (cleaned.length > MAX_TUNING_TEXT) {
        return { error: 'INVALID_TUNING_VALUE', message: `Параметр «${key}»: текст длиннее ${MAX_TUNING_TEXT}.` };
      }
      tuning[key] = cleaned;
      continue;
    }
    return { error: 'INVALID_TUNING_VALUE', message: `Параметр «${key}»: ожидается число или строка.` };
  }
  return { tuning };
}

/**
 * Название конфигурации. Пустое — это не ошибка, а «без названия»: тогда снимок получает
 * имя по дате и помечается автоматическим. Управляющие символы вырезаем, как в чате: текст
 * печатается в интерфейсе и попадает в логи.
 */
export function normalizePresetName(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return cleaned === '' ? null : cleaned.slice(0, MAX_PRESET_NAME);
}

/** Имя автоснимка. Формируем вручную: в headless-окружении ICU может быть урезан. */
export function autoPresetName(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `Снимок ${p(date.getDate())}.${p(date.getMonth() + 1)}.${date.getFullYear()} ${p(date.getHours())}:${p(date.getMinutes())}`;
}

/** Проверка загружаемого файла: имя, размер, сигнатура. */
export function normalizeUpload(body) {
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!UPLOAD_NAME_RE.test(name)) {
    return { error: 'INVALID_NAME', message: 'Имя файла: латиница, цифры, точка, дефис, подчёркивание.' };
  }
  const ext = path.extname(name).toLowerCase();
  if (!ALLOWED_EXT[ext]) {
    return { error: 'INVALID_FORMAT', message: 'Поддерживаются png, webp, jpg.' };
  }

  const dataRaw = typeof body?.data === 'string' ? body.data : '';
  // Принимаем и «сырой» base64, и data:URL из FileReader — клиенту так проще.
  const base64 = dataRaw.startsWith('data:') ? dataRaw.slice(dataRaw.indexOf(',') + 1) : dataRaw;
  if (base64.length === 0) return { error: 'EMPTY_FILE', message: 'Файл пуст.' };

  let buffer;
  try {
    buffer = Buffer.from(base64, 'base64');
  } catch {
    return { error: 'INVALID_DATA', message: 'Не удалось декодировать файл.' };
  }
  if (buffer.length === 0) return { error: 'EMPTY_FILE', message: 'Файл пуст.' };
  if (buffer.length > MAX_UPLOAD_BYTES) {
    return { error: 'FILE_TOO_LARGE', message: `Максимум ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} МБ.` };
  }

  const magic = MAGIC.find((m) => m.bytes.every((b, i) => buffer[i] === b));
  if (!magic) {
    return { error: 'NOT_AN_IMAGE', message: 'Содержимое не похоже на png/jpg/webp.' };
  }

  return { name, ext, buffer };
}

// ============================================================================
// Схема
// ============================================================================

export async function initTileVisualTables(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS tile_visuals (
      key TEXT PRIMARY KEY,
      art TEXT,
      scale REAL NOT NULL DEFAULT 1,
      offset_x REAL NOT NULL DEFAULT 0,
      offset_y REAL NOT NULL DEFAULT 0,
      opacity REAL NOT NULL DEFAULT 1,
      hidden BOOLEAN NOT NULL DEFAULT false,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by INTEGER
    );
  `);
  /*
   * Подмена значка и цвет появились вместе с редактором иконок интерфейса. ALTER, а не новая
   * таблица: настраивается то же самое (чем рисовать и как), и разводить два хранилища значило
   * бы дублировать историю, рассылку и права.
   */
  await pool.query(`ALTER TABLE tile_visuals ADD COLUMN IF NOT EXISTS glyph TEXT;`);
  await pool.query(`ALTER TABLE tile_visuals ADD COLUMN IF NOT EXISTS color TEXT;`);
  /*
   * Версия набора. Клиенту нужен один короткий признак «конфигурация сменилась» — по нему он
   * перерисовывает сетку и решает, догружать ли картинки. Хранить её в отдельной таблице с
   * единственной строкой проще, чем считать max(updated_at): удаление записи тоже меняет набор,
   * а её updated_at исчезает вместе с ней.
   */
  await pool.query(`
    CREATE TABLE IF NOT EXISTS tile_visuals_meta (
      id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
      version INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`INSERT INTO tile_visuals_meta (id) VALUES (true) ON CONFLICT (id) DO NOTHING;`);

  /*
   * История конфигураций. Версия в meta — это СЧЁТЧИК сохранений, по нему нельзя ни выбрать,
   * ни вернуть прошлый вид карты; ровно на этом и споткнулись при первом использовании
   * («вижу версию 2, а где выбрать, какую вернуть»). Здесь лежат полные наборы: каждое
   * сохранение кладёт снимок, а админ может дать ему имя и вернуться к нему когда угодно.
   */
  await pool.query(`
    CREATE TABLE IF NOT EXISTS tile_visual_presets (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      entries JSONB NOT NULL,
      auto BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_by INTEGER
    );
  `);
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_tile_visual_presets_created ON tile_visual_presets(created_at DESC);`
  );
  // Какой набор сейчас на карте: интерфейс помечает его в списке, иначе «вернуть» вслепую.
  await pool.query(
    `ALTER TABLE tile_visuals_meta ADD COLUMN IF NOT EXISTS applied_preset_id INTEGER;`
  );
  /*
   * Параметры игры — одна JSONB-таблица «ключ → значение» в той же строке meta, а не отдельная
   * строка на ключ: сохраняется и рассылается набор целиком, по одному ключу его не читают
   * никогда. В истории — рядом с набором тайлов, чтобы возврат снимка возвращал мир целиком.
   */
  await pool.query(
    `ALTER TABLE tile_visuals_meta ADD COLUMN IF NOT EXISTS tuning JSONB NOT NULL DEFAULT '{}'::jsonb;`
  );
  await pool.query(`ALTER TABLE tile_visual_presets ADD COLUMN IF NOT EXISTS tuning JSONB;`);
  // Чем сохранение отличалось от действовавшего (bigplan 77). У прежних строк пусто: сравнить их уже не с чем.
  await pool.query(`ALTER TABLE tile_visual_presets ADD COLUMN IF NOT EXISTS changes JSONB;`);

  // Биржа и гильдии читают часть параметров на сервере: правки нужны им до первой сделки.
  const saved = await pool.query('SELECT tuning FROM tile_visuals_meta WHERE id = true');
  setServerTuning(saved.rows[0]?.tuning);

  console.log('[TileVisuals] Tables initialized');
}

// ============================================================================
// Маршруты
// ============================================================================

function rowToEntry(row) {
  return {
    art: row.art ?? null,
    glyph: row.glyph ?? null,
    color: row.color ?? null,
    scale: Number(row.scale),
    offsetX: Number(row.offset_x),
    offsetY: Number(row.offset_y),
    opacity: Number(row.opacity),
    hidden: row.hidden === true,
  };
}

/**
 * Прежний адрес плитки (`/tiles/имя.png`) ведёт на неё же в WebP (аудит 12.2026, п. 85).
 *
 * Клиент переводит адреса сам (core/tiles/tileVisual.ts), но не всё идёт через него: вкладка,
 * открытая до выкатки, просит старые имена, а фон страницы в настройках хранится строкой. Без
 * перевода на такой запрос отвечал бы SPA-fallback — страницей с кодом 200 вместо картинки.
 * Перевод временный (302): положат рядом настоящий PNG — отдастся он.
 */
export function movedTileRedirect(dir) {
  return async (req, res, next) => {
    const name = /^\/([A-Za-z0-9_-]{1,120})\.png$/.exec(req.path)?.[1];
    if (!name || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
    const moved = await fs.access(path.join(dir, `${name}.webp`)).then(() => true, () => false);
    if (!moved) return next();
    res.set('Cache-Control', 'public, max-age=300').redirect(302, `${req.baseUrl}/${name}.webp`);
  };
}

/**
 * @param {import('express').Express} app
 * @param {import('pg').Pool} pool
 * @param {Function} authMiddleware
 * @param {Function} requireAdmin middleware-фабрика ролей из admin.js
 */
export function createTileVisualRoutes(app, pool, authMiddleware, requireAdmin) {
  /*
   * Запасная раздача public/tiles.
   *
   * В production картинки уходят игроку из dist/, куда public/ копируется НА СБОРКЕ. Значит
   * файл, положенный художником в public/tiles уже после деплоя, в списке редактора виден
   * (сервер читает обе папки), а в игре давал бы 404 до следующей пересборки. Монтируем
   * каталог напрямую: express.static из dist/ регистрируется раньше, поэтому собранная копия
   * по-прежнему в приоритете, а это — только «чего в сборке нет».
   */
  app.use('/tiles', express.static(PUBLIC_TILES_DIR, { fallthrough: true, maxAge: '5m' }));
  app.use('/tiles', movedTileRedirect(PUBLIC_TILES_DIR));

  function fail(res, status, error, message) {
    res.status(status).json({ ok: false, error, message });
  }

  const route = (handler) => async (req, res) => {
    try {
      await handler(req, res);
    } catch (e) {
      console.error(`[tiles] ${req.method} ${req.originalUrl} failed:`, e);
      if (!res.headersSent) {
        fail(res, 500, 'INTERNAL_ERROR', String(e?.message ?? e));
      }
    }
  };

  async function readConfig() {
    const [rows, meta] = await Promise.all([
      pool.query('SELECT * FROM tile_visuals ORDER BY key'),
      pool.query('SELECT version, applied_preset_id, tuning FROM tile_visuals_meta WHERE id = true'),
    ]);
    // Сюда приходят и публикация, и вход каждого игрока: второй процесс узнаёт о правке так же.
    setServerTuning(meta.rows[0]?.tuning);
    const entries = {};
    for (const row of rows.rows) entries[row.key] = rowToEntry(row);
    return {
      version: Number(meta.rows[0]?.version ?? 0),
      appliedPresetId: meta.rows[0]?.applied_preset_id ?? null,
      entries,
      tuning: meta.rows[0]?.tuning ?? {},
    };
  }

  /** Строка истории без самого набора: список показывает названия, а не содержимое. */
  const PRESET_COLUMNS = `id, name, auto, created_at, updated_at, created_by,
    (SELECT COUNT(*)::int FROM jsonb_object_keys(entries)) AS entry_count,
    (SELECT COUNT(*)::int FROM jsonb_object_keys(COALESCE(tuning, '{}'::jsonb))) AS tuning_count,
    changes,
    (SELECT ${playerNameSql('u')} FROM users u WHERE u.id = tile_visual_presets.created_by) AS author`;

  /** Сколько правок называть в строке списка: остальные — по клику, вместе с самим набором. */
  const CHANGES_IN_ROW = 2;

  function rowToPreset(row, changesLimit = CHANGES_IN_ROW) {
    return {
      id: row.id,
      name: row.name,
      auto: row.auto === true,
      entryCount: Number(row.entry_count ?? 0),
      tuningCount: Number(row.tuning_count ?? 0),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      createdBy: row.created_by ?? null,
      author: row.author ?? null,
      changes: row.changes ? { total: row.changes.total, list: row.changes.list.slice(0, changesLimit) } : null,
    };
  }

  /** Кладёт набор в историю и подчищает лишние автоснимки. Возвращает id новой строки. */
  async function pushHistory(client, entries, tuning, name, userId, changes) {
    const auto = name === null;
    const finalName = auto ? autoPresetName(new Date()) : name;
    const inserted = await client.query(
      `INSERT INTO tile_visual_presets (name, entries, tuning, auto, created_by, changes)
       VALUES ($1, $2::jsonb, $3::jsonb, $4, $5, $6::jsonb) RETURNING id`,
      [finalName, JSON.stringify(entries), JSON.stringify(tuning), auto, userId ?? null, JSON.stringify(changes)]
    );
    if (auto) {
      // Названное человеком не трогаем никогда: это его сохранение, а не служебный снимок.
      await client.query(
        `DELETE FROM tile_visual_presets
          WHERE auto = true
            AND id NOT IN (
              SELECT id FROM tile_visual_presets WHERE auto = true ORDER BY id DESC LIMIT $1
            )`,
        [MAX_AUTO_PRESETS]
      );
    }
    return inserted.rows[0].id;
  }

  /**
   * Конфигурация тайлов. Доступна ЛЮБОМУ вошедшему игроку: это внешний вид карты, а не
   * админские данные. Правит её только администратор (см. PUT ниже).
   */
  app.get('/api/tiles/visuals', authMiddleware, route(async (_req, res) => {
    res.json({ ok: true, ...(await readConfig()) });
  }));

  /**
   * Полная замена набора: клиент присылает ВСЕ отличия от значений по умолчанию.
   * Именно замена, а не патч — иначе «сбросить тайл к дефолту» пришлось бы выражать
   * отдельной операцией удаления, и два админа с разными представлениями о наборе
   * молча склеили бы их в третье.
   */
  app.put(
    '/api/tiles/visuals',
    authMiddleware,
    requireAdmin('admin'),
    route(async (req, res) => {
      const parsed = normalizeEntriesPayload(req.body);
      if (parsed.error) {
        fail(res, 400, parsed.error, parsed.message);
        return;
      }
      const parsedTuning = normalizeTuningPayload(req.body);
      if (parsedTuning.error) {
        fail(res, 400, parsedTuning.error, parsedTuning.message);
        return;
      }

      /*
       * `presetId` означает «применяем ТО ЖЕ, что уже лежит в истории»: новую строку заводить
       * не надо, иначе возврат к прошлому виду плодил бы копию за копией. Обычное сохранение
       * (без presetId) историю пополняет — с названием, если админ его дал.
       */
      const restoredId = Number.isInteger(req.body?.presetId) ? req.body.presetId : null;
      const label = normalizePresetName(req.body?.label);
      /*
       * Поверх какой версии правили (bigplan 77). Запись заменяет набор целиком: два администратора, открывшие редактор
       * одновременно, стирали правки друг друга, и второй об этом не узнавал. Старая вкладка версии не присылает — ей как раньше.
       */
      const baseVersion = Number.isInteger(req.body?.baseVersion) ? req.body.baseVersion : null;
      const snapshot = {};
      for (const e of parsed.entries) {
        const { key, ...rest } = e;
        snapshot[key] = rest;
      }

      const client = await pool.connect();
      let version = 0;
      let changes;
      try {
        await client.query('BEGIN');
        const current = await client.query('SELECT version, tuning FROM tile_visuals_meta WHERE id = true FOR UPDATE');
        const currentVersion = Number(current.rows[0]?.version ?? 0);
        if (baseVersion !== null && baseVersion !== currentVersion) {
          await client.query('ROLLBACK');
          fail(res, 409, 'CONFIG_OUTDATED', 'Пока вы правили, настройки сохранил другой администратор.');
          return;
        }
        const currentTuning = current.rows[0]?.tuning ?? {};
        const currentEntries = {};
        for (const row of (await client.query('SELECT * FROM tile_visuals')).rows) currentEntries[row.key] = rowToEntry(row);
        // Клиент не прислал параметры — оставляем действующие (см. normalizeTuningPayload).
        const tuning = parsedTuning.tuning ?? currentTuning;
        changes = configChanges({ entries: currentEntries, tuning: currentTuning }, { entries: snapshot, tuning });

        await client.query('DELETE FROM tile_visuals');
        for (const e of parsed.entries) {
          await client.query(
            `INSERT INTO tile_visuals
               (key, art, glyph, color, scale, offset_x, offset_y, opacity, hidden, updated_at, updated_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $10)`,
            [
              e.key,
              e.art,
              e.glyph,
              e.color,
              e.scale,
              e.offsetX,
              e.offsetY,
              e.opacity,
              e.hidden,
              req.userId ?? null,
            ]
          );
        }

        const appliedId =
          restoredId ?? (await pushHistory(client, snapshot, tuning, label, req.userId, changes));

        const meta = await client.query(
          `UPDATE tile_visuals_meta SET version = version + 1, updated_at = NOW(),
                  applied_preset_id = $1, tuning = $2::jsonb
            WHERE id = true RETURNING version`,
          [appliedId, JSON.stringify(tuning)]
        );
        version = Number(meta.rows[0]?.version ?? 0);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }

      const config = await readConfig();

      // Журнал администратора: правка видна всем игрокам, значит должна быть в аудите.
      try {
        await pool.query(
          `INSERT INTO admin_audit_log (admin_id, admin_email, action, target_user_id, details, ip_address)
           VALUES ($1, $2, $3, NULL, $4::jsonb, $5)`,
          [
            req.userId ?? null,
            req.actor?.email ?? req.userEmail ?? null,
            'tiles.update',
            JSON.stringify({
              entries: parsed.entries.length,
              tuning: Object.keys(config.tuning ?? {}).length,
              version,
              label,
              restoredId,
              changes,
            }),
            req.ip ?? null,
          ]
        );
      } catch (e) {
        console.warn('[tiles] audit failed:', e?.message ?? e);
      }

      /*
       * «На горячую»: у всех открытых вкладок карта перерисуется без перезагрузки. Событие
       * несёт весь набор целиком — он маленький (десятки записей), а досылать пропущенное
       * хаб не умеет, и клиент с частичным патчем разъехался бы с сервером навсегда.
       */
      realtimeHub.broadcast('tiles.updated', config);

      res.json({ ok: true, ...config });
    })
  );

  // --------------------------------------------------------------------------
  // История конфигураций
  // --------------------------------------------------------------------------

  /** Список сохранённых наборов, новые сверху. Без содержимого — оно тянется по клику. */
  app.get(
    '/api/tiles/presets',
    authMiddleware,
    requireAdmin('admin'),
    route(async (_req, res) => {
      const [rows, meta] = await Promise.all([
        pool.query(
          `SELECT ${PRESET_COLUMNS} FROM tile_visual_presets ORDER BY created_at DESC, id DESC LIMIT 200`
        ),
        pool.query('SELECT applied_preset_id FROM tile_visuals_meta WHERE id = true'),
      ]);
      res.json({
        ok: true,
        appliedPresetId: meta.rows[0]?.applied_preset_id ?? null,
        presets: rows.rows.map((row) => rowToPreset(row)),
      });
    })
  );

  /** Один набор целиком — чтобы загрузить его в редактор или применить всем. */
  app.get(
    '/api/tiles/presets/:id',
    authMiddleware,
    requireAdmin('admin'),
    route(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        fail(res, 400, 'INVALID_ID', 'Неверный идентификатор набора.');
        return;
      }
      const result = await pool.query(
        `SELECT ${PRESET_COLUMNS}, entries, tuning FROM tile_visual_presets WHERE id = $1`,
        [id]
      );
      const row = result.rows[0];
      if (!row) {
        fail(res, 404, 'NOT_FOUND', 'Набор не найден.');
        return;
      }
      res.json({
        ok: true,
        // Снимок, сделанный до появления параметров, их не содержит: tuning = {} — «всё по коду».
        preset: { ...rowToPreset(row, Infinity), entries: row.entries ?? {}, tuning: row.tuning ?? {} },
      });
    })
  );

  /**
   * Сохранить набор под именем, НЕ применяя его. Это «черновик на будущее»: подобрал вид,
   * отложил, вернулся. Применение — отдельным действием через PUT /api/tiles/visuals.
   */
  app.post(
    '/api/tiles/presets',
    authMiddleware,
    requireAdmin('admin'),
    route(async (req, res) => {
      const name = normalizePresetName(req.body?.name);
      if (!name) {
        fail(res, 400, 'INVALID_NAME', 'Название не может быть пустым.');
        return;
      }
      const parsed = normalizeEntriesPayload(req.body);
      if (parsed.error) {
        fail(res, 400, parsed.error, parsed.message);
        return;
      }
      const parsedTuning = normalizeTuningPayload(req.body);
      if (parsedTuning.error) {
        fail(res, 400, parsedTuning.error, parsedTuning.message);
        return;
      }
      const snapshot = {};
      for (const e of parsed.entries) {
        const { key, ...rest } = e;
        snapshot[key] = rest;
      }
      const inserted = await pool.query(
        `INSERT INTO tile_visual_presets (name, entries, tuning, auto, created_by)
         VALUES ($1, $2::jsonb, $3::jsonb, false, $4) RETURNING ${PRESET_COLUMNS}`,
        [name, JSON.stringify(snapshot), JSON.stringify(parsedTuning.tuning ?? {}), req.userId ?? null]
      );
      res.json({ ok: true, preset: rowToPreset(inserted.rows[0]) });
    })
  );

  /**
   * Переименование. Заодно снимает признак «автоснимок»: набор, которому дали имя, больше
   * не служебный, и вычищать его по лимиту нельзя.
   */
  app.patch(
    '/api/tiles/presets/:id',
    authMiddleware,
    requireAdmin('admin'),
    route(async (req, res) => {
      const id = Number(req.params.id);
      const name = normalizePresetName(req.body?.name);
      if (!Number.isInteger(id) || id <= 0) {
        fail(res, 400, 'INVALID_ID', 'Неверный идентификатор набора.');
        return;
      }
      if (!name) {
        fail(res, 400, 'INVALID_NAME', 'Название не может быть пустым.');
        return;
      }
      const updated = await pool.query(
        `UPDATE tile_visual_presets SET name = $1, auto = false, updated_at = NOW()
          WHERE id = $2 RETURNING ${PRESET_COLUMNS}`,
        [name, id]
      );
      if (updated.rowCount === 0) {
        fail(res, 404, 'NOT_FOUND', 'Набор не найден.');
        return;
      }
      res.json({ ok: true, preset: rowToPreset(updated.rows[0]) });
    })
  );

  app.delete(
    '/api/tiles/presets/:id',
    authMiddleware,
    requireAdmin('admin'),
    route(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        fail(res, 400, 'INVALID_ID', 'Неверный идентификатор набора.');
        return;
      }
      const deleted = await pool.query('DELETE FROM tile_visual_presets WHERE id = $1', [id]);
      if (deleted.rowCount === 0) {
        fail(res, 404, 'NOT_FOUND', 'Набор не найден.');
        return;
      }
      /*
       * Ссылку на применённый набор гасим: строка удалена, а «сейчас на карте этот набор»
       * указывало бы в пустоту, и интерфейс показывал бы применённым случайный новый id.
       */
      await pool.query(
        'UPDATE tile_visuals_meta SET applied_preset_id = NULL WHERE id = true AND applied_preset_id = $1',
        [id]
      );
      res.json({ ok: true });
    })
  );

  /** Список доступного арта: и положенный в репозиторий, и загруженный из админки. */
  app.get(
    '/api/tiles/assets',
    authMiddleware,
    requireAdmin('admin'),
    route(async (_req, res) => {
      const seen = new Map();

      for (const dir of BUILTIN_DIRS) {
        let names = [];
        try {
          names = await fs.readdir(dir);
        } catch {
          continue;
        }
        for (const name of names) {
          const ext = path.extname(name).toLowerCase();
          if (!ALLOWED_EXT[ext] || seen.has(name)) continue;
          let bytes = 0;
          try {
            bytes = (await fs.stat(path.join(dir, name))).size;
          } catch {
            continue;
          }
          seen.set(name, { name, url: `/tiles/${name}`, bytes, source: 'builtin' });
        }
      }

      let uploaded = [];
      try {
        uploaded = await fs.readdir(UPLOAD_DIR);
      } catch {
        uploaded = [];
      }
      for (const name of uploaded) {
        const ext = path.extname(name).toLowerCase();
        if (!ALLOWED_EXT[ext]) continue;
        let bytes = 0;
        try {
          bytes = (await fs.stat(path.join(UPLOAD_DIR, name))).size;
        } catch {
          continue;
        }
        seen.set(`upload:${name}`, {
          name,
          url: `/api/tiles/assets/${name}`,
          bytes,
          source: 'upload',
        });
      }

      res.json({ ok: true, assets: [...seen.values()].sort((a, b) => a.name.localeCompare(b.name)) });
    })
  );

  /** Загрузка нового арта. Файл кладётся рядом с остальными загруженными. */
  app.post(
    '/api/tiles/assets',
    authMiddleware,
    requireAdmin('admin'),
    route(async (req, res) => {
      const parsed = normalizeUpload(req.body);
      if (parsed.error) {
        fail(res, 400, parsed.error, parsed.message);
        return;
      }

      await fs.mkdir(UPLOAD_DIR, { recursive: true });
      const target = path.join(UPLOAD_DIR, parsed.name);
      // Ещё одна проверка пути: имя уже отфильтровано регуляркой, но запись файла — не то
      // место, где стоит полагаться на одну проверку.
      if (path.dirname(target) !== UPLOAD_DIR) {
        fail(res, 400, 'INVALID_NAME', 'Недопустимое имя файла.');
        return;
      }
      await fs.writeFile(target, parsed.buffer);

      res.json({
        ok: true,
        asset: {
          name: parsed.name,
          url: `/api/tiles/assets/${parsed.name}`,
          bytes: parsed.buffer.length,
          source: 'upload',
        },
      });
    })
  );

  /**
   * Раздача загруженного арта. Без авторизации: картинку тянет <img> и текстурный загрузчик
   * pixi у КАЖДОГО игрока, а заголовки они не ставят. Секрета в файле нет — это тайл карты.
   */
  app.get('/api/tiles/assets/:name', route(async (req, res) => {
    const name = String(req.params.name ?? '');
    const ext = path.extname(name).toLowerCase();
    if (!UPLOAD_NAME_RE.test(name) || !ALLOWED_EXT[ext]) {
      fail(res, 400, 'INVALID_NAME', 'Недопустимое имя файла.');
      return;
    }
    const file = path.join(UPLOAD_DIR, name);
    if (path.dirname(file) !== UPLOAD_DIR) {
      fail(res, 400, 'INVALID_NAME', 'Недопустимое имя файла.');
      return;
    }
    let data;
    try {
      data = await fs.readFile(file);
    } catch {
      fail(res, 404, 'NOT_FOUND', 'Файл не найден.');
      return;
    }
    res.setHeader('Content-Type', ALLOWED_EXT[ext]);
    /*
     * Кеш короткий и обязателен к перепроверке: файл могут перезаписать тем же именем из
     * админки, и вечный кеш оставил бы игроков со старой картинкой до перезагрузки браузера.
     */
    res.setHeader('Cache-Control', 'public, max-age=60, must-revalidate');
    res.send(data);
  }));
}
