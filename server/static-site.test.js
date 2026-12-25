/**
 * Раздача сборки и её публикация (аудит 12.2026, пп. 8, 92, 176).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createBuildInfo, serveStaticSite } from './static-site.js';

const PUBLISH = fileURLToPath(new URL('../tools/publish-dist.mjs', import.meta.url));
const DAY = 24 * 60 * 60 * 1000;
let root, dist, server, base;

const write = (file, text) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};
/** Сборка с главным файлом и общим, который между сборками не меняется. */
const build = (name) => {
  write('dist.next/index.html', `<script type="module" crossorigin src="/assets/index-${name}.js"></script><link href="/assets/common.css">`);
  write(`dist.next/assets/index-${name}.js`, `// ${name}`);
  write('dist.next/assets/common.css', 'body{}');
};
const publish = () => execFileSync(process.execPath, [PUBLISH, root], { stdio: 'pipe' }).toString();
const get = async (path) => {
  const r = await fetch(base + path);
  return { status: r.status, cache: r.headers.get('cache-control'), type: r.headers.get('content-type'), text: await r.text() };
};

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'сборка игры '));
  dist = join(root, 'dist');
  const app = express();
  serveStaticSite(app, { distDir: dist, deployPage: 'обновляем сервер' });
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  rmSync(root, { recursive: true, force: true });
});

describe('раздача', () => {
  it('файл сборки кэшируется навсегда, страница перепроверяется', async () => {
    build('A');
    publish();
    expect(await get('/assets/index-A.js')).toMatchObject({ status: 200, cache: 'public, max-age=31536000, immutable', text: '// A' });
    for (const path of ['/', '/index.html', '/любая/страница']) {
      expect(await get(path)).toMatchObject({ status: 200, cache: 'no-cache' });
    }
  });

  it('отсутствующий файл сборки — 404 без кэша, а не страница с кодом 200', async () => {
    build('A');
    publish();
    const missing = await get('/assets/index-старый.js');
    expect(missing).toMatchObject({ status: 404, cache: 'no-store' });
    expect(missing.type).not.toContain('html');
    expect((await get('/assets/index-A.js.map')).status).toBe(404);
  });

  it('файл сборки сжат по просьбе браузера, без неё — как есть, а убранный с диска из памяти не отдаётся', async () => {
    build('A');
    const code = `// A\n${'const x = 1;\n'.repeat(500)}`;
    write('dist.next/assets/index-A.js', code);
    publish();
    const ask = async (encoding) => {
      const r = await fetch(`${base}/assets/index-A.js`, { headers: { 'Accept-Encoding': encoding } });
      return { status: r.status, encoding: r.headers.get('content-encoding'), vary: r.headers.get('vary'), size: Number(r.headers.get('content-length')),
        cache: r.headers.get('cache-control'), type: r.headers.get('content-type'), same: (await r.text()) === code };
    };
    const cache = 'public, max-age=31536000, immutable';
    for (const [asked, encoding] of [['gzip, deflate, br, zstd', 'br'], ['gzip', 'gzip'], ['gzip, deflate, br, zstd', 'br']]) {
      const answer = await ask(asked);
      expect(answer).toMatchObject({ status: 200, encoding, cache, vary: 'Accept-Encoding', same: true });
      expect(answer.type).toMatch(/javascript/);
      expect(answer.size).toBeLessThan(code.length / 5);
    }
    expect(await ask('identity')).toMatchObject({ status: 200, encoding: null, cache, same: true });

    rmSync(join(dist, 'assets', 'index-A.js'));
    expect((await ask('br')).status).toBe(404);
  });

  it('пока сборки нет — 503 со страницей обновления', async () => {
    expect(await get('/')).toMatchObject({ status: 503, text: 'обновляем сервер' });
  });
});

describe('публикация', () => {
  it('вкладка прошлых сборок находит свои файлы, через неделю они убираются', async () => {
    for (const name of ['A', 'B', 'C']) {
      build(name);
      publish();
    }
    for (const name of ['A', 'B', 'C']) expect((await get(`/assets/index-${name}.js`)).text).toBe(`// ${name}`);
    const list = join(dist, '.retired-assets.json');
    const retired = JSON.parse(readFileSync(list, 'utf8'));
    expect(Object.keys(retired).sort()).toEqual(['index-A.js', 'index-B.js']);

    writeFileSync(list, JSON.stringify({ ...retired, 'index-A.js': Date.now() - 8 * DAY }));
    build('D');
    publish();
    expect((await get('/assets/index-A.js')).status).toBe(404);
    expect((await get('/assets/index-B.js')).status).toBe(200);
    expect((await get('/assets/index-C.js')).status).toBe(200);
  });

  it('сборку без index.html не публикует', () => {
    build('A');
    publish();
    write('dist.next/assets/x.js', '');
    expect(() => publish()).toThrow();
    expect(existsSync(join(dist, 'index.html'))).toBe(true);
  });
});

describe('сведения о сборке для /api/health', () => {
  it('замечает пустую папку и пропавший главный файл', async () => {
    const info = createBuildInfo(dist, { cacheMs: -1 });
    expect(await info.read()).toMatchObject({ ok: false, missing: ['index.html'] });
    build('A');
    publish();
    const good = await info.read();
    expect(good).toMatchObject({ ok: true, missing: [] });
    // По этому имени открытая вкладка узнаёт о выкатке (bigplan 77).
    expect(good.entry).toBe('assets/index-A.js');
    expect(good.builtAt).toBeTruthy();
    rmSync(join(dist, 'assets', 'index-A.js'));
    expect(await info.read()).toMatchObject({ ok: false, missing: ['assets/index-A.js'] });
  });
});
