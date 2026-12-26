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
 *
 * НАГРАДА (bigplan 80) — за первый зачтённый забег суток, не за место: за место платили бы тому, чей счёт прислан больше.
 * Приходит она не в забег, а в основную игру, тем же ящиком, что выдачи администратора (player_grants): сейв основной
 * игры сервер сам не правит — вкладка, где он открыт, перезаписала бы прибавку.
 */

import { serverNumber } from './game-params.js';
import { playerNameSql } from './player-names.js';
import { realtimeHub } from './realtime.js';

export const DAILY_REWARD = serverNumber('daily.reward_influence', { default: 50, min: 0, max: 1_000_000 });
const SANDBOX_MAP_ID = 'map_creative';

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
  await pool.query(`ALTER TABLE daily_runs ADD COLUMN IF NOT EXISTS rewarded_at TIMESTAMPTZ;`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_daily_runs_day_score ON daily_runs(day, score DESC);`);
}

/**
 * Куда прислать награду: последняя сыгранная игра, кроме забегов дня и песочницы. То же правило ведёт кнопку «В основную
 * игру» (pickMainSlot в core/constants/daily.ts). null — другой игры нет.
 */
async function mainSlotOf(client, userId) {
  const { rows } = await client.query(
    `SELECT s.id FROM game_slots s
      WHERE s.user_id = $1 AND s.name !~ '^Карта дня \\d{4}-\\d{2}-\\d{2}$'
        AND COALESCE((SELECT g.data->'maps'->>'currentMapId' FROM game_save g WHERE g.slot_id = s.id AND g.user_id = $1
                       ORDER BY (g.save_type = 'auto') DESC, g.updated_at DESC, g.id DESC LIMIT 1), '') <> $2
      ORDER BY s.last_played_at DESC NULLS LAST, s.updated_at DESC, s.id DESC LIMIT 1`,
    [userId, SANDBOX_MAP_ID],
  );
  return rows[0]?.id ?? null;
}

/**
 * Записать счёт и, если это первый зачтённый забег суток, положить награду в ящик. Одной транзакцией: строка забега
 * заперта до конца, и два запроса разом (повтор после обрыва связи) не платят дважды.
 */
async function submitScore(pool, { userId, day, score }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO daily_runs (user_id, day, score)
       VALUES ($1, $2::date, $3)
       ON CONFLICT (user_id, day) DO UPDATE
         SET score = GREATEST(daily_runs.score, EXCLUDED.score),
             submitted_at = CASE WHEN EXCLUDED.score > daily_runs.score THEN NOW() ELSE daily_runs.submitted_at END
       RETURNING score, rewarded_at`,
      [userId, day, score],
    );
    const influence = DAILY_REWARD.get();
    let grant = null;
    // Забег без единого завода — не забег; игры, куда прислать, нет — награда дождётся следующей попытки.
    if (influence > 0 && rows[0].rewarded_at === null && Number(rows[0].score) > 0) {
      const slotId = await mainSlotOf(client, userId);
      if (slotId !== null) {
        const deltas = { 'currency.influence': String(influence) };
        const inserted = await client.query(
          `INSERT INTO player_grants (user_id, slot_id, deltas, note, source) VALUES ($1, $2, $3::jsonb, $4, 'daily') RETURNING id`,
          [userId, slotId, JSON.stringify(deltas), `карта дня за ${day.split('-').reverse().join('.')}`],
        );
        await client.query('UPDATE daily_runs SET rewarded_at = NOW() WHERE user_id = $1 AND day = $2::date', [userId, day]);
        grant = { grantId: String(inserted.rows[0].id), slotId, deltas, influence };
      }
    }
    await client.query('COMMIT');
    return grant;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

async function readBoard(pool, day, userId) {
  // Три выборки параллельно: панель опрашивает это раз в минуту у каждого открытого клиента.
  const [top, mine, total] = await Promise.all([
    pool.query(
      `SELECT r.user_id, r.score, r.submitted_at, ${playerNameSql('u')} AS player_name
         FROM daily_runs r
         JOIN users u ON u.id = r.user_id
        WHERE r.day = $1::date
        ORDER BY r.score DESC, r.submitted_at ASC
        LIMIT $2`,
      [day, DAILY_TOP_LIMIT],
    ),
    pool.query(
      `SELECT score, rewarded_at IS NOT NULL AS rewarded,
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
      playerName: row.player_name,
      score: Number(row.score),
      mine: row.user_id === userId,
    })),
    mine: mine.rows[0] ? { score: Number(mine.rows[0].score), rank: mine.rows[0].rank, rewarded: mine.rows[0].rewarded } : null,
    reward: DAILY_REWARD.get(),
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
      const grant = await submitScore(pool, { userId: req.userId, day, score });
      if (grant) {
        // Основная игра может быть открыта в соседней вкладке — пусть заглянет в ящик сразу, а не при следующем входе.
        const { influence: _, ...hint } = grant;
        realtimeHub.sendToUser(req.userId, 'admin.grant.pending', hint);
      }
      const board = await readBoard(pool, day, req.userId);
      res.json({ ok: true, day, ...board, granted: grant?.influence ?? 0 });
    } catch (e) {
      console.error('[daily] submit failed:', e);
      res.status(500).json({ ok: false, error: String(e?.message ?? e) });
    }
  });
}
