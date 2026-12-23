import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  collectArtUrls,
  collectOverrides,
  defaultScale,
  defaultTileVisual,
  isDefaultVisual,
  normalizeTileVisual,
  normalizeTileVisuals,
  parseTileVisualKey,
  resolveTileVisual,
  tileVisualKey,
  type TileVisual,
} from './tileVisual';

describe('ключи тайлов', () => {
  it('собираются и разбираются обратно', () => {
    const key = tileVisualKey('deposit', 'natural_gas');
    expect(key).toBe('deposit:natural_gas');
    expect(parseTileVisualKey(key)).toEqual({ kind: 'deposit', id: 'natural_gas' });
  });

  it('мусорный ключ не разбирается — такую запись нельзя ни нарисовать, ни сохранить', () => {
    expect(parseTileVisualKey('deposit:Плохой Ключ')).toBeNull();
    expect(parseTileVisualKey('unknown:oil')).toBeNull();
  });
});

describe('значения по умолчанию', () => {
  it('повторяют прежние размеры рендера: здание 0.6 клетки, месторождение 0.5', () => {
    expect(defaultTileVisual('building:miner_mk1').scale).toBe(0.6);
    expect(defaultTileVisual('deposit:ore').scale).toBe(0.5);
  });

  it('у трёх жил есть готовый арт художника — в штатном размере, без калибровки', () => {
    for (const key of ['deposit:oil', 'deposit:chrome', 'deposit:natural_gas']) {
      expect(defaultTileVisual(key).art).toMatch(/^\/tiles\/.+\.webp$/);
      expect(defaultTileVisual(key).scale).toBe(1);
    }
  });
});

describe('штатный размер при смене картинки', () => {
  /*
   * Единица размера у картинки и у значка разная: у картинки это холст художника
   * (калиброванный по плитке грунта), у значка — доля клетки. Перенос числа между ними и
   * давал «арт вдвое мельче, чем нарисовано».
   */
  it('картинка живёт в единицах холста', () => {
    expect(defaultScale('deposit:oil', true)).toBe(1);
    expect(defaultScale('building:miner_mk1', true)).toBe(1);
  });

  it('значок возвращается к прежним долям клетки', () => {
    expect(defaultScale('deposit:oil', false)).toBe(0.5);
    expect(defaultScale('building:miner_mk1', false)).toBe(0.6);
    expect(defaultScale('special:warning', false)).toBe(0.3);
  });
});

describe('слияние с правкой администратора', () => {
  const custom: TileVisual = {
    art: '/tiles/tile_chrome.png',
    glyph: null,
    color: null,
    scale: 1.4,
    offsetX: 0,
    offsetY: -0.3,
    opacity: 1,
    hidden: false,
  };

  it('правка полностью замещает значение по умолчанию', () => {
    expect(resolveTileVisual('deposit:oil', { 'deposit:oil': custom })).toEqual(custom);
  });

  it('без правки берётся значение по умолчанию', () => {
    expect(resolveTileVisual('deposit:oil', {})).toEqual(defaultTileVisual('deposit:oil'));
  });
});

describe('нормализация', () => {
  it('загоняет значения в допустимые границы, а не отбрасывает запись целиком', () => {
    const fallback = defaultTileVisual('deposit:ore');
    const normalized = normalizeTileVisual(
      { art: '', scale: 999, offsetX: -99, offsetY: 0.5, opacity: 0, hidden: false },
      fallback,
    );
    expect(normalized.art).toBeNull();
    expect(normalized.scale).toBe(6);
    expect(normalized.offsetX).toBe(-4);
    expect(normalized.offsetY).toBe(0.5);
    expect(normalized.opacity).toBe(0.02);
  });

  it('нечисловые значения заменяются прежними, а не NaN', () => {
    const fallback = defaultTileVisual('deposit:ore');
    const normalized = normalizeTileVisual({ scale: Number.NaN } as never, fallback);
    expect(normalized.scale).toBe(fallback.scale);
  });
});

describe('что уходит на сервер', () => {
  it('запись, равная значению по умолчанию, не сохраняется', () => {
    const asDefault = defaultTileVisual('deposit:ore');
    expect(isDefaultVisual('deposit:ore', asDefault)).toBe(true);
    expect(collectOverrides({ 'deposit:ore': asDefault })).toEqual({});
  });

  it('отличие сохраняется целиком', () => {
    const changed = { ...defaultTileVisual('deposit:ore'), scale: 0.9 };
    expect(collectOverrides({ 'deposit:ore': changed })).toEqual({ 'deposit:ore': changed });
  });

  it('чужие ключи в набор не попадают', () => {
    const changed = { ...defaultTileVisual('deposit:ore'), scale: 0.9 };
    expect(collectOverrides({ 'мусор': changed })).toEqual({});
  });
});

describe('список картинок для предзагрузки', () => {
  it('включает арт по умолчанию, пока его не переопределили', () => {
    expect(collectArtUrls({})).toContain('/tiles/tile_oil_lake.webp');
  });

  it('снятая картинка больше не грузится', () => {
    const urls = collectArtUrls({
      'deposit:oil': { ...defaultTileVisual('deposit:oil'), art: null },
    });
    expect(urls).not.toContain('/tiles/tile_oil_lake.webp');
  });

  it('картинка из правки попадает в список', () => {
    const urls = collectArtUrls({
      'building:miner_mk1': {
        ...defaultTileVisual('building:miner_mk1'),
        art: '/api/tiles/assets/my.png',
      },
    });
    expect(urls).toContain('/api/tiles/assets/my.png');
  });
});

describe('плитки в WebP (аудит 12.2026, п. 85)', () => {
  const onDisk = (url: string) => existsSync(fileURLToPath(new URL(`../../../public${url}`, import.meta.url)));

  it('каждая штатная картинка лежит в public', () => {
    for (const url of collectArtUrls({})) expect(onDisk(url), url).toBe(true);
  });

  it('правка с прежним адресом .png показывает ту же плитку, её настройки целы', () => {
    const moved = normalizeTileVisuals({
      'deposit:oil': { ...defaultTileVisual('deposit:oil'), art: '/tiles/tile_oil_lake.png', scale: 1.3 },
      'building:miner_mk1': { ...defaultTileVisual('building:miner_mk1'), art: '/tiles/tile_sand1.png' },
      'deposit:chrome': { ...defaultTileVisual('deposit:chrome'), art: '/tiles/tile_chrome.png' },
      'deposit:natural_gas': { ...defaultTileVisual('deposit:natural_gas'), art: '/tiles/tile_sand_gas.png' },
    });
    expect(moved['deposit:oil']).toEqual({ ...defaultTileVisual('deposit:oil'), scale: 1.3 });
    for (const visual of Object.values(moved)) {
      expect(visual.art).toMatch(/\.webp$/);
      expect(onDisk(visual.art ?? ''), visual.art ?? '').toBe(true);
    }
  });

  it('загруженные и чужие PNG остаются как есть', () => {
    for (const art of ['/api/tiles/assets/tile_chrome.png', '/tiles/my_tile.png']) {
      expect(normalizeTileVisual({ art }, defaultTileVisual('deposit:oil')).art).toBe(art);
    }
  });
});

describe('иконки интерфейса', () => {
  it('ключом иконки может быть эмодзи — именно его компонент передаёт в GameIcon', () => {
    expect(parseTileVisualKey('icon:⚡')).toEqual({ kind: 'icon', id: '⚡' });
    expect(parseTileVisualKey('icon:grid_view')).toEqual({ kind: 'icon', id: 'grid_view' });
  });

  it('пробел в ключе иконки не проходит: такой строки в вызовах не бывает', () => {
    expect(parseTileVisualKey('icon:два слова')).toBeNull();
  });

  it('подмена значка и цвет проверяются, мусор превращается в «как было»', () => {
    const fallback = defaultTileVisual('icon:⚡');
    const ok = normalizeTileVisual({ glyph: 'bolt', color: '#ff8800' }, fallback);
    expect(ok.glyph).toBe('bolt');
    expect(ok.color).toBe('#ff8800');

    const bad = normalizeTileVisual({ glyph: 'rm -rf /', color: 'red' }, fallback);
    expect(bad.glyph).toBeNull();
    expect(bad.color).toBeNull();
  });

  it('размер иконки интерфейса по умолчанию — единица: вёрстка задаёт его сама', () => {
    expect(defaultTileVisual('icon:grid_view').scale).toBe(1);
  });
});
