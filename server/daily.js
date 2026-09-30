/**
 * КАРТА ДНЯ (Scens/19, этап 7).
 *
 * Одна раскладка на всех на сутки: seed — детерминированный хеш даты (UTC), карта — место
 * крушения. Зачёт — пик производства (₡/с, тот же runPeak, что платит престиж) за первые
 * 30 минут забега; клиент присылает его один раз, сервер оставляет максимум за день.
 * Мультиплеерный азарт без PvP и ставок: сравнивают раскладку базы, а не кошельки.
 *
 * Доверие к клиенту такое же, как к сейву: счёт присылает игра. Сервер проверяет только
 * форму (число, не отрицательное, разумный потолок) и день (сегодня или вчера — забег,
 * начатый за полчаса до полуночи, досчитывается после неё).
 */

export const DAILY_MAP_ID = 'map_crash_site';
export const DAILY_RUN_MINUTES = 30;
export const DAILY_TOP_LIMIT = 10;
/** Потолок счёта: пик первой главы за полчаса — десятки ₡/с; миллион — уже не игра, а подделка. */
export const DAILY_SCORE_CAP = 1_000_000;

/** День по UTC как 'YYYY-MM-DD' — один на всех, без часовых поясов. */
export function dailyDay(nowMs = Date.now()) {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/** Seed из строки дня: FNV-1a 32 бита, всегда ≥ 1 (ноль у генератора карт — «нет seed»). */
export function dailySeed(day) {
  let h = 0x811c9dc5;
  for (let i = 0; i < day.length; i++) {
    h ^= day.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % 2_000_000_000) + 1;
}

/** Вчера по UTC — окно для забега, перешагнувшего полночь. */
export function previousDay(day) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Счёт к записи: конечное число в [0, потолок], иначе null. */
export function sanitizeScore(raw) {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(DAILY_SCORE_CAP, Math.round(n * 100) / 100);
}

export async function initDailyTables(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS daily_runs (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day DATE NOT NULL,
      score NUMERIC NOT NULL,
      submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, day)
    );
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_daily_runs_day_score ON daily_runs(day, score DESC);`);
}

/** Имя для таблицы: как на бирже — часть e-mail до @; без профиля трейдера — «Игрок #id». */
function publicName(row) {
  const name = typeof row.player_name === 'string' && row.player_name ? row.player_name : row.email;
  if (typeof name !== 'string' || !name) return `Игрок #${row.user_id}`;
  const at = name.indexOf('@');
  return at > 0 ? name.slice(0, at) : name;
}

async function readBoard(pool, day, userId) {
  // Три выборки параллельно: панель опрашивает это раз в минуту у каждого открытого клиента.
  const [top, mine, total] = await Promise.all([
    pool.query(
      `SELECT r.user_id, r.score, r.submitted_at, u.email, t.player_name
         FROM daily_runs r
         JOIN users u ON u.id = r.user_id
         LEFT JOIN traders t ON t.player_id = r.user_id
        WHERE r.day = $1::date
        ORDER BY r.score DESC, r.submitted_at ASC
        LIMIT $2`,
      [day, DAILY_TOP_LIMIT],
    ),
    pool.query(
      `SELECT score,
              (SELECT COUNT(*) + 1 FROM daily_runs x WHERE x.day = r.day AND x.score > r.score)::int AS rank
         FROM daily_runs r
        WHERE r.day = $1::date AND r.user_id = $2`,
      [day, userId],
    ),
    pool.query(`SELECT COUNT(*)::int AS n FROM daily_runs WHERE day = $1::date`, [day]),
  ]);
  return {
    top: top.rows.map((row, i) => ({
      rank: i + 1,
      playerId: String(row.user_id),
      playerName: publicName(row),
      score: Number(row.score),
      mine: row.user_id === userId,
    })),
    mine: mine.rows[0] ? { score: Number(mine.rows[0].score), rank: mine.rows[0].rank } : null,
    participants: total.rows[0]?.n ?? 0,
  };
}

export function createDailyRoutes(app, pool, authMiddleware) {
  /** GET /api/daily — сегодняшняя карта, правила, мой результат и топ. */
  app.get('/api/daily', authMiddleware, async (req, res) => {
    try {
      const day = dailyDay();
      const board = await readBoard(pool, day, req.userId);
      res.json({ ok: true, day, seed: dailySeed(day), mapId: DAILY_MAP_ID, minutes: DAILY_RUN_MINUTES, ...board });
    } catch (e) {
      console.error('[daily] read failed:', e);
      res.status(500).json({ ok: false, error: String(e?.message ?? e) });
    }
  });

  /** POST /api/daily/score { day, score } — один результат в день, остаётся лучший. */
  app.post('/api/daily/score', authMiddleware, async (req, res) => {
    try {
      const today = dailyDay();
      const day = typeof req.body?.day === 'string' ? req.body.day : today;
      if (day !== today && day !== previousDay(today)) {
        res.status(400).json({ ok: false, error: 'DAY_CLOSED' });
        return;
      }
      const score = sanitizeScore(req.body?.score);
      if (score === null) {
        res.status(400).json({ ok: false, error: 'BAD_SCORE' });
        return;
      }
      await pool.query(
        `INSERT INTO daily_runs (user_id, day, score)
         VALUES ($1, $2::date, $3)
         ON CONFLICT (user_id, day) DO UPDATE
           SET score = GREATEST(daily_runs.score, EXCLUDED.score),
               submitted_at = CASE WHEN EXCLUDED.score > daily_runs.score THEN NOW() ELSE daily_runs.submitted_at END`,
        [req.userId, day, score],
      );
      const board = await readBoard(pool, day, req.userId);
      res.json({ ok: true, day, ...board });
    } catch (e) {
      console.error('[daily] submit failed:', e);
      res.status(500).json({ ok: false, error: String(e?.message ?? e) });
    }
  });
}
