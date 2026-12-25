/**
 * Модуль торговых гильдий
 * Фаза 1: Мультиплеерная торговля
 */

import { getTradingGuildDevelopments } from './trading-guild/index.js';
import { realtimeHub } from './realtime.js';
// Пороги бонусов держит guild-bonuses.js: их же читает рынок, иначе панель
// гильдии и биржа расходятся (Scens/15, §7).
import { depositExperience, getGuildBonuses, guildLevelExperience, guildSeats } from './guild-bonuses.js';
import { buyGuildBoost, describeGuildBoosts, describeGuildsActivity, liveBoostsOf } from './guild-boosts.js';
import {
  lostOnDisband, noteBoostBought, noteDisbanded, noteJoined, noteKicked, noteLeft, noteNewLeader, noteRole, pushGuildNotices,
} from './guild-notices.js';
import { grantGuildExperience } from './guild-progress.js';
import { banFromGuild, describeGuildRules, fillGuildNameKeys, guildBansOf, guildNameKey } from './guild-rules.js';
import { checkRateLimit, normalizeMessage, readChapter } from './chat.js';
import { playerNameSql } from './player-names.js';
import {
  VAULT_CREDITS,
  beginTx,
  fromUnits,
  isBusyError,
  isUuid,
  lockVaultRows,
  readPositiveAmount,
  vaultBalance,
  vaultDebit,
} from './market-vault.js';

// Константы гильдий
const GUILD_CONSTANTS = {
  MIN_NAME_LENGTH: 3,
  MAX_NAME_LENGTH: 24,
  MIN_TAG_LENGTH: 2,
  MAX_TAG_LENGTH: 4,
  CHAT_MESSAGE_LIMIT: 100,  // Последние 100 сообщений
};

/**
 * Порог опыта для следующего уровня. Формула — в guild-bonuses.js: её же читает
 * начисление опыта в guild-progress.js, а копия здесь разъехалась бы с ним.
 */
function getGuildLevelExperience(level) {
  return guildLevelExperience(level);
}

/**
 * Название гильдии: строка с хотя бы одной буквой или цифрой. null — непригодно.
 *
 * Раньше проверялась только длина, и создавались гильдии с именем из одних пробелов и из
 * числа (у числа нет length, сравнение с undefined пропускало его) — аудит 12.2026, п. 104.
 * Невидимые символы (\p{C}: управляющие, нулевой ширины, смена направления) отклоняем
 * целиком: ими подделывают чужое название, а вырезать молча — создать не то, что ввели.
 */
export function normalizeGuildName(raw) {
  if (typeof raw !== 'string') return null;
  if (/\p{C}/u.test(raw)) return null;
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name.length < GUILD_CONSTANTS.MIN_NAME_LENGTH || name.length > GUILD_CONSTANTS.MAX_NAME_LENGTH) return null;
  return /[\p{L}\p{N}]/u.test(name) ? name : null;
}

/** Номер игрока из тела запроса; null — не номер. Без этого строка из JSON роняла запрос в 500. */
function readPlayerId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : null;
}

/** Класс advisory-лока состава гильдии ('GILD' в hex); у биржи ключ из другого пространства. */
const GUILD_LOCK_CLASS = 0x47494c44;

/** Индекс «игрок состоит не больше чем в одной гильдии». */
const ONE_GUILD_INDEX = 'uq_guild_members_player';

/** Нарушено ли именно это ограничение (а не уникальность имени или тега). */
function isAlreadyInGuild(e) {
  return e?.code === '23505' && (e?.constraint === ONE_GUILD_INDEX || e?.table === 'guild_members');
}

/**
 * Одно членство на игрока: убрать дубли и закрепить правило индексом (аудит 12.2026, п. 94).
 *
 * Проверка «уже в гильдии?» шла отдельным SELECT перед INSERT, и одновременные запросы
 * проходили её оба: 28 вступлений из 30 давали членство в двух гильдиях сразу. В рабочей базе
 * такие пары могли накопиться, а уникальный индекс поверх них не создаётся — поэтому сначала
 * чистка. Остаётся членство с большей ролью, затем с большим вкладом, затем более раннее.
 *
 * Гильдия, потерявшая так лидера, достаётся наследнику по тем же правилам, что при удалении
 * игрока админом; если в ней никого не осталось — удаляется.
 *
 * Старт сервера от этой функции не зависит: при любой ошибке всё откатывается, в лог идёт
 * причина, а игра работает по прежним (более слабым) проверкам.
 */
export async function initGuildTables(pool) {
  // Не удалось — сверяемся по прежнему ключу или без него: из-за названий сервер не останавливаем.
  await fillGuildNameKeys(pool).catch((e) => console.error('[guilds] ключи названий не проставлены:', e?.message ?? e));
  let client;
  try {
    client = await pool.connect();
  } catch (e) {
    console.error('[guilds] индекс членства не создан, нет соединения:', e?.message ?? e);
    return { ok: false, removed: 0 };
  }
  try {
    await client.query('BEGIN');
    const ready = await client.query('SELECT to_regclass($1) AS idx', [ONE_GUILD_INDEX]);
    if (ready.rows[0].idx) {
      await client.query('COMMIT');
      return { ok: true, removed: 0 };
    }
    // Старый процесс при перезапуске ещё может принимать вступления — ждём и не пускаем новые.
    await client.query('LOCK TABLE guilds, guild_members IN SHARE ROW EXCLUSIVE MODE');
    const removed = await client.query(
      `DELETE FROM guild_members WHERE id IN (
         SELECT id FROM (
           SELECT id, ROW_NUMBER() OVER (
             PARTITION BY player_id
             ORDER BY (role = 'leader') DESC, (role = 'officer') DESC, contribution DESC, joined_at ASC, id ASC
           ) AS n FROM guild_members
         ) ranked WHERE n > 1)
       RETURNING guild_id, player_id, role`
    );
    for (const row of removed.rows) {
      console.warn(`[guilds] двойное членство: игрок #${row.player_id} убран из гильдии ${row.guild_id} (${row.role})`);
      if (row.role === 'leader') await replaceLeader(client, row.guild_id, row.player_id);
    }
    if (removed.rowCount > 0) {
      // Биржа берёт гильдию игрока из traders: она должна совпасть с оставшимся членством.
      await client.query(
        `UPDATE traders t SET guild_id = gm.guild_id
           FROM guild_members gm
          WHERE gm.player_id = t.player_id AND t.player_id = ANY($1::int[])
            AND t.guild_id IS DISTINCT FROM gm.guild_id`,
        [removed.rows.map((row) => row.player_id)]
      );
    }
    await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS ${ONE_GUILD_INDEX} ON guild_members(player_id)`);
    await client.query('COMMIT');
    if (removed.rowCount > 0) console.warn(`[guilds] убрано лишних членств: ${removed.rowCount}`);
    return { ok: true, removed: removed.rowCount };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[guilds] индекс «одна гильдия на игрока» не создан:', e?.message ?? e);
    return { ok: false, removed: 0 };
  } finally {
    client.release();
  }
}

/**
 * Сколько в гильдии `g` участников и сколько из них персонажей. Персонажи мест не занимают, и наружу
 * предел больше ровно на них: «участников / мест» по-прежнему показывает, сколько мест свободно.
 */
const HEADCOUNT = `LEFT JOIN LATERAL (
          SELECT COUNT(*)::int AS members, COUNT(mu.ai_character)::int AS characters
            FROM guild_members m JOIN users mu ON mu.id = m.player_id WHERE m.guild_id = g.id
        ) n ON TRUE`;
const headcount = (row) => ({ memberCount: row.members, maxMembers: row.max_members + row.characters });

/** Гильдия `g` на паузе: её лидер — выключенный персонаж (docs/CHARACTERS_PLAN.md, этап 4). */
const PAUSED = 'EXISTS (SELECT 1 FROM ai_characters c WHERE c.player_id = g.leader_id AND NOT c.enabled)';

/**
 * Лидер ушёл из гильдии помимо обычного выхода (аккаунт удалён, снято двойное членство):
 * передать её офицеру, затем самому вложившемуся; никого нет — удалить. Персонаж не наследует
 * никогда: остались одни персонажи — значит, никого нет.
 */
export async function replaceLeader(client, guildId, formerLeaderId) {
  const heir = await client.query(
    `SELECT m.player_id FROM guild_members m JOIN users u ON u.id = m.player_id
      WHERE m.guild_id = $1 AND m.player_id <> $2 AND u.ai_character IS NULL
      ORDER BY (m.role = 'leader') DESC, (m.role = 'officer') DESC, m.contribution DESC, m.joined_at ASC
      LIMIT 1`,
    [guildId, formerLeaderId]
  );
  if (heir.rowCount === 0) {
    await client.query('DELETE FROM guilds WHERE id = $1', [guildId]);
    return null;
  }
  const heirId = heir.rows[0].player_id;
  await client.query('UPDATE guilds SET leader_id = $1 WHERE id = $2', [heirId, guildId]);
  await client.query(
    `UPDATE guild_members SET role = 'leader' WHERE guild_id = $1 AND player_id = $2`,
    [guildId, heirId]
  );
  return heirId;
}

/**
 * Состав одной гильдии меняется строго по очереди (вступление, выход, роли, исключение,
 * роспуск): без этого «мест ещё хватает» и «он ещё офицер» проверялись по снимку, который
 * параллельный запрос уже менял. Возвращает строку гильдии или null.
 *
 * Именно advisory-лок, а не FOR UPDATE на строке guilds: её же обновляет сделка на бирже
 * (опыт гильдии), причём уже держа строку traders, а здесь порядок обратный — вступление в
 * момент сделки могло бы закольцеваться и сорвать чужой ордер.
 */
export async function lockGuild(client, guildId) {
  await client.query('SELECT pg_advisory_xact_lock($1::int, hashtext($2))', [GUILD_LOCK_CLASS, String(guildId)]);
  const result = await client.query('SELECT * FROM guilds WHERE id = $1', [guildId]);
  return result.rows[0] ?? null;
}

/**
 * Записать сообщение в чат гильдии и разослать участникам (bigplan.md, пункты 13, 24). Рассылка — ПОСЛЕ
 * записи: иначе игроки увидели бы сообщение, которого нет в истории.
 */
export async function postGuildMessage(pool, { guildId, playerId, message, chapter = null }) {
  const { rows: [row] } = await pool.query(
    `INSERT INTO guild_chat (guild_id, player_id, player_name, message, chapter)
     SELECT $1::uuid, u.id, ${playerNameSql('u')}, $3, $4::int FROM users u WHERE u.id = $2 RETURNING *`,
    [guildId, playerId, message, chapter]
  );
  const saved = {
    id: row.id.toString(),
    channel: 'guild',
    guildId: row.guild_id,
    playerId: row.player_id.toString(),
    playerName: row.player_name,
    message: row.message,
    createdAt: new Date(row.created_at).getTime(),
  };
  realtimeHub.broadcastToGuild(row.guild_id, 'chat.message', saved);
  return saved;
}

/**
 * Создание роутов для гильдий
 */
export function createGuildRoutes(app, pool, authMiddleware) {
  app.use('/api/guilds/:id', async (req, res, next) => {
    // Не-uuid уронил бы запрос в 500 с текстом ошибки Postgres вместо «не найдено».
    if (!isUuid(req.params.id) && !(req.method === 'GET' && req.params.id === 'my')) {
      return res.status(404).json({ ok: false, error: 'GUILD_NOT_FOUND', message: 'Гильдия не найдена.' });
    }
    if (req.method === 'GET') return next();
    try {
      const guild = await pool.query('SELECT organization_key FROM guilds WHERE id = $1', [req.params.id]);
      if (guild.rows[0]?.organization_key) {
        return res.status(403).json({ ok: false, error: 'GUILD_CLOSED', message: 'Закрытая торговая гильдия.' });
      }
      next();
    } catch (error) { next(error); }
  });

  /** Вступление и взнос на паузе: усиления покупать некому, и внесённое лежало бы без пользы. */
  const notPaused = async (req, res, next) => {
    const { rowCount } = await pool.query(`SELECT 1 FROM guilds g WHERE g.id = $1 AND ${PAUSED}`, [req.params.id]);
    if (rowCount === 0) return next();
    res.status(403).json({
      ok: false,
      error: 'GUILD_PAUSED',
      message: 'Гильдия сейчас не принимает новых участников и взносы.',
    });
  };

  // ==========================================
  // ГИЛЬДИИ
  // ==========================================

  /**
   * GET /api/guilds - Список гильдий
   */
  app.get('/api/guilds', async (req, res) => {
    try {
      // Массив и нечисло из строки запроса доходили до SQL и давали 500.
      const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
      const offset = Math.min(1_000_000, Math.max(0, Number.parseInt(req.query.offset, 10) || 0));
      const search = typeof req.query.search === 'string'
        ? req.query.search.trim().slice(0, 100).replace(/([\\%_])/g, '\\$1')
        : '';
      
      let query = `
        SELECT 
          g.*, n.*,
          ${playerNameSql('u')} AS leader_name
        FROM guilds g
        LEFT JOIN users u ON g.leader_id = u.id
        ${HEADCOUNT}
      `;
      
      const params = [];
      let paramIndex = 1;
      
      let where = ` WHERE NOT ${PAUSED}`;
      if (search) {
        // Ключ — чтобы «север» находил «Северный узел» при любой локали базы. Одни знаки ключа не дают: пустой нашёл бы всех.
        const key = guildNameKey(req.query.search.trim().slice(0, 100)).replace(/([\\%_])/g, '\\$1');
        where += ` AND (g.name ILIKE $${paramIndex} OR g.tag ILIKE $${paramIndex}${key ? ` OR g.name_key LIKE $${paramIndex + 1}` : ''})`;
        params.push(`%${search}%`, ...(key ? [`%${key}%`] : []));
        paramIndex = params.length + 1;
      }
      const searchParams = [...params];

      query += where;
      // Сравниваем живых: персонажи не поднимают гильдию выше чужих.
      query += ` ORDER BY g.level DESC, n.members - n.characters DESC`;
      query += ` LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
      params.push(limit, offset);
      
      const result = await pool.query(query, params);
      
      const developments = await getTradingGuildDevelopments(pool);
      const countResult = await pool.query(`SELECT COUNT(*) FROM guilds g${where}`, searchParams);
      const activity = await describeGuildsActivity(pool, result.rows.map((row) => row.id));
      
      res.json({
        ok: true,
        // Часы игрока могут врать: клиент переводит сроки в свои по этой отметке.
        serverNow: Date.now(),
        rules: describeGuildRules(),
        guilds: result.rows.map(row => ({
          id: row.id,
          name: row.name,
          tag: row.tag,
          leaderId: row.leader_id.toString(),
          leaderName: row.leader_name,
          level: row.level,
          experience: row.experience.toString(),
          treasury: row.treasury.toString(),
          ...headcount(row),
          ...activity.get(row.id),
          membershipClosed: Boolean(row.organization_key),
          recruiting: row.recruiting,
          development: developments.get(row.id) ?? null,
          bonuses: row.organization_key ? [] : getGuildBonuses(row.level),
          createdAt: new Date(row.created_at).getTime()
        })),
        total: parseInt(countResult.rows[0].count)
      });
    } catch (e) {
      console.error('Error fetching guilds:', e);
      res.status(500).json({ ok: false, error: String(e?.message ?? e) });
    }
  });

  /**
   * GET /api/guilds/my - Моя гильдия
   * ВАЖНО: Этот маршрут должен быть ДО /api/guilds/:id
   */
  app.get('/api/guilds/my', authMiddleware, async (req, res) => {
    try {
      const playerId = req.userId;
      
      const result = await pool.query(`
        SELECT 
          g.*, n.*,
          gm.role as my_role,
          gm.contribution as my_contribution,
          ${playerNameSql('u')} AS leader_name
        FROM guild_members gm
        JOIN guilds g ON gm.guild_id = g.id
        LEFT JOIN users u ON g.leader_id = u.id
        ${HEADCOUNT}
        WHERE gm.player_id = $1
      `, [playerId]);
      
      if (result.rowCount === 0) {
        // Куда пока не пустят: «Вступить» там погашено заранее, а не отвечает отказом.
        res.json({ ok: true, guild: null, bans: await guildBansOf(pool, playerId), serverNow: Date.now() });
        return;
      }
      
      const row = result.rows[0];
      
      res.json({
        ok: true,
        rules: describeGuildRules(),
        guild: {
          id: row.id,
          name: row.name,
          tag: row.tag,
          leaderId: row.leader_id.toString(),
          leaderName: row.leader_name,
          level: row.level,
          experience: row.experience.toString(),
          experienceForNextLevel: getGuildLevelExperience(row.level).toString(),
          treasury: row.treasury.toString(),
          // Внесено за всё время: по нему окно взноса говорит, сколько опыта он даст.
          treasuryTotal: (row.treasury_total ?? row.treasury).toString(),
          ...headcount(row),
          membershipClosed: Boolean(row.organization_key),
          recruiting: row.recruiting,
          bonuses: row.organization_key ? [] : getGuildBonuses(row.level),
          createdAt: new Date(row.created_at).getTime(),
          myRole: row.my_role,
          myContribution: row.my_contribution.toString(),
          boosts: await describeGuildBoosts(pool, row, playerId)
        }
      });
    } catch (e) {
      console.error('Error fetching my guild:', e);
      res.status(500).json({ ok: false, error: String(e?.message ?? e) });
    }
  });

  /**
   * GET /api/guilds/:id - Информация о гильдии
   */
  app.get('/api/guilds/:id', async (req, res) => {
    try {
      const { id } = req.params;
      
      const guildResult = await pool.query(`
        SELECT 
          g.*, n.*,
          ${playerNameSql('u')} AS leader_name
        FROM guilds g
        LEFT JOIN users u ON g.leader_id = u.id
        ${HEADCOUNT}
        WHERE g.id = $1
      `, [id]);
      
      if (guildResult.rowCount === 0) {
        res.status(404).json({ ok: false, error: 'GUILD_NOT_FOUND' });
        return;
      }
      
      const guild = guildResult.rows[0];
      const developments = await getTradingGuildDevelopments(pool);
      
      // Получаем членов гильдии
      const membersResult = await pool.query(`
        SELECT 
          gm.*,
          ${playerNameSql('u')} AS player_name,
          t.total_volume
        FROM guild_members gm
        JOIN users u ON gm.player_id = u.id
        LEFT JOIN traders t ON gm.player_id = t.player_id
        WHERE gm.guild_id = $1
        ORDER BY gm.role = 'leader' DESC, gm.role = 'officer' DESC, gm.contribution DESC
      `, [id]);
      
      res.json({
        ok: true,
        guild: {
          id: guild.id,
          name: guild.name,
          tag: guild.tag,
          leaderId: guild.leader_id.toString(),
          leaderName: guild.leader_name,
          level: guild.level,
          experience: guild.experience.toString(),
          experienceForNextLevel: getGuildLevelExperience(guild.level).toString(),
          treasury: guild.treasury.toString(),
          ...headcount(guild),
          membershipClosed: Boolean(guild.organization_key),
          recruiting: guild.recruiting,
          development: developments.get(guild.id) ?? null,
          bonuses: guild.organization_key ? [] : getGuildBonuses(guild.level),
          createdAt: new Date(guild.created_at).getTime(),
          members: membersResult.rows.map(m => ({
            playerId: m.player_id.toString(),
            playerName: m.player_name,
            role: m.role,
            contribution: m.contribution.toString(),
            joinedAt: new Date(m.joined_at).getTime(),
            totalVolume: (m.total_volume || '0').toString()
          }))
        }
      });
    } catch (e) {
      console.error('Error fetching guild:', e);
      res.status(500).json({ ok: false, error: String(e?.message ?? e) });
    }
  });

  /**
   * POST /api/guilds - Создать гильдию
   */
  app.post('/api/guilds', authMiddleware, async (req, res) => {
    const client = await pool.connect();
    
    try {
      const name = normalizeGuildName(req.body?.name);
      const tag = typeof req.body?.tag === 'string' ? req.body.tag.trim() : '';
      const playerId = req.userId;
      
      if (!name) {
        res.status(400).json({
          ok: false,
          error: 'INVALID_GUILD_NAME',
          message: 'Название: от 3 до 24 символов, хотя бы одна буква или цифра.',
        });
        return;
      }
      
      // Валидация тега
      if (tag.length < GUILD_CONSTANTS.MIN_TAG_LENGTH || tag.length > GUILD_CONSTANTS.MAX_TAG_LENGTH) {
        res.status(400).json({ ok: false, error: 'INVALID_GUILD_TAG', message: 'Тег: от 2 до 4 символов.' });
        return;
      }
      
      // Проверка, что тег содержит только буквы и цифры
      if (!/^[A-Za-z0-9]+$/.test(tag)) {
        res.status(400).json({
          ok: false,
          error: 'INVALID_GUILD_TAG_CHARS',
          message: 'Тег: только латинские буквы и цифры.',
        });
        return;
      }
      
      await client.query('BEGIN');
      
      // Проверяем, не состоит ли игрок уже в гильдии
      const existingMemberResult = await client.query(
        'SELECT guild_id FROM guild_members WHERE player_id = $1',
        [playerId]
      );
      
      if (existingMemberResult.rowCount > 0) {
        await client.query('ROLLBACK');
        res.status(400).json({ ok: false, error: 'ALREADY_IN_GUILD' });
        return;
      }
      
      // Проверяем уникальность имени и тега
      const nameKey = guildNameKey(name);
      const existingGuildResult = await client.query(
        'SELECT id FROM guilds WHERE name_key = $1 OR name = $2 OR LOWER(tag) = LOWER($3)',
        [nameKey, name, tag]
      );
      
      if (existingGuildResult.rowCount > 0) {
        await client.query('ROLLBACK');
        res.status(400).json({ ok: false, error: 'GUILD_NAME_OR_TAG_EXISTS' });
        return;
      }
      
      // Создаём гильдию
      const guildResult = await client.query(`
        INSERT INTO guilds (name, tag, leader_id, max_members, name_key)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *
      `, [name, tag.toUpperCase(), playerId, guildSeats(1), nameKey]);
      
      const guild = guildResult.rows[0];
      
      // Добавляем лидера в члены гильдии
      await client.query(`
        INSERT INTO guild_members (guild_id, player_id, role)
        VALUES ($1, $2, 'leader')
      `, [guild.id, playerId]);
      
      // Обновляем трейдера
      await client.query(`
        INSERT INTO traders (player_id, player_name, guild_id)
        SELECT u.id, ${playerNameSql('u')}, $2::uuid FROM users u WHERE u.id = $1
        ON CONFLICT (player_id) DO UPDATE SET guild_id = $2
      `, [playerId, guild.id]);
      
      await client.query('COMMIT');

      // Основатель — тоже участник: без этого он не видел чат своей гильдии до переподключения.
      realtimeHub.setUserGuild(playerId, guild.id);
      
      res.json({
        ok: true,
        guild: {
          id: guild.id,
          name: guild.name,
          tag: guild.tag,
          leaderId: guild.leader_id.toString(),
          level: guild.level,
          experience: guild.experience.toString(),
          treasury: guild.treasury.toString(),
          maxMembers: guild.max_members,
          bonuses: getGuildBonuses(guild.level),
          createdAt: new Date(guild.created_at).getTime()
        }
      });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      if (isAlreadyInGuild(e)) {
        res.status(400).json({ ok: false, error: 'ALREADY_IN_GUILD', message: 'Вы уже состоите в гильдии.' });
        return;
      }
      // Два одновременных создания с одним названием: проверка выше пропустила оба.
      if (e?.code === '23505') {
        res.status(400).json({ ok: false, error: 'GUILD_NAME_OR_TAG_EXISTS', message: 'Название или тег уже заняты.' });
        return;
      }
      console.error('Error creating guild:', e);
      res.status(500).json({ ok: false, error: String(e?.message ?? e) });
    } finally {
      client.release();
    }
  });

  /**
   * POST /api/guilds/:id/join - Вступить в гильдию
   */
  app.post('/api/guilds/:id/join', authMiddleware, notPaused, async (req, res) => {
    const client = await pool.connect();
    
    try {
      const { id } = req.params;
      const playerId = req.userId;
      
      await client.query('BEGIN');
      
      // Проверяем, не состоит ли игрок уже в гильдии
      const existingMemberResult = await client.query(
        'SELECT guild_id FROM guild_members WHERE player_id = $1',
        [playerId]
      );
      
      if (existingMemberResult.rowCount > 0) {
        await client.query('ROLLBACK');
        res.status(400).json({ ok: false, error: 'ALREADY_IN_GUILD' });
        return;
      }
      
      // Блокировка строки: иначе лимит мест считался по снимку, и на 10 мест входило 16.
      const guild = await lockGuild(client, id);
      
      if (!guild) {
        await client.query('ROLLBACK');
        res.status(404).json({ ok: false, error: 'GUILD_NOT_FOUND' });
        return;
      }
      
      if (!guild.recruiting) {
        await client.query('ROLLBACK');
        res.status(403).json({ ok: false, error: 'GUILD_RECRUITING_CLOSED', message: 'Лидер закрыл набор в эту гильдию.' });
        return;
      }
      
      const ban = (await guildBansOf(client, playerId)).find((b) => b.guildId === id);
      if (ban) {
        await client.query('ROLLBACK');
        const hours = Math.max(1, Math.ceil((ban.until - Date.now()) / 3_600_000));
        res.status(403).json({
          ok: false,
          error: 'GUILD_BAN',
          message: `Вас исключили из этой гильдии. Вернуться можно через ${hours} ч.`,
          until: ban.until,
        });
        return;
      }
      
      // Проверяем количество членов. Места — для живых: персонажи их не занимают.
      const memberCountResult = await client.query(
        `SELECT COUNT(*) FROM guild_members m JOIN users u ON u.id = m.player_id
          WHERE m.guild_id = $1 AND u.ai_character IS NULL`,
        [id]
      );
      
      if (parseInt(memberCountResult.rows[0].count) >= guild.max_members) {
        await client.query('ROLLBACK');
        res.status(400).json({ ok: false, error: 'GUILD_FULL' });
        return;
      }
      
      // Добавляем игрока в гильдию
      await client.query(`
        INSERT INTO guild_members (guild_id, player_id, role)
        VALUES ($1, $2, 'member')
      `, [id, playerId]);
      
      // Обновляем трейдера
      await client.query(`
        INSERT INTO traders (player_id, player_name, guild_id)
        SELECT u.id, ${playerNameSql('u')}, $2::uuid FROM users u WHERE u.id = $1
        ON CONFLICT (player_id) DO UPDATE SET guild_id = $2
      `, [playerId, id]);
      
      const notices = await noteJoined(client, guild, playerId);
      await client.query('COMMIT');
      pushGuildNotices(notices);

      // Открытый SSE-поток игрока держит его guildId, чтобы не запрашивать БД на каждое
      // сообщение чата. После смены членства его надо обновить, иначе игрок не увидит
      // чат новой гильдии до переподключения.
      realtimeHub.setUserGuild(playerId, id);
      // Открытая у других «Гильдия» показывает нового участника сразу, а не через полминуты.
      realtimeHub.broadcastToGuild(id, 'guild.changed', {});

      res.json({ ok: true, message: 'JOINED_GUILD' });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      if (isAlreadyInGuild(e)) {
        res.status(400).json({ ok: false, error: 'ALREADY_IN_GUILD', message: 'Вы уже состоите в гильдии.' });
        return;
      }
      console.error('Error joining guild:', e);
      res.status(500).json({ ok: false, error: String(e?.message ?? e) });
    } finally {
      client.release();
    }
  });

  /**
   * POST /api/guilds/:id/leave - Покинуть гильдию
   */
  app.post('/api/guilds/:id/leave', authMiddleware, async (req, res) => {
    const client = await pool.connect();
    
    try {
      const { id } = req.params;
      const playerId = req.userId;
      
      await client.query('BEGIN');
      const guild = await lockGuild(client, id);
      let notices = [];
      
      // Проверяем членство
      const memberResult = await client.query(
        'SELECT role FROM guild_members WHERE guild_id = $1 AND player_id = $2',
        [id, playerId]
      );
      
      if (memberResult.rowCount === 0) {
        await client.query('ROLLBACK');
        res.status(400).json({ ok: false, error: 'NOT_IN_GUILD' });
        return;
      }
      
      // Лидер не может покинуть гильдию, только передать или распустить
      if (memberResult.rows[0].role === 'leader') {
        // Проверяем, есть ли другие члены
        const otherMembersResult = await client.query(
          'SELECT COUNT(*) FROM guild_members WHERE guild_id = $1 AND player_id != $2',
          [id, playerId]
        );
        
        if (parseInt(otherMembersResult.rows[0].count) > 0) {
          await client.query('ROLLBACK');
          res.status(400).json({ ok: false, error: 'LEADER_CANNOT_LEAVE' });
          return;
        }
        
        // Если лидер единственный член - распускаем гильдию
        await client.query('DELETE FROM guilds WHERE id = $1', [id]);
      } else {
        // Удаляем из членов
        await client.query(
          'DELETE FROM guild_members WHERE guild_id = $1 AND player_id = $2',
          [id, playerId]
        );
        notices = await noteLeft(client, guild, playerId);
      }
      
      // Обновляем трейдера
      await client.query(
        'UPDATE traders SET guild_id = NULL WHERE player_id = $1',
        [playerId]
      );
      
      await client.query('COMMIT');
      pushGuildNotices(notices);

      // См. пояснение в JOINED_GUILD: сбрасываем гильдию в открытых потоках, иначе
      // вышедший продолжал бы получать сообщения покинутой гильдии.
      realtimeHub.setUserGuild(playerId, null);
      realtimeHub.broadcastToGuild(id, 'guild.changed', {});

      res.json({ ok: true, message: 'LEFT_GUILD' });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('Error leaving guild:', e);
      res.status(500).json({ ok: false, error: String(e?.message ?? e) });
    } finally {
      client.release();
    }
  });

  /**
   * POST /api/guilds/:id/promote - Повысить участника
   */
  app.post('/api/guilds/:id/promote', authMiddleware, async (req, res) => {
    const client = await pool.connect();
    
    try {
      const { id } = req.params;
      const targetPlayerId = readPlayerId(req.body?.targetPlayerId);
      const playerId = req.userId;
      
      if (targetPlayerId === null) {
        res.status(400).json({ ok: false, error: 'INVALID_PLAYER_ID', message: 'Не указан участник.' });
        return;
      }
      
      await client.query('BEGIN');
      const guild = await lockGuild(client, id);
      
      // Проверяем, что запрашивающий - лидер или офицер
      const requesterResult = await client.query(
        'SELECT role FROM guild_members WHERE guild_id = $1 AND player_id = $2',
        [id, playerId]
      );
      
      if (requesterResult.rowCount === 0 || !['leader', 'officer'].includes(requesterResult.rows[0].role)) {
        await client.query('ROLLBACK');
        res.status(403).json({ ok: false, error: 'INSUFFICIENT_PERMISSIONS' });
        return;
      }
      
      // Получаем текущую роль цели
      const targetResult = await client.query(
        'SELECT role FROM guild_members WHERE guild_id = $1 AND player_id = $2',
        [id, targetPlayerId]
      );
      
      if (targetResult.rowCount === 0) {
        await client.query('ROLLBACK');
        res.status(404).json({ ok: false, error: 'MEMBER_NOT_FOUND' });
        return;
      }
      
      const currentRole = targetResult.rows[0].role;
      let newRole;
      
      /*
       * Одна ручка делает и офицера, и нового лидера — смотря по текущей роли. Двойной клик по
       * «Повысить» отдавал бы гильдию, поэтому экран присылает роль, которую видел игрок.
       */
      const expectedRole = req.body?.expectedRole;
      if (expectedRole !== undefined && expectedRole !== currentRole) {
        await client.query('ROLLBACK');
        res.status(409).json({ ok: false, error: 'ROLE_CHANGED', message: 'Роль участника уже изменилась.' });
        return;
      }
      
      if (currentRole === 'member') {
        newRole = 'officer';
      } else if (currentRole === 'officer' && requesterResult.rows[0].role === 'leader') {
        // Передача лидерства
        newRole = 'leader';
        await client.query(
          'UPDATE guild_members SET role = $1 WHERE guild_id = $2 AND player_id = $3',
          ['officer', id, playerId]
        );
        await client.query(
          'UPDATE guilds SET leader_id = $1 WHERE id = $2',
          [targetPlayerId, id]
        );
      } else {
        await client.query('ROLLBACK');
        res.status(400).json({ ok: false, error: 'CANNOT_PROMOTE' });
        return;
      }
      
      await client.query(
        'UPDATE guild_members SET role = $1 WHERE guild_id = $2 AND player_id = $3',
        [newRole, id, targetPlayerId]
      );
      
      const notices = newRole === 'leader'
        ? await noteNewLeader(client, guild, targetPlayerId, { formerId: playerId })
        : await noteRole(client, guild, { playerId: targetPlayerId, actorId: playerId, role: newRole });
      await client.query('COMMIT');
      pushGuildNotices(notices);
      // Новый лидер видит свои права сразу: до этого полминуты читал «вы: Офицер» и «Покинуть гильдию».
      realtimeHub.broadcastToGuild(id, 'guild.changed', {});
      
      res.json({ ok: true, newRole });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('Error promoting member:', e);
      res.status(500).json({ ok: false, error: String(e?.message ?? e) });
    } finally {
      client.release();
    }
  });

  /**
   * POST /api/guilds/:id/demote - Понизить участника
   */
  app.post('/api/guilds/:id/demote', authMiddleware, async (req, res) => {
    const client = await pool.connect();
    
    try {
      const { id } = req.params;
      const targetPlayerId = readPlayerId(req.body?.targetPlayerId);
      const playerId = req.userId;
      
      if (targetPlayerId === null) {
        res.status(400).json({ ok: false, error: 'INVALID_PLAYER_ID', message: 'Не указан участник.' });
        return;
      }
      
      await client.query('BEGIN');
      const guild = await lockGuild(client, id);
      
      // Проверяем, что запрашивающий - лидер
      const requesterResult = await client.query(
        'SELECT role FROM guild_members WHERE guild_id = $1 AND player_id = $2',
        [id, playerId]
      );
      
      if (requesterResult.rowCount === 0 || requesterResult.rows[0].role !== 'leader') {
        await client.query('ROLLBACK');
        res.status(403).json({ ok: false, error: 'INSUFFICIENT_PERMISSIONS' });
        return;
      }
      
      // Получаем текущую роль цели
      const targetResult = await client.query(
        'SELECT role FROM guild_members WHERE guild_id = $1 AND player_id = $2',
        [id, targetPlayerId]
      );
      
      if (targetResult.rowCount === 0) {
        await client.query('ROLLBACK');
        res.status(404).json({ ok: false, error: 'MEMBER_NOT_FOUND' });
        return;
      }
      
      if (targetResult.rows[0].role !== 'officer') {
        await client.query('ROLLBACK');
        res.status(400).json({ ok: false, error: 'CANNOT_DEMOTE' });
        return;
      }
      
      await client.query(
        'UPDATE guild_members SET role = $1 WHERE guild_id = $2 AND player_id = $3',
        ['member', id, targetPlayerId]
      );
      
      const notices = await noteRole(client, guild, { playerId: targetPlayerId, actorId: playerId, role: 'member' });
      await client.query('COMMIT');
      pushGuildNotices(notices);
      realtimeHub.broadcastToGuild(id, 'guild.changed', {});
      
      res.json({ ok: true, newRole: 'member' });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('Error demoting member:', e);
      res.status(500).json({ ok: false, error: String(e?.message ?? e) });
    } finally {
      client.release();
    }
  });

  /**
   * POST /api/guilds/:id/kick - Исключить участника
   */
  app.post('/api/guilds/:id/kick', authMiddleware, async (req, res) => {
    const client = await pool.connect();
    
    try {
      const { id } = req.params;
      const targetPlayerId = readPlayerId(req.body?.targetPlayerId);
      const playerId = req.userId;
      
      if (targetPlayerId === null) {
        res.status(400).json({ ok: false, error: 'INVALID_PLAYER_ID', message: 'Не указан участник.' });
        return;
      }
      
      await client.query('BEGIN');
      const guild = await lockGuild(client, id);
      
      // Проверяем, что запрашивающий - лидер или офицер
      const requesterResult = await client.query(
        'SELECT role FROM guild_members WHERE guild_id = $1 AND player_id = $2',
        [id, playerId]
      );
      
      if (requesterResult.rowCount === 0 || !['leader', 'officer'].includes(requesterResult.rows[0].role)) {
        await client.query('ROLLBACK');
        res.status(403).json({ ok: false, error: 'INSUFFICIENT_PERMISSIONS' });
        return;
      }
      
      // Получаем роль цели
      const targetResult = await client.query(
        'SELECT role FROM guild_members WHERE guild_id = $1 AND player_id = $2',
        [id, targetPlayerId]
      );
      
      if (targetResult.rowCount === 0) {
        await client.query('ROLLBACK');
        res.status(404).json({ ok: false, error: 'MEMBER_NOT_FOUND' });
        return;
      }
      
      // Офицер не может исключить офицера или лидера
      if (requesterResult.rows[0].role === 'officer' && targetResult.rows[0].role !== 'member') {
        await client.query('ROLLBACK');
        res.status(403).json({ ok: false, error: 'CANNOT_KICK_OFFICER' });
        return;
      }
      
      // Лидера нельзя исключить
      if (targetResult.rows[0].role === 'leader') {
        await client.query('ROLLBACK');
        res.status(400).json({ ok: false, error: 'CANNOT_KICK_LEADER' });
        return;
      }
      
      const lost = await liveBoostsOf(client, id, targetPlayerId);
      
      // Удаляем участника
      await client.query(
        'DELETE FROM guild_members WHERE guild_id = $1 AND player_id = $2',
        [id, targetPlayerId]
      );
      
      // Обновляем трейдера
      await client.query(
        'UPDATE traders SET guild_id = NULL WHERE player_id = $1',
        [targetPlayerId]
      );
      
      const banHours = await banFromGuild(client, id, targetPlayerId);
      const notices = await noteKicked(client, guild, { playerId: targetPlayerId, actorId: playerId, lost, banHours });
      await client.query('COMMIT');
      pushGuildNotices(notices);

      // Исключённый не должен продолжать читать чат гильдии через открытый поток.
      realtimeHub.setUserGuild(targetPlayerId, null);
      realtimeHub.broadcastToGuild(id, 'guild.changed', {});

      res.json({ ok: true, message: 'MEMBER_KICKED' });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('Error kicking member:', e);
      res.status(500).json({ ok: false, error: String(e?.message ?? e) });
    } finally {
      client.release();
    }
  });

  /**
   * DELETE /api/guilds/:id - Распустить гильдию (только лидер)
   *
   * Раньше гильдию мог закрыть только лидер, оставшийся в ней один: остальных приходилось
   * исключать по одному (аудит 12.2026, п. 53). Состав, чат и заявки уходят каскадом, у
   * трейдеров гильдию обнуляет внешний ключ. Казна не возвращается: до этой же даты взносы
   * ничего не стоили, и возврат раздал бы кредиты, которых никто не вносил.
   */
  app.delete('/api/guilds/:id', authMiddleware, async (req, res) => {
    const client = await pool.connect();
    
    try {
      const { id } = req.params;
      
      await client.query('BEGIN');
      const guild = await lockGuild(client, id);
      if (!guild) {
        await client.query('ROLLBACK');
        res.status(404).json({ ok: false, error: 'GUILD_NOT_FOUND', message: 'Гильдия не найдена.' });
        return;
      }
      
      const members = await client.query('SELECT player_id, role FROM guild_members WHERE guild_id = $1', [id]);
      const mine = members.rows.find((row) => row.player_id === req.userId);
      if (mine?.role !== 'leader') {
        await client.query('ROLLBACK');
        res.status(403).json({
          ok: false,
          error: 'INSUFFICIENT_PERMISSIONS',
          message: 'Распустить гильдию может только лидер.',
        });
        return;
      }
      
      const notices = await noteDisbanded(client, guild,
        await lostOnDisband(client, guild, members.rows.map((row) => row.player_id).filter((memberId) => memberId !== req.userId)));
      
      // traders — до guilds: сделка на бирже берёт эти строки в том же порядке.
      await client.query('UPDATE traders SET guild_id = NULL WHERE guild_id = $1', [id]);
      await client.query('DELETE FROM guilds WHERE id = $1', [id]);
      await client.query('COMMIT');
      pushGuildNotices(notices);
      
      for (const row of members.rows) realtimeHub.setUserGuild(row.player_id, null);
      
      res.json({ ok: true, message: 'GUILD_DISBANDED', members: members.rowCount });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('Error disbanding guild:', e);
      res.status(500).json({ ok: false, error: String(e?.message ?? e) });
    } finally {
      client.release();
    }
  });

  /**
   * POST /api/guilds/:id/recruiting - Открыть или закрыть набор (только лидер, bigplan 77)
   *
   * Вступить мог любой одним нажатием, и своей компанией играть было нельзя.
   */
  app.post('/api/guilds/:id/recruiting', authMiddleware, async (req, res) => {
    const open = req.body?.open;
    if (typeof open !== 'boolean') {
      res.status(400).json({ ok: false, error: 'INVALID_RECRUITING' });
      return;
    }
    try {
      const { rowCount } = await pool.query(
        `UPDATE guilds g SET recruiting = $3 WHERE g.id = $1
            AND EXISTS (SELECT 1 FROM guild_members m WHERE m.guild_id = g.id AND m.player_id = $2 AND m.role = 'leader')`,
        [req.params.id, req.userId, open]
      );
      if (rowCount === 0) {
        res.status(403).json({ ok: false, error: 'INSUFFICIENT_PERMISSIONS', message: 'Набором распоряжается лидер.' });
        return;
      }
      realtimeHub.broadcastToGuild(req.params.id, 'guild.changed', {});
      res.json({ ok: true, recruiting: open });
    } catch (e) {
      console.error('Error changing guild recruiting:', e);
      res.status(500).json({ ok: false, error: 'INTERNAL_ERROR' });
    }
  });

  /**
   * POST /api/guilds/:id/treasury/deposit - Внести в казну
   *
   * Взнос списывается из биржевого сейфа игрока в той же транзакции (аудит 12.2026, п. 30).
   * Раньше сумма бралась из запроса на веру: 135 запросов без единого кредита поднимали гильдию
   * до 10-го уровня, а `1e400` записывал в казну Infinity. Проверка суммы — та же, что у
   * остальных операций сейфа: больше нуля, конечная, до 6 знаков после запятой.
   *
   * Порядок блокировок: сейф, затем гильдия. Так же идёт сделка на бирже (сейфы сторон, потом
   * опыт гильдии) — обратный порядок дал бы взаимную блокировку.
   */
  app.post('/api/guilds/:id/treasury/deposit', authMiddleware, notPaused, async (req, res) => {
    const { id } = req.params;
    const playerId = req.userId;
    const amount = readPositiveAmount(req.body?.amount);
    if (amount === null) {
      res.status(400).json({
        ok: false,
        error: 'INVALID_AMOUNT',
        message: 'Сумма взноса — положительное число, не больше 6 знаков после запятой.',
      });
      return;
    }
    
    let client;
    try {
      client = await beginTx(pool);
      
      const vault = await lockVaultRows(client, [{ playerId, resource: VAULT_CREDITS }]);
      const depositAmount = fromUnits(amount);
      
      const treasury = await client.query(
        `UPDATE guilds
            SET treasury = treasury + $1::numeric,
                treasury_total = COALESCE(treasury_total, treasury) + $1::numeric
          WHERE id = $2
          RETURNING (treasury_total - $1::numeric)::text AS before, treasury_total::text AS after`,
        [depositAmount, id]
      );
      
      // Членство проверяет сама запись вклада: исключённый в эту же секунду не должен заплатить.
      const memberResult = await client.query(
        'UPDATE guild_members SET contribution = contribution + $1::numeric WHERE guild_id = $2 AND player_id = $3',
        [depositAmount, id, playerId]
      );
      
      if (memberResult.rowCount === 0) {
        await client.query('ROLLBACK');
        res.status(400).json({ ok: false, error: 'NOT_IN_GUILD', message: 'Вы не состоите в этой гильдии.' });
        return;
      }
      
      const { availableU } = vaultBalance(vault, playerId, VAULT_CREDITS);
      if (availableU < amount) {
        await client.query('ROLLBACK');
        res.status(400).json({
          ok: false,
          error: 'INSUFFICIENT_VAULT_BALANCE',
          message: 'В сейфе биржи не хватает кредитов для взноса.',
          available: fromUnits(availableU),
        });
        return;
      }
      
      const after = await vaultDebit(client, playerId, VAULT_CREDITS, amount, 'guild_treasury_deposit', id);
      
      /*
       * Опыт за взнос — ЛОГАРИФМ казны, а не «кредит/100» (Scens/15, §7).
       *
       * Старая линейная шкала ломалась о Decimal-экономику: на первом забеге до 10-го
       * уровня было не добраться, а уже на третьем престиже один игрок закрывал гильдию
       * целиком за минуту, после чего вклад терял смысл навсегда. Основной источник
       * опыта теперь — действия (закрытые сделки), а взнос остаётся как ускоритель,
       * который нельзя превратить в кнопку «победить».
       */
      const { before, after: total } = treasury.rows[0];
      const experience = depositExperience(before, total);
      await grantGuildExperience(client, id, experience);
      
      await client.query('COMMIT');
      // Казна общая: у открывших «Гильдию» остаток меняется сразу. Отдельным сообщением о взносе не беспокоим.
      realtimeHub.broadcastToGuild(id, 'guild.changed', {});
      
      res.json({
        ok: true,
        message: 'DEPOSIT_SUCCESS',
        amount: depositAmount,
        experience,
        vaultBalance: fromUnits(after.availableU),
      });
    } catch (e) {
      await client?.query('ROLLBACK').catch(() => {});
      if (isBusyError(e)) {
        res.status(503).json({ ok: false, error: 'MARKET_BUSY', message: 'Сейф занят, повторите через несколько секунд.' });
        return;
      }
      console.error('Error depositing to treasury:', e);
      res.status(500).json({ ok: false, error: String(e?.message ?? e) });
    } finally {
      client?.release();
    }
  });

  /**
   * POST /api/guilds/:id/boosts - Купить усиление за казну (правила — guild-boosts.js)
   *
   * Замок гильдии держит и состав, и цену: две покупки одновременно идут по очереди, и вторая
   * увидит уже подросшую цену. Сейфов покупка не касается, поэтому с взносом (сейф → гильдия) и
   * сделкой на бирже взаимной блокировки быть не может.
   */
  app.post('/api/guilds/:id/boosts', authMiddleware, async (req, res) => {
    const { id } = req.params;
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const guild = await lockGuild(client, id);
      const result = guild
        ? await buyGuildBoost(client, {
            guild,
            playerId: req.userId,
            kind: req.body?.kind,
            expectedPrice: req.body?.expectedPrice,
          })
        : { ok: false, status: 404, error: 'GUILD_NOT_FOUND', message: 'Гильдия не найдена.' };
      if (!result.ok) {
        await client.query('ROLLBACK');
        const { status, ...body } = result;
        res.status(status).json(body);
        return;
      }
      const notices = await noteBoostBought(client, guild, result, req.userId);
      await client.query('COMMIT');
      pushGuildNotices(notices);
      realtimeHub.broadcastToGuild(id, 'guild.changed', {});
      res.json(result);
    } catch (e) {
      await client?.query('ROLLBACK').catch(() => {});
      console.error('Error buying guild boost:', e);
      res.status(500).json({ ok: false, error: 'BOOST_FAILED', message: 'Не удалось купить усиление. Казна не тронута.' });
    } finally {
      client?.release();
    }
  });

  // ==========================================
  // ЧАТ ГИЛЬДИИ
  // ==========================================

  /**
   * GET /api/guilds/:id/chat - Получить сообщения чата
   */
  app.get('/api/guilds/:id/chat', authMiddleware, async (req, res) => {
    try {
      const { id } = req.params;
      const playerId = req.userId;
      
      // Проверяем членство
      const memberResult = await pool.query(
        'SELECT * FROM guild_members WHERE guild_id = $1 AND player_id = $2',
        [id, playerId]
      );
      
      if (memberResult.rowCount === 0) {
        res.status(403).json({ ok: false, error: 'NOT_IN_GUILD' });
        return;
      }
      
      const result = await pool.query(`
        SELECT c.*, ${playerNameSql('u')} AS public_name
        FROM guild_chat c JOIN users u ON u.id = c.player_id
        WHERE c.guild_id = $1
        ORDER BY c.created_at DESC
        LIMIT $2
      `, [id, GUILD_CONSTANTS.CHAT_MESSAGE_LIMIT]);
      
      res.json({
        ok: true,
        messages: result.rows.reverse().map(row => ({
          id: row.id.toString(),
          guildId: row.guild_id,
          playerId: row.player_id.toString(),
          // Нынешнее имя, а не копия из строки: в старых там лежала почта.
          playerName: row.public_name,
          message: row.message,
          createdAt: new Date(row.created_at).getTime()
        }))
      });
    } catch (e) {
      console.error('Error fetching guild chat:', e);
      res.status(500).json({ ok: false, error: String(e?.message ?? e) });
    }
  });

  /**
   * POST /api/guilds/:id/chat - Отправить сообщение
   */
  app.post('/api/guilds/:id/chat', authMiddleware, async (req, res) => {
    try {
      const { id } = req.params;
      const playerId = req.userId;
      
      // Те же правила, что у общего чата: число вместо текста давало 500, перевод строки рвал SSE.
      const message = normalizeMessage(req.body?.message);
      if (!message) {
        res.status(400).json({ ok: false, error: 'INVALID_MESSAGE' });
        return;
      }
      
      // Проверяем членство
      const memberResult = await pool.query(
        'SELECT 1 FROM guild_members WHERE guild_id = $1 AND player_id = $2',
        [id, playerId]
      );
      
      if (memberResult.rowCount === 0) {
        res.status(403).json({ ok: false, error: 'NOT_IN_GUILD' });
        return;
      }
      
      const limit = checkRateLimit(playerId, Date.now());
      if (!limit.ok) {
        res.status(429).json({ ok: false, error: limit.error, retryAfterMs: limit.retryAfterMs });
        return;
      }
      
      const saved = await postGuildMessage(pool, {
        guildId: id, playerId, message, chapter: readChapter(req.body.chapter),
      });
      res.json({ ok: true, message: saved });
    } catch (e) {
      console.error('Error sending guild message:', e);
      res.status(500).json({ ok: false, error: String(e?.message ?? e) });
    }
  });
}

export { GUILD_CONSTANTS, getGuildLevelExperience, getGuildBonuses };
