import { describe, expect, it } from 'vitest';
import {
  LIMITS,
  MAX_PRESET_NAME,
  MAX_UPLOAD_BYTES,
  autoPresetName,
  normalizeEntriesPayload,
  normalizeEntry,
  normalizePresetName,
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
