/**
 * HTTP middleware for running ~100 concurrent players.
 *
 * Zero dependencies — everything here is node:zlib plus plain JS. The three things this adds
 * that the server had none of:
 *
 *   1. RESPONSE COMPRESSION. Save blobs are multi-megabyte JSON and every player pulls one on
 *      load and pushes one every 30s. Uncompressed that is tens of MB/s of egress at 100
 *      players for data that gzips to roughly a tenth of its size.
 *   2. RATE LIMITING. There was none anywhere, including on /api/auth/login (unlimited password
 *      guessing) and on order creation.
 *   3. SECURITY HEADERS + a request timeout, so a stuck upstream cannot pin a socket forever.
 */

import zlib from 'node:zlib';
import { describeError } from './error-detail.js';

/* ==========================================================================
   Response compression
   ========================================================================== */

const COMPRESSIBLE = /^(?:application\/(?:json|javascript|manifest\+json)|text\/|image\/svg\+xml)/i;

/**
 * Ответы, которые НЕЛЬЗЯ копить в буфере, — они не заканчиваются.
 *
 * Это не оптимизация, а исправление отказа. Буферизация ниже держит тело до res.end(); у SSE
 * (`/api/stream`) end() не наступает никогда, поэтому В БРАУЗЕРЕ НЕ УХОДИЛО НИЧЕГО — даже
 * заголовки, потому что Node отправляет их вместе с первой записью в тело. Realtime-канал
 * (чат, чат гильдии, админские начисления, плашки о заказах на бирже) был мёртв целиком.
 *
 * Почему это не заметили раньше: curl без --compressed НЕ шлёт Accept-Encoding, и на нём поток
 * работает идеально. Заголовок шлёт именно браузер — то есть ровно тот клиент, который в
 * тестах не участвовал. Проверка `no-transform` в shouldCompress() уже была, но срабатывала
 * в res.end(), куда поток не доходит; смотреть надо в момент установки заголовков.
 */
const NEVER_BUFFER_TYPE = /^text\/event-stream/i;

/**
 * gzip/deflate/br for responses above a threshold.
 *
 * Implemented by wrapping res.write/res.end rather than piping, because the API sends everything
 * through res.json() in one shot — so there is no stream to pipe and buffering is already what
 * happens. Small bodies are left alone: below ~1KB the CPU and the 20-byte gzip header cost more
 * than they save.
 *
 * Потоковые ответы из этой схемы выпадают и обслуживаются напрямую (см. NEVER_BUFFER_TYPE).
 */
export function compression({ threshold = 1024, level = zlib.constants.Z_DEFAULT_COMPRESSION } = {}) {
  return function compressionMiddleware(req, res, next) {
    const accepted = String(req.headers['accept-encoding'] ?? '');

    // Brotli compresses JSON meaningfully better than gzip but costs more CPU; at level 4 it is
    // roughly gzip-speed. Prefer it when the client offers it.
    let encoding = null;
    if (/\bbr\b/.test(accepted)) encoding = 'br';
    else if (/\bgzip\b/.test(accepted)) encoding = 'gzip';
    else if (/\bdeflate\b/.test(accepted)) encoding = 'deflate';

    if (!encoding || req.method === 'HEAD') return next();

    const chunks = [];
    let length = 0;
    let ended = false;

    const originalWrite = res.write.bind(res);
    const originalEnd = res.end.bind(res);
    const originalSetHeader = res.setHeader.bind(res);
    const originalWriteHead = res.writeHead.bind(res);

    /*
     * ОТКАЗ ОТ БУФЕРИЗАЦИИ ДЛЯ ПОТОКОВ.
     *
     * Возвращаем res.write/res.end как были и отдаём то, что успели накопить. Вызывается в
     * момент, когда стал известен Content-Type: у SSE это res.writeHead() в самом начале,
     * так что копить к этому моменту ещё нечего, и flush ниже — страховка на случай, если
     * тип выставили после первой записи.
     */
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      res.write = originalWrite;
      res.end = originalEnd;
      res.setHeader = originalSetHeader;
      res.writeHead = originalWriteHead;
      if (length > 0) {
        originalWrite(chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, length));
        chunks.length = 0;
        length = 0;
      }
    };

    /** Заголовок велит не трогать тело или объявляет бесконечный поток. */
    const forbidsBuffering = (name, value) => {
      const key = String(name).toLowerCase();
      if (key === 'content-type') return NEVER_BUFFER_TYPE.test(String(value));
      if (key === 'cache-control') return /no-transform/i.test(String(value));
      return false;
    };

    res.setHeader = function setHeader(name, value) {
      const result = originalSetHeader(name, value);
      if (forbidsBuffering(name, value)) release();
      return result;
    };

    /*
     * writeHead — а не только setHeader: realtime.js выставляет весь набор заголовков одним
     * вызовом res.writeHead(200, {...}), и setHeader там не участвует вовсе.
     */
    res.writeHead = function writeHead(...args) {
      const headers = args.find((arg) => arg && typeof arg === 'object');
      const streaming =
        headers != null &&
        Object.entries(headers).some(([name, value]) => forbidsBuffering(name, value));

      const result = originalWriteHead(...args);
      // Строго ПОСЛЕ writeHead: release() дописывает накопленное, а тело не может уйти раньше
      // заголовков — иначе Node отправит собственные, вычисленные по умолчанию.
      if (streaming) release();
      return result;
    };

    const shouldCompress = () => {
      if (res.getHeader('Content-Encoding')) return false; // already encoded upstream
      if (res.getHeader('Cache-Control')?.toString().includes('no-transform')) return false;
      const type = String(res.getHeader('Content-Type') ?? '');
      return COMPRESSIBLE.test(type) && length >= threshold;
    };

    res.write = function write(chunk, encodingArg, cb) {
      if (ended) return false;
      if (chunk) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encodingArg === 'string' ? encodingArg : 'utf8');
        chunks.push(buf);
        length += buf.length;
      }
      if (typeof encodingArg === 'function') encodingArg();
      else if (typeof cb === 'function') cb();
      return true;
    };

    res.end = function end(chunk, encodingArg, cb) {
      if (ended) return res;
      if (chunk && typeof chunk !== 'function') {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encodingArg === 'string' ? encodingArg : 'utf8');
        chunks.push(buf);
        length += buf.length;
      }
      ended = true;

      const body = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, length);

      if (!shouldCompress()) {
        res.write = originalWrite;
        res.end = originalEnd;
        if (body.length) originalWrite(body);
        return originalEnd(typeof chunk === 'function' ? chunk : cb);
      }

      const done = (err, out) => {
        res.write = originalWrite;
        res.end = originalEnd;

        if (err) {
          // Compression failure must never lose the response.
          if (body.length) originalWrite(body);
          return originalEnd();
        }

        originalSetHeader('Content-Encoding', encoding);
        originalSetHeader('Content-Length', String(out.length));
        // Caches must key on the encoding or a gzip body can be served to a client that did
        // not ask for one.
        const vary = res.getHeader('Vary');
        const varyStr = vary ? String(vary) : '';
        if (!/accept-encoding/i.test(varyStr)) {
          originalSetHeader('Vary', varyStr ? `${varyStr}, Accept-Encoding` : 'Accept-Encoding');
        }
        originalWrite(out);
        originalEnd();
      };

      if (encoding === 'br') {
        zlib.brotliCompress(
          body,
          { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length } },
          done,
        );
      } else if (encoding === 'gzip') {
        zlib.gzip(body, { level }, done);
      } else {
        zlib.deflate(body, { level }, done);
      }
      return res;
    };

    next();
  };
}

/* ==========================================================================
   Rate limiting
   ========================================================================== */

/**
 * Fixed-window counter, per key, in process memory.
 *
 * In-process is the right scope here: the deploy is a single pm2 fork (see ecosystem.config.cjs,
 * instances: 1). If that ever becomes a cluster this needs to move to Postgres or Redis, because
 * per-process windows would multiply the effective limit by the worker count.
 */
class RateLimiter {
  constructor() {
    /** @type {Map<string, {count: number, resetAt: number}>} */
    this.buckets = new Map();
    // Sweep expired buckets so a botnet cycling IPs cannot grow this map without bound.
    this.sweeper = setInterval(() => this.sweep(), 60_000);
    this.sweeper.unref();
  }

  sweep() {
    const now = Date.now();
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
  }

  hit(key, limit, windowMs) {
    const now = Date.now();
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, bucket);
    }
    bucket.count++;
    return {
      allowed: bucket.count <= limit,
      remaining: Math.max(0, limit - bucket.count),
      resetAt: bucket.resetAt,
      retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000),
    };
  }

  reset() {
    this.buckets.clear();
  }

  stop() {
    clearInterval(this.sweeper);
  }
}

export const limiter = new RateLimiter();

/**
 * Client identity for rate-limiting purposes.
 *
 * Authenticated requests key on the user id, so one player behind a shared NAT cannot exhaust
 * everyone else's budget. Unauthenticated ones fall back to the IP. `req.ip` respects Express'
 * trust proxy setting; behind a reverse proxy the app MUST set `app.set('trust proxy', 1)` or
 * every request appears to come from the proxy and shares one bucket.
 */
function clientKey(req) {
  if (req.userId) return `u:${req.userId}`;
  const fwd = req.headers['x-forwarded-for'];
  const ip = req.ip || (typeof fwd === 'string' ? fwd.split(',')[0].trim() : null) || req.socket?.remoteAddress || 'unknown';
  return `ip:${ip}`;
}

/**
 * @param {object} opts
 * @param {number} opts.limit    requests allowed per window
 * @param {number} opts.windowMs window length in ms
 * @param {string} [opts.name]   bucket namespace, so two limiters do not share a counter
 * @param {(req: any) => boolean} [opts.skip]
 */
export function rateLimit({ limit, windowMs, name = 'default', skip }) {
  return function rateLimitMiddleware(req, res, next) {
    if (typeof skip === 'function' && skip(req)) return next();

    const { allowed, remaining, resetAt, retryAfterSec } = limiter.hit(
      `${name}:${clientKey(req)}`,
      limit,
      windowMs,
    );

    res.setHeader('RateLimit-Limit', String(limit));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(Math.ceil((resetAt - Date.now()) / 1000)));

    if (!allowed) {
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        ok: false,
        error: 'RATE_LIMITED',
        message: `Слишком много запросов. Повторите через ${retryAfterSec} с.`,
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }

    next();
  };
}

/* ==========================================================================
   Security headers
   ========================================================================== */

export function securityHeaders({ isProduction = false } = {}) {
  return function securityHeadersMiddleware(_req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    // Express advertises itself by default; there is no reason to tell the world the stack.
    res.removeHeader('X-Powered-By');
    if (isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    }
    next();
  };
}

/* ==========================================================================
   Request timeout
   ========================================================================== */

/**
 * Методы ответа, которые после отправки заголовков бросают ERR_HTTP_HEADERS_SENT.
 * `write`/`end` в списке нет намеренно: до них дело не доходит (json/send вызываются раньше),
 * а глушить их — значит ломать нормальное завершение уже отправленного 503.
 */
const LATE_RESPONSE_METHODS = ['json', 'send', 'sendFile', 'redirect', 'jsonp', 'writeHead', 'setHeader'];

/**
 * ГЛУШИТ ОТВЕТ, КОТОРЫЙ ОПОЗДАЛ НА СВОЙ ЖЕ ТАЙМАУТ.
 *
 * Наблюдалось живьём (07.08.2026, деплой): запрос висел 30 с, таймаут ниже отдавал 503 — а
 * потом обработчик всё-таки досчитывал и звал свой res.json(). Дальше по цепочке:
 *   res.json -> setHeader -> ERR_HTTP_HEADERS_SENT из НЕДР обработчика;
 *   его catch зовёт res.status(500).json(...) — и бросает ВТОРОЙ раз, уже из catch-блока;
 *   ошибка уходит в замыкающий обработчик, и в лог попадает «Cannot set headers» вместо
 *   настоящей причины (`[vault] GET /api/market/vault/pending: <реальная ошибка>`).
 * То есть один опоздавший ответ давал три записи в логе и стирал диагностику.
 *
 * Чинить это по одному res.json в каждом из ~200 обработчиков бессмысленно: условие «ответ уже
 * ушёл» создаёт не обработчик, а мидлвара таймаута — значит и снимать его ей. После 503 любые
 * попытки ответить становятся no-op с ОДНОЙ предупреждающей строкой: молча глотать нельзя,
 * иначе настоящие двойные ответы (баг в обработчике) станут невидимыми.
 */
function silenceLateResponse(req, res) {
  let warned = false;
  for (const name of LATE_RESPONSE_METHODS) {
    if (typeof res[name] !== 'function') continue;
    res[name] = function swallowLateResponse() {
      if (!warned) {
        warned = true;
        console.warn(`[http] ответ после таймаута отброшен (res.${name}): ${req.method} ${req.originalUrl}`);
      }
      return res;
    };
  }
}

/**
 * Caps how long a single request may occupy a socket. Paired with the pool's
 * statement_timeout this bounds the worst case for a stuck handler.
 *
 * `msFor(req)` — свой предел для отдельных запросов (undefined — общий). Нужен записи сейва:
 * отсчёт начинается с заголовков, то есть включает саму передачу тела, и на 100 кбит/с сейв в
 * 517 КБ не укладывался в 30 с НИКОГДА — прогресс не сохранялся вовсе (аудит 12.2026, п. 18).
 */
export function requestTimeout(ms = 30_000, { msFor } = {}) {
  return function requestTimeoutMiddleware(req, res, next) {
    const limitMs = msFor?.(req) ?? ms;
    const timer = setTimeout(() => {
      if (res.headersSent || res.writableEnded) return;
      console.warn(`[http] request timeout after ${limitMs}ms: ${req.method} ${req.originalUrl}`);
      res.status(503).json({ ok: false, error: 'REQUEST_TIMEOUT' });
      // Строго ПОСЛЕ отправки 503: глушим только то, что придёт следом за ним.
      silenceLateResponse(req, res);
    }, limitMs);
    timer.unref();

    const clear = () => clearTimeout(timer);
    res.on('finish', clear);
    res.on('close', clear);
    next();
  };
}

/* ==========================================================================
   Разбор JSON
   ========================================================================== */

/**
 * ТЕЛО РАЗБИРАЕТСЯ В ДВА ПРИЁМА: маленькое — сразу, большое — только после входа.
 *
 * Раньше express.json с пределом 24 МБ стоял первым: любой незнакомец заставлял процесс
 * распаковать и разобрать 24 МБ ещё до проверки лимитов и токена (аудит 12.2026, п. 87).
 *
 * `early` ставится на все /api-маршруты и берёт только тела с объявленной длиной до smallLimit.
 * Сжатое тело к маленьким не относится: по длине на проводе не видно, во что оно распакуется.
 * `late` ставится после проверки сессии и разбирает то, что early пропустил.
 *
 * Заодно req.body всегда объект: в Express 5 у запроса без тела он undefined, и десятки
 * обработчиков вида `const { x } = req.body` отвечали 500 вместо своего 400 (п. 179).
 *
 * @param {(options: {limit: number}) => import('express').RequestHandler} json express.json
 */
export function createBodyParsers(json, { smallLimit = 256 * 1024, largeLimit }) {
  const run = (limit) => {
    const parse = json({ limit });
    return (req, res, next) => {
      req.jsonParsed = true;
      parse(req, res, (err) => {
        req.body ??= {};
        if (err) sendBodyError(err, res, limit);
        else next();
      });
    };
  };
  const small = run(smallLimit);
  const large = run(largeLimit);

  const isSmall = (req) => {
    if (req.headers['content-encoding']) return false;
    const length = req.headers['content-length'];
    // Длина не объявлена (chunked): без токена читаем с малым пределом, с токеном — после входа.
    if (length === undefined) return !req.headers.authorization;
    return Number(length) <= smallLimit;
  };

  return {
    early(req, res, next) {
      req.body ??= {};
      if (isSmall(req)) small(req, res, next);
      else next();
    },
    late(req, res, next) {
      if (req.jsonParsed) next();
      else large(req, res, next);
    },
  };
}

/** Ошибка разбора тела — всегда вина запроса, поэтому 4xx с кодом, который клиент умеет читать. */
function sendBodyError(err, res, limit) {
  if (res.headersSent) return;
  const status = Number(err?.status);
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ ok: false, error: 'PAYLOAD_TOO_LARGE', limit });
  } else if (status === 415) {
    res.status(415).json({ ok: false, error: 'UNSUPPORTED_ENCODING' });
  } else {
    res.status(400).json({ ok: false, error: 'INVALID_JSON' });
  }
}

/* ==========================================================================
   Ответ на ошибку сервера
   ========================================================================== */

/** База перегружена, перезапускается или таблица занята: повтор через секунду поможет. */
const BUSY_CODES = new Set([
  '53300', '55P03', '57014', '57P01', '57P02', '57P03', '40P01',
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT',
]);
/** Значение не лезет в тип колонки: «id» из букв, число больше int4. Это плохой запрос. */
const BAD_VALUE_CODES = new Set(['22P02', '22003', '22007', '22008', '22021', '22P05']);

/**
 * Единый ответ на исключение в обработчике. Наружу — только код и русская фраза: раньше уходил
 * английский текст Postgres, а обрыв базы выглядел как 500 и не отличался от поломки
 * (аудит 12.2026, пп. 2 и 179). Подробности — в лог.
 */
export function sendServerError(req, res, err) {
  const message = String(err?.message ?? '');
  const busy =
    BUSY_CODES.has(err?.code) || /timeout exceeded when trying to connect|Connection terminated/i.test(message);
  if (!BAD_VALUE_CODES.has(err?.code)) {
    console.error(`[server] ${req.method} ${req.originalUrl}: ${describeError(err, { stack: !busy })}`);
  }

  if (res.headersSent) {
    // Часть ответа уже улетела — дописывать JSON нельзя, просто рвём соединение.
    res.destroy();
    return;
  }
  if (busy) {
    res.status(503).json({ ok: false, error: 'SERVICE_BUSY', message: 'Сервер перегружен, повторите запрос через секунду.' });
    return;
  }
  if (BAD_VALUE_CODES.has(err?.code)) {
    res.status(400).json({ ok: false, error: 'INVALID_PARAMETER', message: 'Неверное значение в запросе.' });
    return;
  }
  const status = Number(err?.status ?? err?.statusCode);
  res.status(Number.isInteger(status) && status >= 400 && status < 600 ? status : 500).json({
    ok: false,
    error: 'INTERNAL',
    message: 'Внутренняя ошибка сервера.',
  });
}

/* ==========================================================================
   Preset limits
   ========================================================================== */

/**
 * Chosen against the real client behaviour: autosave every 30s, market-transaction poll every
 * 10s, plus normal UI browsing. Generous enough that a legitimate player never sees a 429.
 */
export const LIMITS = {
  // Password guessing / account enumeration.
  auth: { name: 'auth', limit: 12, windowMs: 5 * 60_000 },
  // Письма сброса пароля (bigplan 55): своё ведро, чтобы «не пришло, отправь ещё» не съедало
  // попытки входа. Повтор на один аккаунт дополнительно ограничен в account-security.js.
  passwordReset: { name: 'password-reset', limit: 5, windowMs: 15 * 60_000 },
  // Save writes: autosave is 1 per 30s, so 40/5min leaves a lot of slack for manual saves.
  saves: { name: 'saves', limit: 40, windowMs: 5 * 60_000 },
  // Order creation already has its own 60s cooldown in market.js; this is the abuse backstop.
  orders: { name: 'orders', limit: 60, windowMs: 5 * 60_000 },
  // The vault deposit endpoint is the economy's trust boundary — keep it tight.
  vaultDeposit: { name: 'vault-deposit', limit: 30, windowMs: 5 * 60_000 },
  // Admin mutations.
  admin: { name: 'admin', limit: 120, windowMs: 60_000 },
  // Everything else. Без токена — на адрес, после входа — на игрока (см. clientKey).
  general: { name: 'general', limit: 600, windowMs: 60_000 },
  /*
   * Запросы С токеном до его проверки: общий предел на адрес. Раньше здесь стоял general, и
   * игроки за одним NAT (семья, общежитие) делили 600 запросов в минуту на всех: четверо
   * получали 100 отказов на 700 запросов (аудит 12.2026, п. 93). Совсем без предела нельзя:
   * поиск сессии — запрос в базу, а подставить случайный токен может кто угодно.
   */
  perAddress: { name: 'address', limit: 3000, windowMs: 60_000 },
};
