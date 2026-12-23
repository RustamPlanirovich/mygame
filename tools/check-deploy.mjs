#!/usr/bin/env node
/**
 * ПРОВЕРКА ПОСЛЕ ВЫКАТКИ (аудит 12.2026, п. 176).
 *
 * `pm2 startOrReload` сообщает об успехе, как только процесс запущен, — даже если он тут же упал,
 * раздаёт пустую папку или это всё ещё прежняя версия. Скрипт ждёт, пока сервер ответит, что
 * исправен И запущен уже с той сборкой, которая лежит в dist, и завершается с ошибкой, если этого
 * не случилось.
 *
 *   node tools/check-deploy.mjs [адрес]     по умолчанию http://127.0.0.1:$PORT из .env
 */

import dotenv from 'dotenv';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
dotenv.config({ path: join(ROOT, '.env'), quiet: true });

const base = process.argv[2] ?? `http://127.0.0.1:${process.env.PORT ?? 5174}`;
const TIMEOUT_MS = Number(process.env.DEPLOY_CHECK_TIMEOUT_MS) || 90_000;

const expected = JSON.parse(readFileSync(join(ROOT, 'dist', 'build.json'), 'utf8'));
const deadline = Date.now() + TIMEOUT_MS;
let problem = 'сервер не ответил';

/** null — всё в порядке, иначе что не так. */
async function check() {
  const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(10_000) });
  const health = await response.json();
  if (!health.database) return 'база не отвечает';
  if (!health.build?.ok) return `в сборке нет файлов: ${health.build?.missing?.join(', ') || 'неизвестно каких'}`;
  if (health.build.startedBuiltAt !== expected.builtAt) return 'работает ещё прежняя версия, процесс не перезапущен';
  return null;
}

while (Date.now() < deadline) {
  try {
    problem = await check();
  } catch (e) {
    problem = `сервер не отвечает (${e.cause?.code ?? e.message})`;
  }
  if (problem === null) {
    console.log(`check-deploy: игра работает, сборка ${expected.commit ?? 'без коммита'} от ${expected.builtAt}`);
    process.exit(0);
  }
  await new Promise((resolve) => setTimeout(resolve, 1_000));
}

console.error(`check-deploy: выкатка НЕ удалась — ${problem}. Смотрите логи: pm2 logs mygame`);
process.exit(1);
