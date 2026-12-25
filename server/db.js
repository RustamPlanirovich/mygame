import pg from 'pg';
import dotenv from 'dotenv';
import { onlyMissingColumns } from './db-startup.js';
import { addPlayerNameColumns } from './player-names.js';
dotenv.config();

const { Pool } = pg;

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error(
    'DATABASE_URL is not set. Create a .env file with DATABASE_URL=postgres://user:pass@localhost:5432/dbname'
  );
}

/*
 * Connection pool sizing for ~100 concurrent players.
 *
 * `new Pool({ connectionString })` with no other options takes node-postgres' defaults: max 10
 * connections, no connection timeout and no statement timeout. At 100 players that is three
 * separate problems:
 *   - 10 connections is a hard concurrency ceiling. Requests queue invisibly inside the pool and
 *     surface as latency with no error to point at.
 *   - with no connectionTimeoutMillis a request waiting for a free connection waits forever, so a
 *     single slow query turns into an unbounded backlog rather than a fast failure.
 *   - with no statement_timeout one runaway query pins its connection indefinitely.
 *
 * Postgres' own max_connections is the real budget (default 100), so leave headroom for psql,
 * admin tooling and any second process. Override with PG_POOL_MAX when the server is scaled out.
 */
const poolMax = Number(process.env.PG_POOL_MAX ?? 40);
const statementTimeoutMs = Number(process.env.PG_STATEMENT_TIMEOUT_MS ?? 15_000);

export const pool = new Pool({
  connectionString: databaseUrl,
  max: Number.isFinite(poolMax) && poolMax > 0 ? poolMax : 40,
  // Keep a warm floor so a burst of players does not pay TCP+TLS+auth on every request.
  min: Number(process.env.PG_POOL_MIN ?? 4),
  idleTimeoutMillis: 30_000,
  // Fail fast instead of queueing forever when the pool is saturated.
  connectionTimeoutMillis: 10_000,
  // Recycle connections so a leaked session-level setting or a bloated plan cache cannot persist.
  maxLifetimeSeconds: 1800,
  // Applied per connection: an individual query can never hold a slot longer than this.
  statement_timeout: statementTimeoutMs,
  // A transaction left open by a bug would otherwise hold locks indefinitely.
  idle_in_transaction_session_timeout: 30_000,
  application_name: 'mygame-api',
});

/*
 * Without this handler, an error on an IDLE pooled client is an unhandled 'error' event on the
 * pool, which crashes the whole Node process — so a single Postgres restart or a network blip
 * took every connected player down with it.
 */
pool.on('error', (err) => {
  console.error('[db] idle client error (connection will be discarded):', err.message);
});

/*
 * А обработчик выше ловит только ПРОСТАИВАЮЩИЕ соединения: когда соединение выдано под
 * транзакцию, пул снимает с него свой слушатель. Перезапуск базы, пока ордера ждали общий лок
 * биржи, ронял весь процесс с «Connection terminated unexpectedly» (аудит 12.2026, п. 2).
 * Слушатель на самом соединении живёт весь его срок; сам запрос при этом честно отклоняется.
 */
pool.on('connect', (client) => {
  client.on('error', (err) => {
    console.error('[db] соединение оборвано:', err.message);
  });
});

if (process.env.PG_POOL_DEBUG === '1') {
  pool.on('connect', () => {
    console.log(`[db] connect — total=${pool.totalCount} idle=${pool.idleCount} waiting=${pool.waitingCount}`);
  });
}

/** Pool telemetry, for the admin dashboard and for diagnosing saturation. */
export function poolStats() {
  return {
    total: pool.totalCount,
    idle: pool.idleCount,
    waiting: pool.waitingCount,
    max: poolMax,
    statementTimeoutMs,
  };
}

export function initDb() {
  return createSchema(onlyMissingColumns(pool));
}

async function createSchema(pool) {
  // Таблица пользователей
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Добавляем поля если не существуют
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS settings JSONB DEFAULT '{}';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS current_save_id INTEGER;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS pinned_resources JSONB DEFAULT '["energy", "ore", "ice", "carbon", "steel"]';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS current_slot_id INTEGER;
  `);
  // «Имя в игре» (bigplan 73). Имена тем, кто уже играет, раздаёт settlePlayerNames — когда готовы все таблицы.
  await addPlayerNameColumns(pool);

  /*
   * ADD COLUMN IF NOT EXISTS не трогает умолчание у колонки, которая уже есть: база, созданная
   * до Scens/17, продолжала закреплять новичкам тёмную материю — экзотику восьмой эры — рядом с
   * рудой и льдом. SET DEFAULT идемпотентен и касается только новых строк; у существующих
   * игроков закрепления уже переехали в сейв слота (uiPrefs) и здесь не меняются.
   *
   * Только если умолчание другое: SET DEFAULT тоже требует исключительной блокировки users.
   */
  const pinnedDefault = await pool.query(
    `SELECT pg_get_expr(d.adbin, d.adrelid) AS expr
       FROM pg_attrdef d
       JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
      WHERE d.adrelid = 'users'::regclass AND a.attname = 'pinned_resources'`
  );
  if (!pinnedDefault.rows[0]?.expr?.includes('"energy", "ore", "ice", "carbon", "steel"')) {
    await pool.query(`
      ALTER TABLE users ALTER COLUMN pinned_resources SET DEFAULT '["energy", "ore", "ice", "carbon", "steel"]';
    `);
  }

  // Таблица игровых слотов
  await pool.query(`
    CREATE TABLE IF NOT EXISTS game_slots (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_played_at TIMESTAMPTZ,
      play_time_seconds INTEGER DEFAULT 0
    );
  `);

  /*
   * vault_seq — номер последней операции сейфа биржи в этой игре (аудит 12.2026, пп. 25, 35; см.
   * vault-ops.js). Константа по умолчанию таблицу не переписывает: блокировка — миллисекунды.
   */
  await pool.query(`
    ALTER TABLE game_slots ADD COLUMN IF NOT EXISTS vault_seq INTEGER NOT NULL DEFAULT 0;
  `);

  // Индексы для игровых слотов
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_game_slots_user_id ON game_slots(user_id);
  `);
  
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_game_slots_user_name ON game_slots(user_id, name);
  `);

  // Таблица сохранений игры (множественные сохранения)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS game_save (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      save_type TEXT NOT NULL CHECK (save_type IN ('manual', 'auto')),
      data JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Добавляем slot_id если не существует
  await pool.query(`
    ALTER TABLE game_save ADD COLUMN IF NOT EXISTS slot_id INTEGER REFERENCES game_slots(id) ON DELETE CASCADE;
  `);

  /*
   * revision — счётчик записей сохранения (bigplan.md, пункт 30.3).
   *
   * Растёт на каждую запись: и на автосохранение клиента, и на серверный патч
   * (админская выдача). Клиент присылает ту версию, поверх которой он писал, и
   * запись отклоняется, если в БД она уже другая. Без этого две открытые вкладки
   * (или вкладка + серверный патч) молча затирают друг друга «последним, кто успел»,
   * а игрок видит откат прогресса без единой ошибки.
   *
   * Счётчик, а не updated_at: временная метка зависит от часов и совпадает у двух
   * записей в одну миллисекунду, а целое число монотонно и сравнивается точно.
   */
  await pool.query(`
    ALTER TABLE game_save ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 1;
  `);

  /*
   * writer_id — какая вкладка записала эту ревизию (аудит 12.2026, п. 11). По нему клиент
   * отличает «это я сам, ответ потерялся» от «играли на другом устройстве»: в первом случае
   * просто берёт новую ревизию, во втором обязан спросить игрока. NULL — писал старый клиент
   * или сервер (выдача из админки).
   */
  await pool.query(`
    ALTER TABLE game_save ADD COLUMN IF NOT EXISTS writer_id TEXT;
  `);

  /*
   * vault_seq сейва — какие операции сейфа биржи в нём уже учтены (аудит 12.2026, п. 205). По нему
   * сервер, открывая старую копию, возвращает сейф к тому же моменту. NULL — сейв записан до этой
   * колонки: номер находится по времени записи (vault-ops.js).
   */
  await pool.query(`
    ALTER TABLE game_save ADD COLUMN IF NOT EXISTS vault_seq INTEGER;
  `);

  /*
   * file_run — партия открыта из файла другой игры: взнос в сейф закрыт до престижа (file-run.js).
   * run_key — какой это забег: сменился — прежняя станция откладывается в историю (save-history.js, bigplan 77).
   */
  await pool.query(`
    ALTER TABLE game_save ADD COLUMN IF NOT EXISTS file_run JSONB;
  `);
  await pool.query(`
    ALTER TABLE game_save ADD COLUMN IF NOT EXISTS run_key TEXT;
  `);

  /*
   * ПРЕЖНИЕ ВЕРСИИ СОХРАНЕНИЙ (аудит 12.2026, п. 121). game_save перезаписывается на месте, и
   * до этой таблицы любая потеря прогресса была необратимой. Снимки кладёт и прореживает
   * server/save-history.js: в той же транзакции, что и перезапись, не чаще раза в час.
   */
  await pool.query(`
    CREATE TABLE IF NOT EXISTS game_save_history (
      id BIGSERIAL PRIMARY KEY,
      save_id INTEGER NOT NULL REFERENCES game_save(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL,
      reason TEXT NOT NULL,
      data JSONB NOT NULL,
      saved_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`
    ALTER TABLE game_save_history ADD COLUMN IF NOT EXISTS vault_seq INTEGER;
  `);
  await pool.query(`
    ALTER TABLE game_save_history ADD COLUMN IF NOT EXISTS file_run JSONB;
  `);
  // Что именно открывали, когда отложили эту версию: «перед открытием копии „До вклада“» (bigplan 77).
  await pool.query(`
    ALTER TABLE game_save_history ADD COLUMN IF NOT EXISTS detail TEXT;
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_game_save_history_save ON game_save_history(save_id, id DESC);
  `);
  // Удаление игрока каскадом ищет строки по user_id — без индекса это чтение всей таблицы.
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_game_save_history_user ON game_save_history(user_id);
  `);

  // Индексы для быстрого поиска сохранений
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_game_save_user_id ON game_save(user_id);
  `);
  
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_game_save_slot_id ON game_save(slot_id);
  `);
  
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_game_save_type ON game_save(user_id, save_type);
  `);
  
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_game_save_updated ON game_save(user_id, updated_at DESC);
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_users_current_save ON users(current_save_id);
  `);

  // Уникальность имени для ручных сохранений внутри слота
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_game_save_slot_name 
    ON game_save(slot_id, name) WHERE save_type = 'manual' AND slot_id IS NOT NULL;
  `);

  // Таблица сессий
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sessions (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token TEXT UNIQUE NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      user_agent TEXT,
      ip_address TEXT
    );
  `);

  // Индексы для сессий
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token);
  `);
  
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
  `);
  
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
  `);

  /*
   * Периодическая очистка истекших сессий (раз в час).
   *
   * Таймер именованный, с защитой от повторного запуска (initDb вызывается один раз, но
   * запас не мешает), и с .unref() — иначе он держит event loop и процесс не завершается
   * по SIGTERM, из-за чего pm2 добивает его по таймауту вместо мягкой остановки.
   * Плюс DELETE ограничен LIMIT-подзапросом: за месяц простоя накапливаются десятки тысяч
   * строк, и один безлимитный DELETE берёт долгую блокировку на всю таблицу sessions,
   * через которую проходит КАЖДЫЙ авторизованный запрос.
   */
  startSessionCleanup();
}

let sessionCleanupTimer = null;

export function startSessionCleanup(intervalMs = 60 * 60 * 1000) {
  if (sessionCleanupTimer) return sessionCleanupTimer;

  sessionCleanupTimer = setInterval(async () => {
    try {
      let removed = 0;
      // Пачками, чтобы не держать блокировку долго.
      for (let i = 0; i < 20; i++) {
        const result = await pool.query(
          `DELETE FROM sessions
           WHERE id IN (SELECT id FROM sessions WHERE expires_at < NOW() LIMIT 1000)`
        );
        removed += result.rowCount;
        if (result.rowCount < 1000) break;
      }
      if (removed > 0) {
        console.log(`[cleanup] Removed ${removed} expired sessions`);
      }
    } catch (e) {
      console.error('[cleanup] Failed to clean expired sessions:', e.message);
    }
  }, intervalMs);

  sessionCleanupTimer.unref();
  return sessionCleanupTimer;
}

export function stopSessionCleanup() {
  if (sessionCleanupTimer) {
    clearInterval(sessionCleanupTimer);
    sessionCleanupTimer = null;
  }
}
