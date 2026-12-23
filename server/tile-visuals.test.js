import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import { describe, expect, it } from 'vitest';
import {
  LIMITS,
  MAX_PRESET_NAME,
  MAX_TUNING_TEXT,
  MAX_UPLOAD_BYTES,
  autoPresetName,
  movedTileRedirect,
  normalizeEntriesPayload,
  normalizeEntry,
  normalizePresetName,
  normalizeTuningPayload,
  normalizeUpload,
} from './tile-visuals.js';

/** Минимальный валидный PNG-заголовок: сигнатура — единственное, что проверяет сервер. */
const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('запись о тайле', () => {
  it('принимает свой путь к картинке и загоняет числа в границы', () => {
    const entry = normalizeEntry('deposit:oil', {
      art: '/tiles/tile_oil_lake.png',
      scale: 99,
      offsetX: -99,
      offsetY: 0.25,
      opacity: 0,
      hidden: false,
    });
    expect(entry).toEqual({
      key: 'deposit:oil',
      art: '/tiles/tile_oil_lake.png',
      glyph: null,
      color: null,
      scale: LIMITS.scaleMax,
      offsetX: -LIMITS.offsetMax,
      offsetY: 0.25,
      opacity: LIMITS.opacityMin,
      hidden: false,
    });
  });

  it('принимает картинку, загруженную через админку', () => {
    const entry = normalizeEntry('building:base', { art: '/api/tiles/assets/my_tile.png' });
    expect(entry?.art).toBe('/api/tiles/assets/my_tile.png');
  });

  it('отвергает чужой хост и data: — картинку тянет каждый игрок', () => {
    expect(normalizeEntry('deposit:oil', { art: 'https://example.com/x.png' })).toBeNull();
    expect(normalizeEntry('deposit:oil', { art: 'data:image/png;base64,AAAA' })).toBeNull();
    expect(normalizeEntry('deposit:oil', { art: '/tiles/../../etc/passwd' })).toBeNull();
  });

  it('отвергает ключ не того формата', () => {
    expect(normalizeEntry('oil', {})).toBeNull();
    expect(normalizeEntry('weapon:oil', {})).toBeNull();
    expect(normalizeEntry('deposit:Нефть', {})).toBeNull();
  });
});

describe('тело сохранения', () => {
  it('одна плохая запись отменяет всё сохранение целиком', () => {
    const result = normalizeEntriesPayload({
      entries: {
        'deposit:oil': { scale: 1 },
        'плохой ключ': { scale: 1 },
      },
    });
    expect(result.error).toBe('INVALID_ENTRY');
    expect(result.entries).toBeUndefined();
  });

  it('пустой набор — это валидное «сбросить всё к значениям по умолчанию»', () => {
    expect(normalizeEntriesPayload({ entries: {} })).toEqual({ entries: [] });
  });

  it('не-объект отвергается', () => {
    expect(normalizeEntriesPayload({ entries: [] }).error).toBe('INVALID_ENTRIES');
    expect(normalizeEntriesPayload({}).error).toBe('INVALID_ENTRIES');
  });
});

describe('загрузка картинки', () => {
  it('принимает data:URL из FileReader', () => {
    const result = normalizeUpload({
      name: 'tile_gas.png',
      data: `data:image/png;base64,${PNG_HEADER.toString('base64')}`,
    });
    expect(result.error).toBeUndefined();
    expect(result.name).toBe('tile_gas.png');
    expect(result.buffer.subarray(0, 4)).toEqual(PNG_HEADER.subarray(0, 4));
  });

  it('имя с путём отвергается — файл ляжет в общий каталог', () => {
    const data = PNG_HEADER.toString('base64');
    expect(normalizeUpload({ name: '../evil.png', data }).error).toBe('INVALID_NAME');
    expect(normalizeUpload({ name: 'a/b.png', data }).error).toBe('INVALID_NAME');
  });

  it('расширение и содержимое проверяются оба', () => {
    expect(normalizeUpload({ name: 'x.svg', data: PNG_HEADER.toString('base64') }).error).toBe(
      'INVALID_FORMAT',
    );
    expect(
      normalizeUpload({ name: 'x.png', data: Buffer.from('<script>').toString('base64') }).error,
    ).toBe('NOT_AN_IMAGE');
  });

  it('слишком большой файл отвергается до записи на диск', () => {
    const big = Buffer.concat([PNG_HEADER, Buffer.alloc(MAX_UPLOAD_BYTES)]);
    expect(normalizeUpload({ name: 'big.png', data: big.toString('base64') }).error).toBe(
      'FILE_TOO_LARGE',
    );
  });
});

describe('названия сохранённых конфигураций', () => {
  it('обрезают пробелы и управляющие символы', () => {
    expect(normalizePresetName('  Тёмный песок\n ')).toBe('Тёмный песок');
  });

  it('пустое имя — это «без названия», а не ошибка: снимок получит имя по дате', () => {
    expect(normalizePresetName('   ')).toBeNull();
    expect(normalizePresetName(undefined)).toBeNull();
    expect(normalizePresetName(42)).toBeNull();
  });

  it('длинное имя обрезается, а не отклоняется', () => {
    expect(normalizePresetName('я'.repeat(500))).toHaveLength(MAX_PRESET_NAME);
  });

  it('имя автоснимка читается человеком и не зависит от локали окружения', () => {
    expect(autoPresetName(new Date(2026, 7, 20, 9, 5))).toBe('Снимок 20.08.2026 09:05');
  });
});

describe('иконки интерфейса', () => {
  it('ключом иконки может быть эмодзи: именно его компонент передаёт в GameIcon', () => {
    const entry = normalizeEntry('icon:⚡', { glyph: 'bolt', color: '#ff8800' });
    expect(entry?.key).toBe('icon:⚡');
    expect(entry?.glyph).toBe('bolt');
    expect(entry?.color).toBe('#ff8800');
  });

  it('непригодные значок и цвет отклоняют запись, а не «чинятся» молча', () => {
    expect(normalizeEntry('icon:⚡', { glyph: 'a b; drop table' })).toBeNull();
    expect(normalizeEntry('icon:⚡', { color: 'red' })).toBeNull();
    expect(normalizeEntry('icon:⚡', { color: '#12345' })).toBeNull();
  });

  it('пробел в ключе иконки не проходит', () => {
    expect(normalizeEntry('icon:два слова', {})).toBeNull();
  });
});

describe('параметры игры', () => {
  it('числа и строки проходят как есть', () => {
    const result = normalizeTuningPayload({
      tuning: {
        'combat.wave_interval_seconds': 60,
        'color.ui.ink.50': '#ffffff',
        'building.miner_mk1.name': 'Шахта',
      },
    });
    expect(result).toEqual({
      tuning: {
        'combat.wave_interval_seconds': 60,
        'color.ui.ink.50': '#ffffff',
        'building.miner_mk1.name': 'Шахта',
      },
    });
  });

  // Старый клиент параметров не присылает: его сохранение не должно стирать правки баланса.
  it('нет поля tuning — «не трогать», а не «очистить»', () => {
    expect(normalizeTuningPayload({ entries: {} })).toEqual({ tuning: null });
    expect(normalizeTuningPayload({ entries: {}, tuning: null })).toEqual({ tuning: null });
    expect(normalizeTuningPayload({ tuning: {} })).toEqual({ tuning: {} });
  });

  it('не число и не строка — отказ целиком', () => {
    expect(normalizeTuningPayload({ tuning: { a: true } }).error).toBe('INVALID_TUNING_VALUE');
    expect(normalizeTuningPayload({ tuning: { a: { x: 1 } } }).error).toBe('INVALID_TUNING_VALUE');
    expect(normalizeTuningPayload({ tuning: { a: Number.NaN } }).error).toBe('INVALID_TUNING_VALUE');
    expect(normalizeTuningPayload({ tuning: [1, 2] }).error).toBe('INVALID_TUNING');
  });

  it('ключ с пробелом или слэшем не проходит', () => {
    expect(normalizeTuningPayload({ tuning: { 'два слова': 1 } }).error).toBe('INVALID_TUNING_KEY');
    expect(normalizeTuningPayload({ tuning: { '../etc': 1 } }).error).toBe('INVALID_TUNING_KEY');
  });

  it('длинный текст отклоняется, управляющие символы вырезаются', () => {
    expect(normalizeTuningPayload({ tuning: { t: 'x'.repeat(MAX_TUNING_TEXT + 1) } }).error).toBe(
      'INVALID_TUNING_VALUE',
    );
    expect(normalizeTuningPayload({ tuning: { t: 'a\u0007b\nc' } }).tuning).toEqual({ t: 'ab\nc' });
  });

  // Фон интерфейса стоит в url("…") у каждого игрока: чужой адрес — запрос к чужому серверу.
  it('фон интерфейса — только собственный файл игры', () => {
    const bg = (value) => normalizeTuningPayload({ tuning: { 'ui.background.image': value } });
    expect(bg('/api/tiles/assets/space-01.webp')).toEqual({ tuning: { 'ui.background.image': '/api/tiles/assets/space-01.webp' } });
    expect(bg('')).toEqual({ tuning: { 'ui.background.image': '' } });
    expect(bg('https://evil.example/x.png').error).toBe('INVALID_TUNING_VALUE');
    expect(bg('/tiles/a.png") , url("https://evil.example/t.png').error).toBe('INVALID_TUNING_VALUE');
    // Остальные тексты сервер по-прежнему не толкует: стиль из будущей версии проходит.
    expect(normalizeTuningPayload({ tuning: { 'ui.style': 'neon' } })).toEqual({ tuning: { 'ui.style': 'neon' } });
  });
});

describe('плитки, переехавшие в WebP (аудит 12.2026, п. 85)', () => {
  it('старый адрес ведёт на новый файл, настоящий PNG и чужие имена не задеты', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'плитки '));
    writeFileSync(path.join(dir, 'moved.webp'), 'webp');
    writeFileSync(path.join(dir, 'both.webp'), 'webp');
    writeFileSync(path.join(dir, 'both.png'), 'png');
    const app = express();
    app.use('/tiles', express.static(dir, { fallthrough: true }));
    app.use('/tiles', movedTileRedirect(dir));
    app.use((_req, res) => res.status(404).send('нет'));
    const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const get = async (name) => {
      const r = await fetch(`http://127.0.0.1:${server.address().port}/tiles/${name}`);
      return { status: r.status, path: new URL(r.url).pathname, text: await r.text() };
    };
    try {
      expect(await get('moved.png')).toEqual({ status: 200, path: '/tiles/moved.webp', text: 'webp' });
      expect(await get('both.png')).toEqual({ status: 200, path: '/tiles/both.png', text: 'png' });
      expect(await get('missing.png')).toMatchObject({ status: 404, path: '/tiles/missing.png' });
      expect(await get('..%2Fmoved.png')).toMatchObject({ status: 404 });
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
