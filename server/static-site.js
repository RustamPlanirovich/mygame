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

import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import express from 'express';

const NO_CACHE = 'no-cache';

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
    const info = { ok: false, missing: [], commit: meta.commit ?? null, builtAt: meta.builtAt ?? null };
    const html = await readFile(path.join(distDir, 'index.html'), 'utf8').catch(() => null);
    if (html === null) return { ...info, missing: ['index.html'] };
    for (const file of assetsOf(html)) {
      const exists = await access(path.join(distDir, file)).then(() => true, () => false);
      if (!exists) info.missing.push(file);
    }
    return { ...info, ok: info.missing.length === 0 };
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
