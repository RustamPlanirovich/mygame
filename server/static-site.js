/**
 * Раздача собранной игры в production и сведения о сборке.
 *
 * ФАЙЛЫ СБОРКИ (/assets/*) И СТРАНИЦЫ ОТДАЮТСЯ ПО РАЗНЫМ ПРАВИЛАМ (аудит 12.2026, пп. 8 и 92):
 *   - в имени файла — хеш содержимого, поэтому он кэшируется навсегда;
 *   - которого нет — тот 404. Раньше на него отвечал SPA-fallback: index.html с кодом 200. Вкладка,
 *     открытая до выкатки, получала страницу вместо модуля и падала целиком, а с вечным кэшем
 *     браузер ещё и запомнил бы HTML под именем скрипта;
 *   - index.html всегда перепроверяется, иначе браузер звал бы файлы прошлой сборки.
 * Файлы прошлых сборок ещё неделю лежат в той же папке: их переносит tools/publish-dist.mjs.
 */

import { access, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import express from 'express';

const NO_CACHE = 'no-cache';

const PACKABLE = /^[\w-][\w.-]*\.(js|css)$/;
/** Меньшее сжимать незачем — как и в общем сжатии ответов (http-middleware.js). */
const PACK_FROM = 1024;
const { BROTLI_PARAM_QUALITY: QUALITY, BROTLI_PARAM_SIZE_HINT: SIZE_HINT } = zlib.constants;
const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

/**
 * Файлы сборки сжимаются один раз и отдаются из памяти (bigplan 70).
 *
 * Общее сжатие делало это на каждый запрос: открытие игры — около 150 мс работы процессора, а сто игроков,
 * вошедших разом, ждали страницу больше секунды — и вход вместе с ней, потому что пароли проверяют те же четыре
 * потока. Раз сжимаем однажды, можно и лучше: степень 9 вместо 4 — это на 12 % меньше скачивать.
 *
 * Файл всё же проверяем на диске: через неделю после выкатки его убирают, и тогда честный ответ — 404.
 */
function packedAssets(dir) {
  const packed = new Map();
  const pack = async (file, encoding) => {
    const body = await readFile(file);
    return encoding === 'br' ? brotli(body, { params: { [QUALITY]: 9, [SIZE_HINT]: body.length } }) : gzip(body, { level: 9 });
  };

  return async (req, res, next) => {
    const name = req.path.slice(1);
    const accepted = String(req.headers['accept-encoding'] ?? '');
    const encoding = /\bbr\b/.test(accepted) ? 'br' : /\bgzip\b/.test(accepted) ? 'gzip' : null;
    if (req.method !== 'GET' || !encoding || req.headers.range || !PACKABLE.test(name)) return next();

    const file = path.join(dir, name);
    const info = await stat(file).catch(() => null);
    if (!info?.isFile() || info.size < PACK_FROM) return next();

    const key = `${encoding} ${name} ${info.size} ${info.mtimeMs}`;
    // Храним обещание, а не результат: сто одновременных запросов ждут одного сжатия.
    if (!packed.has(key)) packed.set(key, pack(file, encoding));
    let body;
    try {
      body = await packed.get(key);
    } catch {
      packed.delete(key);
      return next();
    }
    res.set({
      'Content-Encoding': encoding,
      'Content-Length': String(body.length),
      'Cache-Control': 'public, max-age=31536000, immutable',
      Vary: 'Accept-Encoding',
    });
    res.type(path.extname(name)).end(body);
  };
}

export function serveStaticSite(app, { distDir, deployPage }) {
  /*
   * Карты кода (.map) не раздаём (bigplan.md, пункт 34).
   *
   * Собирать их полезно: без них присланный игроком стектрейс нечитаем, и разобрать его локально
   * больше нечем (серверного сбора ошибок в проекте нет). Но раздавать наружу — значит выкладывать
   * полные исходники проекта: любой запрос вида /assets/index-*.js.map отдавал 2.8 МБ кода.
   *
   * Поэтому: vite собирает карты в режиме 'hidden' (ссылки `sourceMappingURL` в бандлах нет),
   * а этот обработчик закрывает и прямой доступ. Файлы остаются на диске рядом со сборкой —
   * ровно там, где они нужны для разбора стектрейса.
   */
  app.get(/\.map$/, (_req, res) => {
    res.status(404).json({ ok: false, error: 'NOT_FOUND' });
  });

  app.use('/assets', packedAssets(path.join(distDir, 'assets')));
  app.use('/assets', express.static(path.join(distDir, 'assets'), { index: false, redirect: false, immutable: true, maxAge: '1y' }));
  app.use('/assets', (_req, res) => {
    // no-store: в миг подмены dist файла может не быть, и этот отказ не должен пережить выкатку.
    res.status(404).set('Cache-Control', 'no-store').type('text').send('Файл сборки не найден. Обновите страницу.');
  });

  app.use(
    express.static(distDir, {
      setHeaders(res, file) {
        if (path.extname(file) === '.html' || path.basename(file) === 'build.json') res.setHeader('Cache-Control', NO_CACHE);
      },
    })
  );

  app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'), { headers: { 'Cache-Control': NO_CACHE } }, (err) => {
      if (!err || res.headersSent || res.writableEnded) return;
      /*
       * ENOENT здесь означает не «страницы нет», а «идёт сборка»: vite чистит dist/ ПЕРЕД
       * сборкой, и старый процесс всё это время раздаёт пустую папку. Наблюдалось живьём
       * (07.08.2026): ENOENT на '/' и '/favicon.ico' прилетал в замыкающий обработчик и уходил
       * в лог как «необработанная ошибка» со стеком — при том что сервер был полностью исправен.
       *
       * 503 + Retry-After, а не 404: 404 говорит клиенту и мониторингу «такой страницы не
       * существует», после чего браузер закеширует отказ, а мы будем искать несуществующий
       * сломанный маршрут. Сборка теперь идёт в dist.next со свопом (tools/publish-dist.mjs),
       * так что окно — миллисекунды, но раз оно есть, объясняться оно должно честно.
       */
      console.warn(`[server] SPA-fallback: dist/index.html недоступен (${err.code ?? err.message})`);
      res.setHeader('Retry-After', '5');
      res.setHeader('Cache-Control', 'no-store');
      res.status(503).type('html').send(deployPage);
    });
  });
}

/** Файлы сборки, без которых страница не откроется, — всё, что подключает index.html. */
export function assetsOf(html) {
  return [...html.matchAll(/(?:src|href)="\/(assets\/[^"?#]+)"/g)].map((m) => m[1]);
}

/**
 * Главный файл страницы. Имя содержит хеш всего кода: другое имя — другая игра. По нему открытая вкладка узнаёт о
 * выкатке (bigplan 77); дата сборки не годится — пересборка того же кода меняет её, а обновляться незачем.
 */
export function entryOf(html) {
  const tag = html.match(/<script\b[^>]*\btype="module"[^>]*>/)?.[0] ?? '';
  return tag.match(/\bsrc="\/(assets\/[^"?#]+)"/)?.[1] ?? null;
}

/**
 * Целостность сборки для /api/health: есть ли index.html и всё, что он подключает, и из какого
 * коммита она собрана (build.json пишет tools/publish-dist.mjs).
 *
 * Ответ живёт несколько секунд: маршрут открыт всем, читать диск на каждый запрос незачем.
 */
export function createBuildInfo(distDir, { cacheMs = 5_000 } = {}) {
  let cached = null;
  let cachedAt = 0;

  const load = async () => {
    const meta = await readFile(path.join(distDir, 'build.json'), 'utf8').then(JSON.parse).catch(() => ({}));
    const info = { ok: false, missing: [], commit: meta.commit ?? null, builtAt: meta.builtAt ?? null, entry: null };
    const html = await readFile(path.join(distDir, 'index.html'), 'utf8').catch(() => null);
    if (html === null) return { ...info, missing: ['index.html'] };
    for (const file of assetsOf(html)) {
      const exists = await access(path.join(distDir, file)).then(() => true, () => false);
      if (!exists) info.missing.push(file);
    }
    return { ...info, entry: entryOf(html), ok: info.missing.length === 0 };
  };

  return {
    async read() {
      if (!cached || Date.now() - cachedAt > cacheMs) {
        cached = await load();
        cachedAt = Date.now();
      }
      return cached;
    },
  };
}
