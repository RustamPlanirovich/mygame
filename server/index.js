import express from 'express';
import crypto from 'crypto';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
dotenv.config();

const { initDb, pool } = await import('./db.js');
import {
  createMarketRoutes,
  initMarketTables,
  startMarketMaintenance,
  stopMarketMaintenance,
} from './market.js';
import { startTradingGuild, stopTradingGuild } from './trading-guild/index.js';
import { createTradingGuildMetrics } from './trading-guild/metrics.js';
import { createGuildRoutes, initGuildTables } from './guilds.js';
import { createAIRoutes } from './ai.js';
import { startAIOracle, stopAIOracle } from './ai-oracle.js';
import { startMarketSim, stopMarketSim, createMarketSimRoutes, getSnapshot, TICK_MS } from './market-sim/index.js';
import { createP2PLendingRoutes, initP2PLendingTables, startP2PMaintenance, stopP2PMaintenance } from './p2p-lending.js';
import { createOfflineTradingRoutes, initOfflineTradingTables } from './offline-trading.js';
import { createAdminRoutes, createAuditLog, createRoleGuard, initAdminTables, bootstrapRoleForEmail } from './admin.js';
import { createAdminSaveRoutes } from './admin-saves.js';
import { createErrorMeter, createServerStatusRoutes, initServerMarks } from './admin-server.js';
import { createAiConnectionRoutes, initAiConnectionTable } from './ai-connection.js';
import { createTileVisualRoutes, initTileVisualTables } from './tile-visuals.js';
import { realtimeHub } from './realtime.js';
import { createChatRoutes, initChatTables } from './chat.js';
import { createContactRoutes, initContactTables } from './contact.js';
import { createCharacterRoutes, createContactCharacter, initCharacterTables } from './contact-character.js';
import { createCharacterChat } from './characters/chat.js';
import { createStations, startCharacters, stopCharacters } from './characters/index.js';
import { startGuildMaintenance, stopGuildMaintenance } from './guild-notices.js';
import { createNoticeRoutes, initNoticeTables } from './notices.js';
import { createPlansRoutes, initPlansTables } from './plans.js';
import { createDailyRoutes, initDailyTables } from './daily.js';
import { createSaveRoutes, ensureCurrentSlot } from './saves.js';
import { createSaveSummaryRoutes } from './save-summary.js';
import {
  compression,
  createBodyParsers,
  rateLimit,
  securityHeaders,
  sendServerError,
  requestTimeout,
  LIMITS,
} from './http-middleware.js';
import { onlyMissingColumns, startStep } from './db-startup.js';
import { createBuildInfo, serveStaticSite } from './static-site.js';
import { describeError } from './error-detail.js';
import {
  encodePasswordForStorage,
  verifyPassword,
  getDummyStoredHash,
  warnIfLegacyPasswordMode,
} from './auth-password.js';
import { isPlausibleEmail, normalizeEmail, validateNewPassword } from './auth-policy.js';
import {
  createAccountSecurityRoutes,
  findUsersByEmail,
  initAccountSecurityTables,
} from './account-security.js';
import { createMailer } from './mailer.js';
import {
  checkGameName,
  createPlayerNameRoutes,
  describeOwnName,
  giveDefaultName,
  nameStatus,
  normalizeGameName,
  settlePlayerNames,
  withFreeName,
} from './player-names.js';

const PORT = Number(process.env.PORT ?? 5174);
const HOST = process.env.HOST ?? '127.0.0.1';
const SAVE_ID = process.env.SAVE_ID ?? 'local';
const isProduction = process.env.NODE_ENV === 'production';
const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');

/*
 * Заглушка на те миллисекунды, пока деплой подменяет dist/ (см. SPA-fallback ниже).
 * Ни одной внешней ссылки: файлы сборки в этот момент как раз недоступны. Мета-refresh, а не
 * скрипт, — страница обязана перезагрузиться и при отключённом JS.
 */
const DEPLOY_IN_PROGRESS_PAGE = `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="5">
<title>PROTOCOL: YGGDRASIL — обновление</title>
<style>body{background:#282a36;color:#f8f8f2;font:16px/1.6 system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0;text-align:center}
h1{font-size:20px;color:#bd93f9;margin:0 0 8px}p{margin:0;color:#6272a4}</style></head>
<body><div><h1>Обновляем сервер</h1><p>Страница перезагрузится сама через несколько секунд.</p></div></body></html>`;

const app = express();

/*
 * Behind a reverse proxy (nginx/Caddy in the DEPLOY_DEBIAN.md setup) req.ip is the proxy's
 * address unless this is set — which would put all 100 players into a single rate-limit bucket
 * and log one IP for every session.
 *
 * ПО УМОЛЧАНИЮ — 'loopback' (bigplan 55). Раньше без переменной доверия не было вовсе, а на
 * проде её никто не задал: nginx ходит в node с 127.0.0.1, и ВСЕ игроки попадали в одно
 * auth-ведро — 12 попыток входа/регистрации за 5 минут на весь сервер. Чужие входы запирали
 * остальных с RATE_LIMITED, а форма показывала этот код сырым. 'loopback' доверяет только
 * прокси на этой же машине: прямое подключение снаружи (HOST=0.0.0.0) подделать
 * X-Forwarded-For не может — его адрес не loopback. TRUST_PROXY=0 выключает доверие совсем.
 */
const TRUST_PROXY = process.env.TRUST_PROXY ?? 'loopback';
if (TRUST_PROXY && TRUST_PROXY !== '0') {
  app.set('trust proxy', TRUST_PROXY === '1' ? 1 : TRUST_PROXY);
}

// Cheap and unconditional: security headers, a hard request deadline, and response compression.
app.use(securityHeaders({ isProduction }));
// Сбои за сутки — для вкладки «Сервер» в админке (bigplan 77). Стоит первым, чтобы видеть и ответы стражей ниже.
const serverErrors = createErrorMeter();
app.use(serverErrors.middleware);
/*
 * Запись сейва ждём дольше: предел включает передачу тела, а развитая база на слабом мобильном
 * интернете идёт минуту и больше (аудит 12.2026, п. 18). Сжатое тело (Content-Encoding: gzip)
 * разбирает сам express.json.
 */
const SAVE_REQUEST_TIMEOUT_MS = Number(process.env.SAVE_REQUEST_TIMEOUT_MS) || 180_000;
app.use(requestTimeout(Number(process.env.REQUEST_TIMEOUT_MS ?? 30_000), {
  msFor: (req) => (req.method === 'PUT' && req.path === '/api/saves' ? SAVE_REQUEST_TIMEOUT_MS : undefined),
}));
/*
 * Compression matters here more than usual: a save blob is multi-megabyte JSON that every
 * player downloads on load and uploads every 30s. Registered before express.json so it wraps
 * the response of every route below.
 */
app.use(compression());

// CORS is only needed when the frontend is hosted on another origin. In
// production Express serves the frontend and API from the same origin.
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const allowedOrigins = new Set([
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    ...String(process.env.CORS_ORIGIN ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
  ]);

  if (origin && allowedOrigins.has(origin)) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Vary', 'Origin');
  }
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Content-Encoding, Authorization, X-P2P-Version, Idempotency-Key');
  
  // Handle preflight
  if (req.method === 'OPTIONS') {
    res.sendStatus(200);
    return;
  }
  
  next();
});

/*
 * Blanket limiter for every /api route. The per-route limiters are tighter where abuse is
 * cheap (password guessing, save writes); this one is the backstop against a client stuck in a
 * request loop taking the server down for everyone. Static assets are unaffected.
 *
 * Запрос с токеном считается на ИГРОКА, но игрок известен только после проверки сессии: здесь для
 * него стоит широкий предел на адрес, а основной — внутри authMiddleware (аудит 12.2026, п. 93).
 */
const hasToken = (req) => Boolean(req.headers.authorization);
app.use('/api', rateLimit({ ...LIMITS.general, skip: hasToken }));
app.use('/api', rateLimit({ ...LIMITS.perAddress, skip: (req) => !hasToken(req) }));

/*
 * Save blobs are the whole game state (grid, buffers, per-tile settings, price history) and
 * routinely exceed 1mb on a developed base. The previous 1mb cap made express reject those
 * requests with 413 — and gameStore.saveGame() never checked the response, so autosave failed
 * silently and the player lost everything since the last small-enough save.
 *
 * Строго ПОСЛЕ лимитов, а большие тела — после входа: см. createBodyParsers.
 */
const bodyParsers = createBodyParsers(express.json, { largeLimit: process.env.JSON_BODY_LIMIT ?? '24mb' });
app.use('/api', bodyParsers.early);

// Утилита для генерации токена
function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

/** Сколько дней сессия живёт БЕЗ активности. Кто играет, того не выкидывает — см. authenticate. */
const SESSION_DAYS = 30;

// Утилита для создания сессии
async function createSession(userId, userAgent, ipAddress) {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  
  await pool.query(
    'INSERT INTO sessions (user_id, token, expires_at, user_agent, ip_address) VALUES ($1, $2, $3, $4, $5)',
    [userId, token, expiresAt, userAgent, ipAddress]
  );
  
  return { token, expiresAt };
}

// Проверка сессии по токену
const authenticate = async (req, res, next) => {
  const authHeader = req.headers['authorization'];
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ ok: false, error: 'NOT_AUTHENTICATED' });
    return;
  }
  
  const token = authHeader.substring(7);

  try {
    // Одним запросом: поиск сессии, продление её активности, обновление
    // users.last_seen_at и чтение роли/бана. Обе записи — не чаще раза в минуту: «онлайн»
    // считается по окну в 5 минут, а раньше в базу писал КАЖДЫЙ запрос (аудит 12.2026, п. 88).
    //
    // Там же продлевается срок: сессия жила ровно 30 дней со входа, и у того, кто играет
    // каждый день, партия в этот момент молча переставала сохраняться (п. 20). expires_at
    // двигаем раз в сутки — по нему построен индекс.
    // Data-modifying CTE — это по-прежнему ОДИН round-trip, второй записи на запрос нет.
    // Сессия ищется без фильтра по expires_at, чтобы отличать «токена не существует»
    // от «аккаунт заблокирован» (бан гасит сессии, но строку оставляет — иначе
    // клиенту нечем объяснить, почему его выкинуло).
    const result = await pool.query(
      `WITH found_session AS (
         SELECT user_id, expires_at FROM sessions WHERE token = $1
       ),
       touched_session AS (
         UPDATE sessions
            SET last_activity_at = NOW(),
                expires_at = CASE WHEN expires_at < NOW() + make_interval(days => $2 - 1)
                                  THEN NOW() + make_interval(days => $2) ELSE expires_at END
         WHERE token = $1 AND expires_at > NOW()
           AND (last_activity_at < NOW() - INTERVAL '1 minute' OR last_activity_at = created_at)
         RETURNING user_id
       ),
       touched_user AS (
         UPDATE users u SET last_seen_at = NOW()
         FROM touched_session ts
         WHERE u.id = ts.user_id
           AND (u.last_seen_at IS NULL OR u.last_seen_at < NOW() - INTERVAL '1 minute')
         RETURNING u.id
       )
       SELECT u.id AS user_id, u.email, u.role, u.ban_reason, u.service_account, u.game_name IS NULL AS nameless,
              (fs.expires_at > NOW()) AS session_alive,
              (u.banned_until IS NOT NULL AND u.banned_until > NOW()) AS is_banned,
              CASE WHEN u.banned_until = 'infinity'::timestamptz THEN NULL ELSE u.banned_until END AS banned_until
       FROM found_session fs
       JOIN users u ON u.id = fs.user_id`,
      [token, SESSION_DAYS]
    );

    if (result.rowCount === 0) {
      res.status(401).json({ ok: false, error: 'INVALID_TOKEN' });
      return;
    }

    const account = result.rows[0];

    // Заблокированный игрок не должен пользоваться API даже с валидным токеном.
    // Причина и срок важнее сообщения об истёкшей сессии, поэтому проверяем первым.
    if (account.is_banned) {
      res.status(403).json({
        ok: false,
        error: 'ACCOUNT_BANNED',
        reason: account.ban_reason ?? null,
        until: account.banned_until ?? null,
        permanent: account.banned_until === null,
      });
      return;
    }

    if (!account.session_alive || account.service_account) {
      res.status(401).json({ ok: false, error: 'INVALID_TOKEN' });
      return;
    }

    // Строку завели мимо регистрации: без имени другие видели бы просто «Игрок», и таких было бы несколько.
    if (account.nameless) await giveDefaultName(pool, account.user_id);

    req.userId = account.user_id;
    req.userEmail = account.email;
    req.userRole = account.role;
    req.token = token;
  } catch (e) {
    // Обрыв базы — это 503, а не 401: на «не вошёл» клиент показал бы форму входа.
    sendServerError(req, res, e);
    return;
  }
  next();
};

/** Склеивает middleware в одно: маршруты модулей принимают единственный authMiddleware. */
const chain = (...steps) => (req, res, next) => {
  const run = (index) => (err) => {
    if (err) next(err);
    else if (index === steps.length) next();
    else steps[index](req, res, run(index + 1));
  };
  run(0)();
};

const playerLimit = rateLimit(LIMITS.general);
const authMiddleware = chain(authenticate, playerLimit, bodyParsers.late);

/*
 * Состояние сервера. Раньше маршрут отвечал ok, когда dist пуст или нет главного js, — удачная
 * выкатка и белый экран не различались (аудит 12.2026, п. 176). Проверку после выкатки делает
 * tools/check-deploy.mjs. Текст ошибок базы наружу не отдаём.
 */
const buildInfo = createBuildInfo(distDir);
const startedBuild = await buildInfo.read();
app.get('/api/health', async (_req, res) => {
  const snapshot = getSnapshot();
  const marketStepAgeSec = snapshot ? Math.round((Date.now() - snapshot.timeMs) / 1000) : null;
  const [database, build] = await Promise.all([
    pool.query('SELECT 1').then(() => true, (e) => {
      console.error('[health] база не отвечает:', describeError(e));
      return false;
    }),
    buildInfo.read(),
  ]);
  // В разработке сборки нет: страницу отдаёт vite.
  const ok = database && (build.ok || !isProduction);
  res.status(ok ? 200 : 503).json({
    ok,
    streams: realtimeHub.connectionCount,
    database,
    build: { ...build, startedCommit: startedBuild.commit, startedBuiltAt: startedBuild.builtAt },
    market: { stepAgeSec: marketStepAgeSec, stale: marketStepAgeSec === null || marketStepAgeSec * 1000 > 3 * TICK_MS },
    uptimeSec: Math.round(process.uptime()),
  });
});

/**
 * GET /api/stream — единый realtime-канал (bigplan.md, пункт 24).
 *
 * Один SSE-поток на вкладку вместо отдельного опроса для чата, чата гильдии и уведомлений
 * о заказах на бирже. Авторизация — обычный `Authorization: Bearer`, тем же authMiddleware:
 * клиент читает поток через fetch + ReadableStream, а не через EventSource, именно чтобы не
 * тащить токен в query-строку (он попал бы в access-логи и в Referer).
 *
 * Гильдия читается один раз при подключении и кладётся в клиента хаба — иначе фильтр
 * «только моей гильдии» стоил бы запроса в БД на каждое сообщение.
 */
app.get('/api/stream', authMiddleware, async (req, res) => {
  let guildId = null;
  try {
    const membership = await pool.query(
      'SELECT guild_id FROM guild_members WHERE player_id = $1 LIMIT 1',
      [req.userId]
    );
    guildId = membership.rows[0]?.guild_id ?? null;
  } catch (e) {
    // Отсутствие гильдии не повод не подключать поток: общий чат и биржа работают без неё.
    console.warn('[stream] guild lookup failed:', e?.message ?? e);
  }

  // Какая сборка лежит на сервере: вкладка сверяет со своей и предлагает обновиться (bigplan 77).
  const { entry } = await buildInfo.read();
  realtimeHub.attach(req, res, { userId: req.userId, guildId, entry });
});

// Регистрация
app.post('/api/auth/register', rateLimit(LIMITS.auth), async (req, res) => {
  try {
    const { password } = req.body ?? {};
    // Адрес — в нижнем регистре и без пробелов по краям (bigplan 55, см. auth-policy.js).
    const email = normalizeEmail(req.body?.email);
    
    if (!email || !password) {
      res.status(400).json({ ok: false, error: 'EMAIL_AND_PASSWORD_REQUIRED' });
      return;
    }
    if (!isPlausibleEmail(email)) {
      res.status(400).json({ ok: false, error: 'INVALID_EMAIL' });
      return;
    }
    const passwordError = validateNewPassword(password, { email });
    if (passwordError) {
      res.status(400).json({ ok: false, error: passwordError });
      return;
    }

    /*
     * «Имя в игре» (bigplan 73) — по желанию: пустое поле даёт «Игрок-4821». Ключа нет вовсе — это форма из вкладки,
     * открытой до выкатки: про имя она не спрашивала, поэтому такому игроку его предложат в игре.
     */
    const gameName = normalizeGameName(req.body?.gameName) || null;
    const nameError = gameName && await checkGameName(pool, gameName);
    if (nameError) {
      res.status(nameStatus(nameError)).json({ ok: false, error: nameError });
      return;
    }

    // Без учёта регистра: «Ivan@mail.ru» и «ivan@mail.ru» — один ящик и должны быть одним аккаунтом.
    const existing = await pool.query('SELECT id FROM users WHERE LOWER(email) = $1', [email]);
    if (existing.rowCount > 0) {
      res.status(409).json({ ok: false, error: 'USER_EXISTS' });
      return;
    }

    // Пароль хешируется через scrypt (server/auth-password.js). Аварийный режим
    // LEGACY_PLAINTEXT_PASSWORDS=1 сохраняет прежнее поведение с открытым текстом.
    const storedPassword = await encodePasswordForStorage(password);

    // Роль назначается только по списку ADMIN_EMAILS — клиент её задать не может.
    const initialRole = bootstrapRoleForEmail(email);
    if (initialRole === 'admin') {
      console.log(`[admin] ADMIN_EMAILS: новый аккаунт ${email} создан с ролью admin`);
    }

    let result;
    try {
      result = await withFreeName(gameName, (name, key) => pool.query(
        `INSERT INTO users (email, password, role, game_name, game_name_key, game_name_set_at, game_name_offer)
         VALUES ($1, $2, $3, $4, $5, CASE WHEN $6 THEN NOW() END, $7)
         RETURNING id, email, role, settings, current_save_id, pinned_resources, game_name`,
        [email, storedPassword, initialRole, name, key, gameName !== null, req.body?.gameName === undefined]
      ));
    } catch (e) {
      // Две одновременные регистрации одного адреса: проверка выше пропустила обе, UNIQUE — одну.
      if (e?.code === '23505') {
        res.status(409).json({ ok: false, error: 'USER_EXISTS' });
        return;
      }
      throw e;
    }

    if (result === null) {
      res.status(nameStatus('NAME_TAKEN')).json({ ok: false, error: 'NAME_TAKEN' });
      return;
    }

    const user = result.rows[0];
    
    // Создаем слот по умолчанию для нового пользователя
    const slotResult = await pool.query(
      `INSERT INTO game_slots (user_id, name, description, last_played_at)
       VALUES ($1, 'Моя игра', 'Первая игра', NOW())
       RETURNING id`,
      [user.id]
    );
    const defaultSlotId = slotResult.rows[0].id;
    
    // Устанавливаем его как текущий
    await pool.query(
      'UPDATE users SET current_slot_id = $1 WHERE id = $2',
      [defaultSlotId, user.id]
    );
    
    // Создаем сессию
    const userAgent = req.headers['user-agent'];
    const ipAddress = req.ip || req.connection.remoteAddress;
    const { token, expiresAt } = await createSession(user.id, userAgent, ipAddress);

    res.json({ 
      ok: true, 
      user,
      token,
      expiresAt
    });
  } catch (e) {
    sendServerError(req, res, e);
  }
});

// Вход
app.post('/api/auth/login', rateLimit(LIMITS.auth), async (req, res) => {
  try {
    const { email, password } = req.body ?? {};
    
    if (!normalizeEmail(email) || !password) {
      res.status(400).json({ ok: false, error: 'EMAIL_AND_PASSWORD_REQUIRED' });
      return;
    }

    /*
     * Пароли могут быть как scrypt-хешами, так и старыми открытыми значениями,
     * поэтому выбираем по e-mail и сверяем в Node.
     *
     * Поиск без учёта регистра (bigplan 55): раньше «Ivan@mail.ru» при регистрации и
     * «ivan@mail.ru» при входе давали «неверный пароль». Кандидатов может быть больше одного —
     * пара аккаунтов, заведённых до нормализации и отличающихся только регистром; точное
     * совпадение проверяется первым, затем пароль решает, в какой из них входить.
     */
    const candidates = await findUsersByEmail(
      pool,
      email,
      `id, email, password, role, ban_reason, settings, current_save_id, pinned_resources, current_slot_id, service_account,
       (banned_until IS NOT NULL AND banned_until > NOW()) AS is_banned,
       CASE WHEN banned_until = 'infinity'::timestamptz THEN NULL ELSE banned_until END AS banned_until`
    );

    let row = null;
    let stored = null;
    let check = { ok: false, needsUpgrade: false };
    for (const candidate of candidates) {
      const result = await verifyPassword(password, candidate.password);
      if (result.ok) {
        row = candidate;
        stored = candidate.password;
        check = result;
        break;
      }
    }
    // Для несуществующего e-mail тратим столько же времени — иначе адреса можно перебрать.
    if (candidates.length === 0) await verifyPassword(password, await getDummyStoredHash());

    if (!row || !check.ok || row.service_account) {
      res.status(401).json({ ok: false, error: 'INVALID_CREDENTIALS' });
      return;
    }

    // Прозрачная миграция: старый открытый пароль заменяем хешем при первом входе.
    if (check.needsUpgrade) {
      try {
        const upgraded = await encodePasswordForStorage(password);
        if (upgraded !== stored) {
          await pool.query('UPDATE users SET password = $1 WHERE id = $2', [upgraded, row.id]);
          console.log(`[auth] пароль пользователя #${row.id} переведён на scrypt`);
        }
      } catch (e) {
        console.error('[auth] не удалось обновить хеш пароля:', e?.message ?? e);
      }
    }

    if (row.is_banned) {
      res.status(403).json({
        ok: false,
        error: 'ACCOUNT_BANNED',
        reason: row.ban_reason ?? null,
        until: row.banned_until ?? null,
        permanent: row.banned_until === null,
      });
      return;
    }

    const { password: _password, is_banned: _isBanned, service_account: _serviceAccount, ...user } = row;

    // Без текущего слота сохранять некуда: выбираем последний, спасаем партию без слота или
    // заводим новый (server/saves.js).
    user.current_slot_id = await ensureCurrentSlot(pool, user.id, { create: true });

    // Создаем сессию
    const userAgent = req.headers['user-agent'];
    const ipAddress = req.ip || req.connection.remoteAddress;
    const { token, expiresAt } = await createSession(user.id, userAgent, ipAddress);

    res.json({ 
      ok: true, 
      user,
      token,
      expiresAt
    });
  } catch (e) {
    sendServerError(req, res, e);
  }
});

// Выход (удаление текущей сессии)
app.post('/api/auth/logout', authMiddleware, async (req, res) => {
  try {
    await pool.query('DELETE FROM sessions WHERE token = $1', [req.token]);
    res.json({ ok: true });
  } catch (e) {
    sendServerError(req, res, e);
  }
});

// Выход из всех сессий (удаление всех сессий пользователя)
app.post('/api/auth/logout-all', authMiddleware, async (req, res) => {
  try {
    await pool.query('DELETE FROM sessions WHERE user_id = $1', [req.userId]);
    res.json({ ok: true });
  } catch (e) {
    sendServerError(req, res, e);
  }
});

// Получить информацию о текущей сессии
app.get('/api/auth/session', authMiddleware, async (req, res) => {
  try {
    // role / banned_until / ban_reason нужны клиенту, чтобы решить, показывать ли
    // вход в админ-панель. 'infinity' (постоянный бан) отдаём как permanent-флаг,
    // потому что Infinity не сериализуется в JSON.
    const result = await pool.query(
      `SELECT u.id, u.email, u.settings, u.current_save_id, u.pinned_resources, u.role, u.ban_reason,
              u.game_name, u.game_name_set_at, u.game_name_offer,
              CASE WHEN u.banned_until = 'infinity'::timestamptz THEN NULL ELSE u.banned_until END AS banned_until,
              COALESCE(u.banned_until = 'infinity'::timestamptz, false) AS ban_permanent,
              u.last_seen_at,
              s.created_at, s.last_activity_at, s.expires_at
       FROM users u JOIN sessions s ON u.id = s.user_id WHERE s.token = $1`,
      [req.token]
    );
    
    if (result.rowCount === 0) {
      res.status(404).json({ ok: false, error: 'SESSION_NOT_FOUND' });
      return;
    }
    
    const { game_name, game_name_set_at, game_name_offer, ...user } = result.rows[0];
    res.json({ ok: true, user: { ...user, gameName: describeOwnName({ game_name, game_name_set_at, game_name_offer }) } });
  } catch (e) {
    sendServerError(req, res, e);
  }
});

// ========== SETTINGS API ==========

// Получить настройки пользователя
app.get('/api/settings', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT settings FROM users WHERE id = $1',
      [req.userId]
    );
    
    if (result.rowCount === 0) {
      res.status(404).json({ ok: false, error: 'USER_NOT_FOUND' });
      return;
    }
    
    res.json({ ok: true, settings: result.rows[0].settings || {} });
  } catch (e) {
    sendServerError(req, res, e);
  }
});

// Обновить настройки пользователя
app.put('/api/settings', authMiddleware, async (req, res) => {
  try {
    const { settings } = req.body;
    
    if (!settings || typeof settings !== 'object') {
      res.status(400).json({ ok: false, error: 'INVALID_SETTINGS_DATA' });
      return;
    }

    const result = await pool.query(
      'UPDATE users SET settings = $1::jsonb WHERE id = $2 RETURNING settings',
      [JSON.stringify(settings), req.userId]
    );
    
    if (result.rowCount === 0) {
      res.status(404).json({ ok: false, error: 'USER_NOT_FOUND' });
      return;
    }
    
    res.json({ ok: true, settings: result.rows[0].settings });
  } catch (e) {
    sendServerError(req, res, e);
  }
});

// ========== USER PREFERENCES API ==========

// Получить pinned resources
app.get('/api/preferences/pinned-resources', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT pinned_resources FROM users WHERE id = $1',
      [req.userId]
    );
    
    if (result.rowCount === 0) {
      res.status(404).json({ ok: false, error: 'USER_NOT_FOUND' });
      return;
    }
    
    res.json({ 
      ok: true, 
      pinnedResources: result.rows[0].pinned_resources || ['energy', 'ore', 'ice', 'carbon', 'steel']
    });
  } catch (e) {
    sendServerError(req, res, e);
  }
});

/*
 * Обновить pinned resources — УСТАРЕВШИЙ маршрут (bigplan.md, пункт 30.2).
 *
 * Закреплённые ресурсы теперь часть сейва СЛОТА: колонка users.pinned_resources была одна
 * на аккаунт, из-за чего пины переезжали между картами. Клиент сюда больше не пишет, GET
 * остался для разового переноса старого значения в слот.
 *
 * Маршрут не удалён: открытая вкладка со старой сборкой продолжит его дёргать, и запись
 * в колонку аккаунта для неё по-прежнему работает — ломать чужую сессию незачем.
 */
app.put('/api/preferences/pinned-resources', authMiddleware, async (req, res) => {
  try {
    const { pinnedResources } = req.body;

    if (!Array.isArray(pinnedResources)) {
      res.status(400).json({ ok: false, error: 'INVALID_PINNED_RESOURCES' });
      return;
    }

    /*
     * Раньше в JSONB уходил любой массив любого размера с любым содержимым: сервер не знает
     * список ResourceType (он живёт в TS-типах клиента), но форму и объём проверить обязан,
     * иначе колонка users.pinned_resources — это произвольное хранилище на стороне сервера.
     * Клиент дополнительно фильтрует по RESOURCE_LABEL (см. usePinnedResources).
     */
    const MAX_PINS = 32;
    const cleaned = [];
    for (const item of pinnedResources) {
      if (typeof item !== 'string') continue;
      if (item.length === 0 || item.length > 64) continue;
      if (!/^[a-z0-9_]+$/.test(item)) continue;
      if (cleaned.includes(item)) continue;
      cleaned.push(item);
      if (cleaned.length >= MAX_PINS) break;
    }

    const result = await pool.query(
      'UPDATE users SET pinned_resources = $1::jsonb WHERE id = $2 RETURNING pinned_resources',
      [JSON.stringify(cleaned), req.userId]
    );
    
    if (result.rowCount === 0) {
      res.status(404).json({ ok: false, error: 'USER_NOT_FOUND' });
      return;
    }
    
    res.json({ ok: true, pinnedResources: result.rows[0].pinned_resources });
  } catch (e) {
    sendServerError(req, res, e);
  }
});

// Получить current save ID
app.get('/api/preferences/current-save', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT current_save_id FROM users WHERE id = $1',
      [req.userId]
    );
    
    if (result.rowCount === 0) {
      res.status(404).json({ ok: false, error: 'USER_NOT_FOUND' });
      return;
    }
    
    res.json({ ok: true, currentSaveId: result.rows[0].current_save_id });
  } catch (e) {
    sendServerError(req, res, e);
  }
});

// Обновить current save ID
app.put('/api/preferences/current-save', authMiddleware, async (req, res) => {
  try {
    const { currentSaveId } = req.body;
    
    if (currentSaveId !== null && typeof currentSaveId !== 'number') {
      res.status(400).json({ ok: false, error: 'INVALID_SAVE_ID' });
      return;
    }

    // Проверяем, что сохранение существует и принадлежит пользователю
    if (currentSaveId !== null) {
      const saveCheck = await pool.query(
        'SELECT id FROM game_save WHERE id = $1 AND user_id = $2',
        [currentSaveId, req.userId]
      );
      
      if (saveCheck.rowCount === 0) {
        res.status(404).json({ ok: false, error: 'SAVE_NOT_FOUND' });
        return;
      }
    }

    const result = await pool.query(
      'UPDATE users SET current_save_id = $1 WHERE id = $2 RETURNING current_save_id',
      [currentSaveId, req.userId]
    );
    
    if (result.rowCount === 0) {
      res.status(404).json({ ok: false, error: 'USER_NOT_FOUND' });
      return;
    }
    
    res.json({ ok: true, currentSaveId: result.rows[0].current_save_id });
  } catch (e) {
    sendServerError(req, res, e);
  }
});


// Игровые слоты и сохранения — server/saves.js, регистрируются вместе с остальными маршрутами ниже.

/*
 * СХЕМА И ФОНОВЫЕ ПРОЦЕССЫ. Каждый шаг ждёт базу, а не роняет процесс (startStep), и не трогает
 * ALTER-ом уже готовые таблицы (schemaPool) — аудит 12.2026, пп. 2 и 178.
 */
const schemaPool = onlyMissingColumns(pool);

await startStep('схема базы', () => initDb());

// Роли, баны, журнал администратора, объявления + бутстрап ADMIN_EMAILS
await startStep('таблицы админки', () => initAdminTables(schemaPool));
warnIfLegacyPasswordMode();
// Сброс пароля по ссылке и индекс LOWER(email) для входа без учёта регистра (bigplan 55)
await startStep('таблицы входа', () => initAccountSecurityTables(schemaPool));

// Уведомления игроку: биржа, займы и гильдии пишут в них своими транзакциями — значит, раньше них (bigplan 77)
await startStep('таблица уведомлений', () => initNoticeTables(schemaPool));

// Инициализация таблиц для торговой биржи и гильдий
await startStep('таблицы биржи', () => initMarketTables(schemaPool));
// Одна гильдия на игрока: чистка дублей и уникальный индекс (аудит 12.2026, п. 94)
await startStep('таблицы гильдий', () => initGuildTables(schemaPool));

// Запуск серверной рыночной симуляции (единый источник правды по ценам).
// Обязательно ПОСЛЕ initMarketTables: симуляция дополняет market_price_history
// столбцом synthetic и опирается на её существование.
await startStep('рыночная симуляция', () => startMarketSim(schemaPool));

// Инициализация таблиц для P2P кредитования
await startStep('таблицы кредитов', () => initP2PLendingTables(schemaPool));
await startP2PMaintenance(pool);
await startGuildMaintenance(pool);
await startStep('гильдия торговцев', () => startTradingGuild(schemaPool));

// Чат: общий канал (гильдейский живёт в market.js вместе с таблицами гильдий)
await startStep('таблицы чата', () => initChatTables(schemaPool));
// Личная связь игрока с разработчиком и подключение нейросети (bigplan 65)
await startStep('таблицы связи', () => initContactTables(schemaPool));
await startStep('таблица подключения нейросети', () => initAiConnectionTable(schemaPool));
await startStep('отметки обслуживания', () => initServerMarks(schemaPool));
await startStep('таблицы персонажей', () => initCharacterTables(schemaPool));

// Списки производства: «что мне нужно построить» + заметки игрока (bigplan.md, пункт 37)
await startStep('таблицы списков производства', () => initPlansTables(schemaPool));
// Карта дня (Scens/19, этап 7): таблица результатов; ссылается на users — после initDb.
await startStep('таблицы карты дня', () => initDailyTables(schemaPool));

// Редактор тайлов карты: общий для всех игроков внешний вид клеток
await startStep('таблицы тайлов', () => initTileVisualTables(schemaPool));

// Инициализация офлайн-трейдинга
await startStep('таблицы офлайн-трейдинга', () => initOfflineTradingTables(schemaPool));

// Имена тем, кто играл до их появления, и почта прочь из уже записанного — после всех таблиц, до приёма запросов (bigplan 73).
await startStep('имена игроков', () => settlePlayerNames(pool));

// Слоты и сохранения. Запись сейва разбирает тело сама, ПОСЛЕ входа и лимита записей.
createSaveRoutes(app, {
  pool,
  authMiddleware,
  writeGuards: [authenticate, playerLimit, rateLimit(LIMITS.saves), bodyParsers.late],
});
createSaveSummaryRoutes(app, { pool, authMiddleware });

// Регистрация маршрутов для торговой биржи и гильдий
createMarketRoutes(app, pool, authMiddleware);
createMarketSimRoutes(app, pool);
createGuildRoutes(app, pool, authMiddleware);
createNoticeRoutes(app, pool, authMiddleware);
createTradingGuildMetrics(app, pool, authMiddleware, createRoleGuard(pool));

// Регистрация маршрутов для AI
createAIRoutes(app, pool, authMiddleware);

/*
 * Запуск AI Oracle (периодическое обновление раз в час). Намеренно без await: первый цикл может
 * ходить в DeepSeek минуту, и игра ждать его не должна. Но и без catch нельзя: сбой оракула —
 * советника, без которого игра живёт, — ронял весь сервер (аудит 12.2026, п. 3).
 */
startAIOracle(pool).catch((e) => {
  console.error('[AI Oracle] запуск не удался, следующая попытка по таймеру:', describeError(e));
});

// Регистрация маршрутов для офлайн-трейдинга
createOfflineTradingRoutes(app, pool, authMiddleware);

// Регистрация маршрутов для P2P кредитования
createP2PLendingRoutes(app, pool, authMiddleware);

// Чат: общий и гильдейский (bigplan.md, пункты 12, 13)
createChatRoutes(app, pool, authMiddleware);
// Связь с разработчиком (/api/contact, /api/admin/contact) и персонаж, который отвечает первым, — bigplan.md, пункты 65 и 66
const contactCharacter = createContactCharacter(pool);
createContactRoutes(app, pool, authMiddleware, createRoleGuard(pool), contactCharacter);
// Торгующие персонажи и их голос в общем чате — bigplan.md, пункт 67. Выключены, пока их не включат в админке.
const stations = createStations(pool);
createCharacterRoutes(app, pool, authMiddleware, {
  guard: createRoleGuard(pool), audit: createAuditLog(pool), character: contactCharacter, stations,
});
startCharacters(pool, stations, createCharacterChat(pool, stations, contactCharacter));

// Списки производства (/api/plans) — bigplan.md, пункт 37
createPlansRoutes(app, pool, authMiddleware);
createPlayerNameRoutes(app, pool, authMiddleware);
createDailyRoutes(app, pool, authMiddleware);

// Админ-панель (/api/admin/*) и публичные объявления (/api/announcements)
createAdminRoutes(app, pool, authMiddleware);
createAdminSaveRoutes(app, { pool, authMiddleware, guard: createRoleGuard(pool), audit: createAuditLog(pool) });
createServerStatusRoutes(app, { pool, authMiddleware, guard: createRoleGuard(pool), buildInfo, errors: serverErrors, dir: path.dirname(distDir) });
createAiConnectionRoutes(app, pool, authMiddleware, { guard: createRoleGuard(pool), audit: createAuditLog(pool) });

/*
 * Восстановление доступа, смена пароля, список сессий (bigplan 55). SUPPORT_CONTACT — куда
 * писать, если письмо не пришло или почта на сервере не настроена; форма входа показывает его
 * до входа, поэтому это переменная окружения, а не параметр «Редактора игры».
 */
const mailer = createMailer();
createAccountSecurityRoutes(app, {
  pool,
  authMiddleware,
  createSession,
  mailer,
  supportContact: process.env.SUPPORT_CONTACT ?? null,
});
console.log(
  mailer.enabled
    ? `[auth] восстановление пароля по почте: ${mailer.mode === 'log' ? 'письма в консоль (MAIL_TRANSPORT=log)' : 'SMTP'}`
    : '[auth] SMTP не настроен — «Забыли пароль?» отправляет игрока к администратору (SUPPORT_CONTACT)'
);

/*
 * Редактор тайлов (/api/tiles/*). Роли проверяет тот же страж, что и админка: правка меняет
 * карту у ВСЕХ игроков, поэтому доступ только у администратора, а чтение — у любого вошедшего.
 */
createTileVisualRoutes(app, pool, authMiddleware, createRoleGuard(pool));

if (isProduction) serveStaticSite(app, { distDir, deployPage: DEPLOY_IN_PROGRESS_PAGE });

// Несуществующий /api/* — тоже JSON, а не HTML-страница finalhandler'а.
// Регистрируется ПОСЛЕ всех маршрутов и не трогает не-API пути (в production их
// забирает SPA-fallback выше).
app.use('/api', (req, res) => {
  res.status(404).json({ ok: false, error: 'NOT_FOUND', message: `Маршрут не найден: ${req.method} /api${req.path}` });
});

// ============================================================================
// ЗАМЫКАЮЩИЙ ОБРАБОТЧИК ОШИБОК — ВСЕГДА JSON
// ============================================================================
//
// Регистрируется ПОСЛЕ всех маршрутов: до него доходит всё, что не поймал сам
// обработчик (в том числе отказ пула соединений — 'timeout exceeded when trying
// to connect' — который прилетал из await вне try/catch).
//
// Зачем: дефолтный обработчик Express отдаёт HTML-страницу со СТЕКОМ и
// АБСОЛЮТНЫМИ ПУТЯМИ файловой системы. Наблюдалось живьём:
//   <pre>Error: timeout exceeded when trying to connect<br>
//        at /Volumes/.../node_modules/pg-pool/index.js:45:11<br> ...
// Клиент при этом получал не-JSON и не мог ни показать русское сообщение, ни
// прочитать код ошибки (error === undefined).
//
// Никакие детали наружу не идут — только код и сообщение; подробности в лог (sendServerError).
app.use((err, req, res, _next) => sendServerError(req, res, err));


// Зачистка биржи: истечение ордеров и прямых предложений с ВОЗВРАТОМ ЭСКРОУ.
// До этого POST /api/market/expire-orders не вызывал никто, и ордера не истекали.
startMarketMaintenance(pool);

const server = app.listen(PORT, HOST, () => {
   
  console.log(`[server] listening on http://${HOST}:${PORT} (${isProduction ? 'production' : 'development'})`);
});

/*
 * ОСТАНОВКА ЗА СЕКУНДУ, А НЕ ЗА ДЕСЯТЬ (аудит 12.2026, п. 89). server.close() ждёт, пока закроются
 * ВСЕ соединения, а SSE-потоки не закрываются никогда, keep-alive — через 5 с простоя. Поэтому
 * каждая выкатка упиралась в аварийный выход, и pm2 убивал процесс посреди записи сейвов.
 * Приём новых запросов прекращаем первым делом, начатые сейвы дописываются.
 */
let stopping = false;
async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`[server] ${signal} received, shutting down`);
  setTimeout(() => process.exit(1), 10_000).unref();

  const closed = new Promise((resolve) => server.close(resolve));
  realtimeHub.closeAll();
  setInterval(() => server.closeIdleConnections(), 50).unref();

  stopMarketSim();
  stopMarketMaintenance();
  stopAIOracle();
  try {
    await Promise.all([stopTradingGuild(), stopP2PMaintenance(), stopGuildMaintenance(), stopCharacters()]);
  } catch (e) {
    console.error('[server] фоновый процесс остановлен с ошибкой:', describeError(e));
  }

  await closed;
  await pool.end();
  process.exit(0);
}

const onSignal = (signal) => {
  shutdown(signal).catch((e) => {
    console.error('[server] остановка с ошибкой:', describeError(e));
    process.exit(1);
  });
};
process.on('SIGTERM', () => onSignal('SIGTERM'));
process.on('SIGINT', () => onSignal('SIGINT'));

/*
 * Забытый catch в фоновой задаче не повод выключать игру всем: по умолчанию Node завершает
 * процесс на первом же таком промисе (аудит 12.2026, п. 3). Ставится после старта — ошибка
 * запуска должна останавливать сервер, как и раньше. uncaughtException намеренно не ловим:
 * после него состояние процесса неизвестно.
 */
process.on('unhandledRejection', (reason) => {
  console.error('[server] необработанный промис:', describeError(reason, { stack: true }));
});
