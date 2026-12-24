/**
 * ПРОВЕРКА МАССОВОСТИ (docs/CHARACTERS_PLAN.md, раздел 8): сто виртуальных игроков против настоящего сервера.
 *
 *   createdb mygame_load && pg_dump --no-owner "$DATABASE_URL" | psql -q mygame_load
 *   LOAD_DATABASE_URL=postgres://…/mygame_load node tools/load-test/run.mjs --players=100 --seconds=60
 *
 *   --storm    все открывают страницу и вводят пароль в одну секунду. Строже жизни: после выкатки вкладки возвращаются
 *              без пароля (--restart). На macOS очередь подключений не длиннее 128, поэтому здесь бывают ECONNRESET
 *   --restart  посреди игры сервер останавливают и поднимают: что подтверждено, обязано уцелеть
 *
 * Дольше минуты гонять стоит только ради памяти: в отчёте она отдельно за первую и последнюю треть.
 *
 * Только на КОПИИ базы: инструмент сам поднимает сервер, заводит игроков и двигает деньги. Базу, в названии которой
 * нет слова load, он не откроет. Код выхода 1 — цель не достигнута или что-то потеряно.
 */
import { spawn } from 'node:child_process';
import { createWriteStream, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { findLosses, preparePlayers } from './database.mjs';
import { createPlayer } from './player.mjs';

const { values: options } = parseArgs({
  options: {
    players: { type: 'string', default: '100' }, seconds: { type: 'string', default: '60' }, port: { type: 'string', default: '8299' },
    storm: { type: 'boolean', default: false }, restart: { type: 'boolean', default: false },
  },
});
const [count, seconds, port] = [options.players, options.seconds, options.port].map(Number);
/** Цель плана: 95 % запросов быстрее 300 мс. */
const TARGET_MS = 300;

const databaseUrl = process.env.LOAD_DATABASE_URL;
if (!databaseUrl || !/load/i.test(new URL(databaseUrl).pathname)) {
  console.error('Нужна LOAD_DATABASE_URL — копия базы, в названии которой есть «load». На настоящей базе проверку не запускают.');
  process.exit(2);
}

const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const logPath = join(tmpdir(), `mygame-load-${port}.log`);
const log = createWriteStream(logPath);
const probes = [];

async function startServer() {
  const child = spawn(process.execPath, ['--import', './tools/load-test/probe.mjs', 'server/index.js'], {
    cwd: new URL('../..', import.meta.url),
    // Адрес игрока берём из заголовка: лимиты считают на адрес, а настоящие сто игроков приходят с разных.
    env: { ...process.env, DATABASE_URL: databaseUrl, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production', TRUST_PROXY: '1', DEEPSEEK_API_KEY: '', SMTP_URL: '' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  child.on('message', ({ probe }) => probes.push(probe));
  for (let i = 0; i < 200; i += 1) {
    if (child.exitCode !== null) throw new Error(`сервер не поднялся, журнал: ${logPath}`);
    if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) return child;
    await sleep(100);
  }
  throw new Error(`сервер не ответил за 20 секунд, журнал: ${logPath}`);
}
async function stopServer(child) {
  const gone = new Promise((resolve) => child.once('exit', resolve));
  child.kill('SIGINT');
  await gone;
}

const percentile = (sorted, share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
const ms = (value) => String(Math.round(value)).padStart(6);

const pool = new pg.Pool({ connectionString: databaseUrl, max: 4 });
let server = await startServer(); // первый запуск создаёт недостающие таблицы
const players = await preparePlayers(pool, { count, run: Date.now().toString(36) });

const calls = [];
let endsAt = Infinity;
let outage = null;
const closing = new AbortController();
const inOutage = (at) => outage && at >= outage.from && at <= outage.to;
const world = {
  base,
  until: () => endsAt,
  closing: closing.signal,
  assets: [...readFileSync(new URL('../../dist/index.html', import.meta.url), 'utf8').matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]),
  record: (route, took, status, error) => calls.push({ route, took, status, error, at: Date.now() }),
};
const crowd = players.map((who) => createPlayer(who, world));
const ownDelay = monitorEventLoopDelay({ resolution: 10 });
ownDelay.enable();

const rampMs = options.storm ? 0 : Math.min(15_000, count * 100);
const startedAt = Date.now();
probes.length = 0;
endsAt = startedAt + rampMs + seconds * 1000;
console.log(`${count} игроков, ${seconds} с${options.storm ? ', вход разом' : ''}${options.restart ? ', перезапуск посередине' : ''}. Журнал сервера: ${logPath}`);
const games = crowd.map(async (player, i) => { await sleep((i / count) * rampMs); await player.play(); });
if (options.restart) {
  await sleep(rampMs + seconds * 500);
  outage = { from: Date.now(), to: Infinity };
  await stopServer(server);
  server = await startServer();
  outage.to = Date.now();
}
await sleep(Math.max(0, endsAt - Date.now()));
// Рассылка последних сообщений и прощальные автосейвы — потоки закрываем после них.
await sleep(2000);
closing.abort();
await Promise.all(games);
const ownDelayMs = ownDelay.percentile(99) / 1e6;

// ---------------------------------------------------------------- что получилось
/** Отказы, которые бывают и в настоящей игре: ордер успели исполнить до отмены, у новичка ещё нет строки торговца. */
const ORDINARY = new Set(['ORDER_NOT_ACTIVE', 'TRADER_NOT_FOUND']);
const failed = (c) => c.status === 0 || (c.status >= 400 && !ORDINARY.has(c.error));
/** Проверка кончается у всех сразу, и прощальные автосейвы приходят разом — это отдельный случай, а не обычная игра. */
const farewell = new Set(calls.filter((c) => c.at - c.took >= endsAt - 50));
/** Десять секунд после перезапуска: все вкладки переподключаются в один миг и перечитывают пропущенное. */
const inRecovery = (at) => outage && at > outage.to && at <= outage.to + 10_000;
const recovery = calls.filter((c) => inRecovery(c.at) && !farewell.has(c));
const usual = calls.filter((c) => !inOutage(c.at) && !inRecovery(c.at) && !farewell.has(c));
const byRoute = Map.groupBy(usual, (c) => c.route);
const row = (name, list) => {
  const took = list.map((c) => c.took).sort((a, b) => a - b);
  const bad = list.filter(failed);
  const refusals = Object.entries(Object.groupBy(list.filter((c) => c.status >= 400 || c.status === 0), (c) => `${c.status} ${c.error ?? ''}`.trim()))
    .map(([code, items]) => `${code}×${items.length}`).join(', ');
  console.log(`${String(list.length).padStart(6)} ${ms(percentile(took, 0.5))} ${ms(percentile(took, 0.95))} ${ms(percentile(took, 0.99))} ${ms(took.at(-1) ?? 0)}  ${name}${refusals ? `  [${refusals}]` : ''}`);
  return { p95: percentile(took, 0.95), bad: bad.length };
};
console.log('\n число    p50    p95    p99   макс  (мс)');
[...byRoute].sort(([, a], [, b]) => b.length - a.length).forEach(([route, list]) => row(route, list));
console.log('');
const total = row('ВСЕГО', usual);
const slow = usual.filter((c) => c.took > TARGET_MS).length;
console.log('\nВсе вышли в одну секунду:');
const goodbye = row('прощальный автосейв', [...farewell].filter((c) => c.route === 'PUT /api/saves'));
if (outage) console.log('\nДесять секунд после перезапуска:');
const back = outage ? row('переподключение', recovery) : { p95: 0, bad: 0 };

const peak = (key) => Math.max(...probes.map((p) => p[key]));
const mean = (key, list = probes) => list.reduce((sum, p) => sum + p[key], 0) / list.length;
const third = Math.ceil(probes.length / 3);
console.log(`\nЗапросов в секунду: ${(usual.length / ((Date.now() - startedAt) / 1000)).toFixed(0)}; медленнее ${TARGET_MS} мс: ${slow} (${((slow / usual.length) * 100).toFixed(2)} %).`);
console.log(`Сервер: память до ${peak('rssMb').toFixed(0)} МБ (в среднем ${mean('rssMb', probes.slice(0, third)).toFixed(0)} в первой трети, ${mean('rssMb', probes.slice(-third)).toFixed(0)} в последней), процессор ${mean('cpuPercent').toFixed(0)} % (до ${peak('cpuPercent').toFixed(0)} %), задержка цикла p99 до ${peak('loopP99Ms').toFixed(0)} мс, худшая ${peak('loopMaxMs').toFixed(0)} мс.`);
console.log(`База: занято соединений до ${peak('busy')}, в очереди до ${peak('waiting')}.`);
console.log(`Генератор: задержка цикла p99 ${ownDelayMs.toFixed(0)} мс — на столько могут врать измеренные времена.`);

/** Сообщение обязано дойти каждому, чей поток был открыт секунду до него и секунду после. */
let expected = 0;
let lost = 0;
const delays = [];
for (const { key, guildId, at } of crowd.flatMap((p) => p.acked.chat)) {
  for (const listener of crowd) {
    if (guildId && listener.who.guildId !== guildId) continue;
    if (!listener.streamOpen.some(({ from, to }) => from < at - 1000 && to > at + 1000)) continue;
    expected += 1;
    if (listener.heard.has(key)) delays.push(listener.heard.get(key) - at);
    else lost += 1;
  }
}
delays.sort((a, b) => a - b);
console.log(`Чат: ${crowd.reduce((n, p) => n + p.acked.chat.length, 0)} сообщений, доставок ${expected}, не дошло ${lost}, позже ответа отправителю на ${percentile(delays, 0.95)} мс (p95).`);
if (outage) console.log(`Перезапуск: сервера не было ${((outage.to - outage.from) / 1000).toFixed(1)} с, запросов без ответа ${calls.filter((c) => inOutage(c.at) && failed(c)).length}.`);

const losses = await findLosses(pool, crowd);
const sum = (key) => crowd.reduce((n, p) => n + (Array.isArray(p.acked[key]) ? p.acked[key].length : p.acked[key]), 0);
console.log(`Подтверждено: автосейвов ${sum('mark')}, ордеров ${sum('orders')}, сделок ${sum('trades')}, взносов в сейф ${sum('vaultOps')}, в казну ${sum('deposits')} ₡.`);
console.log(losses.length === 0 ? 'Потерянных записей нет.' : `ПОТЕРЯНО:\n${losses.join('\n')}`);
const idle = crowd.filter((p) => !p.slotId).length;
if (idle > 0) console.log(`Не вошли в игру: ${idle}.`);

await stopServer(server);
await pool.end();
const reached = total.p95 < TARGET_MS && total.bad === 0 && goodbye.bad === 0 && back.p95 < TARGET_MS && back.bad === 0 && lost === 0 && losses.length === 0 && idle === 0;
console.log(reached ? '\nЦЕЛЬ ДОСТИГНУТА' : '\nЦЕЛЬ НЕ ДОСТИГНУТА');
process.exit(reached ? 0 : 1);
