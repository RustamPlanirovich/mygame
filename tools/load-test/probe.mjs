/**
 * Датчик внутри проверяемого сервера: `node --import ./tools/load-test/probe.mjs server/index.js`.
 *
 * Очередь к базе и задержку цикла событий снаружи не видно: запрос просто отвечает позже. Раз в секунду датчик
 * отправляет их запускающему процессу. Код сервера при этом настоящий, в нём ничего не меняется.
 */
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { poolStats } from '../../server/db.js';

// Проверка нагрузки не должна писать письма, спрашивать платную нейросеть и ходить куда-либо ещё.
const realFetch = globalThis.fetch;
globalThis.fetch = (url, init) => {
  const { hostname } = new URL(typeof url === 'string' || url instanceof URL ? url : url.url);
  if (hostname === '127.0.0.1' || hostname === 'localhost') return realFetch(url, init);
  return Promise.reject(new Error(`проверка нагрузки: запрос наружу закрыт (${hostname})`));
};

const delay = monitorEventLoopDelay({ resolution: 10 });
delay.enable();
let cpu = process.cpuUsage();
let at = process.hrtime.bigint();

const timer = setInterval(() => {
  const now = process.hrtime.bigint();
  const used = process.cpuUsage(cpu);
  const seconds = Number(now - at) / 1e9;
  const { rss, heapUsed } = process.memoryUsage();
  const { total, idle, waiting } = poolStats();
  process.send?.({
    probe: {
      rssMb: rss / 1048576, heapMb: heapUsed / 1048576,
      cpuPercent: ((used.user + used.system) / 1e6 / seconds) * 100,
      // Датчик сам просыпается раз в 10 мс, поэтому в покое здесь около 10.
      loopP99Ms: delay.percentile(99) / 1e6, loopMaxMs: delay.max / 1e6,
      connections: total, busy: total - idle, waiting,
    },
  });
  delay.reset();
  cpu = process.cpuUsage();
  at = now;
}, 1000);
timer.unref();
// Проверка упала или её прервали — сервер без присмотра не оставляем.
process.on('disconnect', () => process.kill(process.pid, 'SIGINT'));
