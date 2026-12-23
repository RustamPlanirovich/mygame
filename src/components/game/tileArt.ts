import * as PIXI from 'pixi.js';
import { noteTextureReady } from '../ui/icons/textureCache';

/* ==========================================================================
   ЗАГРУЗКА ТАЙЛОВОГО АРТА (грунт, месторождения)

   ПОЧЕМУ ПРОЗРАЧНЫЕ ПОЛЯ НЕ СРЕЗАЮТСЯ
   Сначала загрузчик искал bounding box непрозрачных пикселей и растягивал на клетку ЕГО.
   Выглядело это как «прозрачность обрезается при загрузке»: у нефти рисунок широкий и после
   обрезки упирался в края клетки, у хрома — высокий и оставлял поля по бокам, хотя оба файла
   отданы одним холстом 1024×1024 и одним размером.

   Всё содержимое холста — КООРДИНАТЫ. Художник рисует ассет на том же холсте, где лежит тайл
   грунта, и поля решают, где рисунок стоит относительно плитки и насколько с неё свисает
   (газовый фонтан — выше клетки, лужа нефти — в край плитки). Срезать поля значит выбросить
   эти координаты. Поэтому картинка кладётся на клетку целиком, как есть, а масштаб ей задаёт
   РАМКА ГРУНТА на холсте, а не собственный bounding box (см. `frame` и terrainTexture.ts).

   ИСКЛЮЧЕНИЕ — ГРУНТ (trim: true)
   Подложке поля нужны наоборот: её верхняя грань обязана лечь ровно в клетку встык с
   соседями, иначе между плитками появятся щели. Там прозрачные поля срезаются осознанно,
   см. terrainTexture.ts.

   ПОЧЕМУ ЗДЕСЬ ЖЕ ПРОПОРЦИИ
   Размер спрайту задаёт клетка, а арт не обязан быть квадратным (обрезанный грунт — не
   квадрат, да и художник может прислать прямоугольный файл). Возвращаем отношение сторон,
   чтобы вызывающий вписал рисунок в клетку, не растянув его.

   ПОЧЕМУ ХОЛСТ ОГРАНИЧЕН ПО СТОРОНЕ
   Клетка — 48 px при zoom 1, исходники приходят по 1024×1024. Без ограничения каждая
   картинка занимала бы 4 МБ видеопамяти плюс мипмапы, а на карте их десятки. MAX_SIDE
   с запасом перекрывает максимальный зум.
   ========================================================================== */

export type TileArt = {
  texture: PIXI.Texture;
  /** Высота арта, делённая на ширину. */
  aspect: number;
  /**
   * Какую долю ширины холста файла занял видимый рисунок. У необрезанного арта это 1 (холст
   * и есть рисунок), у обрезанного грунта — доля плитки в холсте. Именно она превращает
   * «размер в долях клетки» в пиксели для остальных ассетов: их холст обязан лечь так же,
   * как лёг холст грунта, иначе рисунки разъедутся с плиткой.
   */
  frame: number;
  /**
   * Тот же рисунок обычным canvas. Нужен редактору тайлов: он показывает превью средствами
   * DOM и обязан показывать РОВНО то, что окажется на карте (включая обрезку грунта).
   */
  canvas: HTMLCanvasElement;
};

export type TileArtOptions = {
  /** Срезать прозрачные поля (только грунт, см. шапку файла). */
  trim?: boolean;
};

/**
 * Ниже этой альфы пиксель считается полем, а не рисунком: у сглаженного края тайла есть
 * длинный хвост почти прозрачных пикселей, и порог в ноль растянул бы bounding box обратно
 * почти на весь холст.
 */
const ALPHA_CUTOFF = 8;

/** Потолок стороны текстуры в пикселях. */
const MAX_SIDE = 512;

const cache = new Map<string, TileArt>();
const inFlight = new Map<string, Promise<TileArt | null>>();

/** Ключ кеша: один и тот же файл может понадобиться и целиком, и обрезанным. */
function cacheKey(url: string, trim: boolean): string {
  return trim ? `${url}#trim` : url;
}

type Box = { x: number; y: number; w: number; h: number };

/** Bounding box непрозрачных пикселей. null — картинка пустая или canvas недоступен. */
function alphaBox(img: HTMLImageElement): Box | null {
  const w = img.naturalWidth;
  const h = img.naturalHeight;

  const src = document.createElement('canvas');
  src.width = w;
  src.height = h;
  // willReadFrequently: единственное, что мы делаем с этим холстом, — читаем пиксели.
  const srcCtx = src.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) return null;
  srcCtx.drawImage(img, 0, 0);

  const { data } = srcCtx.getImageData(0, 0, w, h);
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] <= ALPHA_CUTOFF) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/**
 * Кусок картинки на отдельном холсте, уменьшенный до MAX_SIDE. Альфа сохраняется: холст
 * создаётся прозрачным и ничем не заливается, а `drawImage` кладёт пиксели как есть.
 */
function toCanvas(img: HTMLImageElement, box: Box): HTMLCanvasElement | null {
  const k = Math.min(1, MAX_SIDE / Math.max(box.w, box.h));
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(box.w * k));
  out.height = Math.max(1, Math.round(box.h * k));
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, box.x, box.y, box.w, box.h, 0, 0, out.width, out.height);
  return out;
}

/**
 * Готовый тайл или null, пока картинка не декодирована (либо файла нет).
 *
 * Уничтоженную текстуру не отдаём: FactoryGrid при размонтировании зовёт
 * `app.destroy({ texture: true })`, и после возврата на карту в кеше остался бы труп —
 * спрайт с ним не рисуется вообще. Сбрасываем кеш и запускаем загрузку заново; кадром позже
 * тайл вернётся на место.
 */
export function getTileArt(url: string, opts: TileArtOptions = {}): TileArt | null {
  const key = cacheKey(url, opts.trim === true);
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.texture.destroyed) {
    cache.delete(key);
    inFlight.delete(key);
    void loadTileArt(url, opts);
    return null;
  }
  return hit;
}

/**
 * Грузит тайл один раз. Отсутствие файла — не ошибка: вызывающий просто ничего не рисует,
 * и карта выглядит как до арта.
 */
export function loadTileArt(url: string, opts: TileArtOptions = {}): Promise<TileArt | null> {
  const trim = opts.trim === true;
  const key = cacheKey(url, trim);
  const hit = getTileArt(url, opts);
  if (hit) return Promise.resolve(hit);
  const pending = inFlight.get(key);
  if (pending) return pending;

  const task = (async () => {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      return null;
    }
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) return null;

    // Без обрезки берём весь холст файла — вместе с прозрачными полями.
    const box = trim ? alphaBox(img) : { x: 0, y: 0, w, h };
    if (!box) return null;
    const canvas = toCanvas(img, box);
    if (!canvas) return null;

    const texture = PIXI.Texture.from(canvas);
    /*
     * Мипмапы обязательны: клетка занимает 48 px при zoom 1 и всего ~14 px при ZOOM_MIN,
     * а исходник — пятисотпиксельный. Без них при отдалении пойдёт рябь и муар.
     * Генерацию делает pixi при загрузке текстуры на GPU, вручную дёргать updateMipmaps
     * не нужно — источник ещё ни разу не загружался.
     */
    texture.source.autoGenerateMipmaps = true;
    texture.source.style.scaleMode = 'linear';

    const art: TileArt = { texture, aspect: box.h / box.w, frame: box.w / w, canvas };
    cache.set(key, art);
    noteTextureReady();
    return art;
  })();

  inFlight.set(key, task);
  return task;
}

/**
 * data:URL рисунка — для превью в DOM. Кешируем: toDataURL на холсте 500×500 стоит
 * миллисекунды, а редактор перерисовывается на каждое движение ползунка.
 */
const dataUrls = new Map<string, string>();

export function tileArtDataUrl(url: string, opts: TileArtOptions = {}): string | null {
  const key = cacheKey(url, opts.trim === true);
  const cached = dataUrls.get(key);
  if (cached) return cached;
  const art = getTileArt(url, opts);
  if (!art) return null;
  const dataUrl = art.canvas.toDataURL('image/png');
  dataUrls.set(key, dataUrl);
  return dataUrl;
}
