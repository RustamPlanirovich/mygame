/**
 * Модуль торговых гильдий
 * Фаза 1: Мультиплеерная торговля
 */

import { getTradingGuildDevelopments } from './trading-guild/index.js';
import { realtimeHub } from './realtime.js';
// Пороги бонусов держит guild-bonuses.js: их же читает рынок, иначе панель
// гильдии и биржа расходятся (Scens/15, §7).
import { depositExperience, getGuildBonuses, guildLevelExperience } from './guild-bonuses.js';
import { buyGuildBoost, describeGuildBoosts } from './guild-boosts.js';
import { grantGuildExperience } from './guild-progress.js';
import { checkRateLimit, displayNameFromEmail, normalizeMessage, readChapter } from './chat.js';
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
  BASE_MAX_MEMBERS: 10,
  MAX_LEVEL: 10,
  CHAT_MESSAGE_LIMIT: 100,  // Последние 100 сообщений
};

/**
 * Получение максимального количества членов по уровню
 */
function getMaxGuildMembers(level) {
  return GUILD_CONSTANTS.BASE_MAX_MEMBERS + (level - 1) * 5;
}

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
export async function postGuildMessage(pool, { guildId, playerId, playerName, message, chapter = null }) {
  const { rows: [row] } = await pool.query(
    `INSERT INTO guild_chat (guild_id, player_id, player_name, message, chapter)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [guildId, playerId, playerName, message, chapter]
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
          split_part(u.email, '@', 1) as leader_name
        FROM guilds g
        LEFT JOIN users u ON g.leader_id = u.id
        ${HEADCOUNT}
      `;
      
      const params = [];
      let paramIndex = 1;
      
      let where = ` WHERE NOT ${PAUSED}`;
      if (search) {
        where += ` AND (g.name ILIKE $${paramIndex} OR g.tag ILIKE $${paramIndex})`;
        params.push(`%${search}%`);
        paramIndex++;
      }

      query += where;
      // Сравниваем живых: персонажи не поднимают гильдию выше чужих.
      query += ` ORDER BY g.level DESC, n.members - n.characters DESC`;
      query += ` LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
      params.push(limit, offset);
      
      const result = await pool.query(query, params);
      
      const developments = await getTradingGuildDevelopments(pool);
      const countResult = await pool.query(`SELECT COUNT(*) FROM guilds g${where}`, search ? [`%${search}%`] : []);
      
      res.json({
        ok: true,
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
          membershipClosed: Boolean(row.organization_key),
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
          split_part(u.email, '@', 1) as leader_name
        FROM guild_members gm
        JOIN guilds g ON gm.guild_id = g.id
        LEFT JOIN users u ON g.leader_id = u.id
        ${HEADCOUNT}
        WHERE gm.player_id = $1
      `, [playerId]);
      
      if (result.rowCount === 0) {
        res.json({ ok: true, guild: null });
        return;
      }
      
      const row = result.rows[0];
      
      res.json({
        ok: true,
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
          ...headcount(row),
          membershipClosed: Boolean(row.organization_key),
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
          split_part(u.email, '@', 1) as leader_name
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
          u.email as player_name,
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
          development: developments.get(guild.id) ?? null,
          bonuses: guild.organization_key ? [] : getGuildBonuses(guild.level),
          createdAt: new Date(guild.created_at).getTime(),
          members: membersResult.rows.map(m => ({
            playerId: m.player_id.toString(),
            // Имя, а не адрес почты: ручка открыта без входа (аудит 12.2026, п. 95).
            playerName: displayNameFromEmail(m.player_name),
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
      const existingGuildResult = await client.query(
        'SELECT id FROM guilds WHERE LOWER(name) = LOWER($1) OR LOWER(tag) = LOWER($2)',
        [name, tag]
      );
      
      if (existingGuildResult.rowCount > 0) {
        await client.query('ROLLBACK');
        res.status(400).json({ ok: false, error: 'GUILD_NAME_OR_TAG_EXISTS' });
        return;
      }
      
      // Создаём гильдию
      const guildResult = await client.query(`
        INSERT INTO guilds (name, tag, leader_id, max_members)
        VALUES ($1, $2, $3, $4)
        RETURNING *
      `, [name, tag.toUpperCase(), playerId, GUILD_CONSTANTS.BASE_MAX_MEMBERS]);
      
      const guild = guildResult.rows[0];
      
      // Добавляем лидера в члены гильдии
      await client.query(`
        INSERT INTO guild_members (guild_id, player_id, role)
        VALUES ($1, $2, 'leader')
      `, [guild.id, playerId]);
      
      // Обновляем трейдера
      await client.query(`
        INSERT INTO traders (player_id, player_name, guild_id)
        VALUES ($1, $3, $2)
        ON CONFLICT (player_id) DO UPDATE SET guild_id = $2
      `, [playerId, guild.id, displayNameFromEmail(req.userEmail)]);
      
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
        VALUES ($1, $3, $2)
        ON CONFLICT (player_id) DO UPDATE SET guild_id = $2
      `, [playerId, id, displayNameFromEmail(req.userEmail)]);
      
      await client.query('COMMIT');

      // Открытый SSE-поток игрока держит его guildId, чтобы не запрашивать БД на каждое
      // сообщение чата. После смены членства его надо обновить, иначе игрок не увидит
      // чат новой гильдии до переподключения.
      realtimeHub.setUserGuild(playerId, id);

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
      await lockGuild(client, id);
      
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
      }
      
      // Обновляем трейдера
      await client.query(
        'UPDATE traders SET guild_id = NULL WHERE player_id = $1',
        [playerId]
      );
      
      await client.query('COMMIT');

      // См. пояснение в JOINED_GUILD: сбрасываем гильдию в открытых потоках, иначе
      // вышедший продолжал бы получать сообщения покинутой гильдии.
      realtimeHub.setUserGuild(playerId, null);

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
      await lockGuild(client, id);
      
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
      
      await client.query('COMMIT');
      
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
      await lockGuild(client, id);
      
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
      
      await client.query('COMMIT');
      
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
      await lockGuild(client, id);
      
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
      
      await client.query('COMMIT');

      // Исключённый не должен продолжать читать чат гильдии через открытый поток.
      realtimeHub.setUserGuild(targetPlayerId, null);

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
      
      // traders — до guilds: сделка на бирже берёт эти строки в том же порядке.
      await client.query('UPDATE traders SET guild_id = NULL WHERE guild_id = $1', [id]);
      await client.query('DELETE FROM guilds WHERE id = $1', [id]);
      await client.query('COMMIT');
      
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
      await grantGuildExperience(client, id, depositExperience(before, total));
      
      await client.query('COMMIT');
      
      res.json({
        ok: true,
        message: 'DEPOSIT_SUCCESS',
        amount: depositAmount,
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
            playerName: displayNameFromEmail(req.userEmail),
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
      await client.query('COMMIT');
      realtimeHub.broadcastToGuild(id, 'guild.changed', {
        boost: { kind: result.kind, strength: result.strength, buyerId: String(req.userId) },
      });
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
        SELECT * FROM guild_chat
        WHERE guild_id = $1
        ORDER BY created_at DESC
        LIMIT $2
      `, [id, GUILD_CONSTANTS.CHAT_MESSAGE_LIMIT]);
      
      res.json({
        ok: true,
        messages: result.rows.reverse().map(row => ({
          id: row.id.toString(),
          guildId: row.guild_id,
          playerId: row.player_id.toString(),
          // В старых строках лежит адрес почты целиком — обрезаем при чтении (аудит 12.2026, п. 95).
          playerName: displayNameFromEmail(row.player_name),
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
      const memberResult = await pool.query(`
        SELECT gm.*, u.email as player_name
        FROM guild_members gm
        JOIN users u ON gm.player_id = u.id
        WHERE gm.guild_id = $1 AND gm.player_id = $2
      `, [id, playerId]);
      
      if (memberResult.rowCount === 0) {
        res.status(403).json({ ok: false, error: 'NOT_IN_GUILD' });
        return;
      }
      
      const limit = checkRateLimit(playerId, Date.now());
      if (!limit.ok) {
        res.status(429).json({ ok: false, error: limit.error });
        return;
      }
      
      const saved = await postGuildMessage(pool, {
        guildId: id, playerId, playerName: displayNameFromEmail(memberResult.rows[0].player_name), message,
        chapter: readChapter(req.body.chapter),
      });
      res.json({ ok: true, message: saved });
    } catch (e) {
      console.error('Error sending guild message:', e);
      res.status(500).json({ ok: false, error: String(e?.message ?? e) });
    }
  });
}

export { GUILD_CONSTANTS, getMaxGuildMembers, getGuildLevelExperience, getGuildBonuses };
