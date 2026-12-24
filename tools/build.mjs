#!/usr/bin/env node
/**
 * СБОРКА ИГРЫ: vite → карты кода в сторону → подмена dist (`npm run build`).
 *
 * Отдельный скрипт, а не цепочка через && в package.json: цепочка обрывалась на первой ошибке, и
 * недособранная dist.next оставалась на диске до следующей выкатки, а на сервере каждый десяток
 * мегабайт на счету (аудит 12.2026, п. 201). Теперь её убирает и ошибка сборки, и Ctrl+C.
 * После kill -9 убирать некому — остаток уйдёт в начале следующей сборки.
 *
 *   node tools/build.mjs [папка проекта] [программа сборки]     — аргументы нужны тесту
 */
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discardNext, restoreInterrupted } from './dist-store.mjs';

const HOME = fileURLToPath(new URL('..', import.meta.url));
const ROOT = process.argv[2] ?? HOME;
const VITE = process.argv[3] ?? join(HOME, 'node_modules', 'vite', 'bin', 'vite.js');
const tool = (name) => join(HOME, 'tools', name);

const STEPS = [
  [VITE, 'build', '--outDir', 'dist.next', '--emptyOutDir'],
  [tool('stash-sourcemaps.mjs'), 'dist.next', ROOT],
  [tool('publish-dist.mjs'), ROOT],
];

let running = null;
let stopped = null;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    stopped = signal;
    running?.kill(signal);
  });
}

const run = (args) =>
  new Promise((resolve) => {
    running = spawn(process.execPath, args, { cwd: ROOT, stdio: 'inherit' });
    running.on('error', (e) => {
      console.error(`build: ${e.message}`);
      resolve(1);
    });
    running.on('exit', (code) => resolve(code ?? 1));
  });

restoreInterrupted(ROOT);
discardNext(ROOT);
for (const step of STEPS) {
  const code = stopped ? 1 : await run(step);
  if (code === 0 && !stopped) continue;
  discardNext(ROOT);
  console.error(`build: сборка ${stopped ? 'прервана' : 'не удалась'}, dist/ не изменён, недособранное удалено`);
  process.exit(code || 1);
}
