/** Что нужно виртуальным игрокам в базе до начала и что обязано там найтись после. */
import { encodePasswordForStorage } from '../../server/auth-password.js';
import { CREDITS, RESOURCES } from './player.mjs';

const PASSWORD = 'proverka-nagruzki';
/** Как распределены размеры партий в настоящей игре (12.2026): половина до 40 КБ, самая большая — 1,4 МБ. */
const SAVE_SIZES = [[0.5, 40], [0.8, 300], [0.95, 500], [1, 1400]];
const GUILD_SIZE = 12;

/** Партия нужного размера из тех, что есть в копии; не хватает — та же партия с повторёнными секциями. */
function savesBySize(saves) {
  return SAVE_SIZES.map(([share, kb]) => {
    const fit = [...saves].sort((a, b) => Math.abs(a.kb - kb) - Math.abs(b.kb - kb))[0];
    const data = { ...fit.data, currency: { ...fit.data.currency, credits: '1000000000' } };
    // Карта дня и песочница закрывают взносы в сейф — здесь это обычная игра.
    if (data.maps) data.maps = { ...data.maps, sandboxRun: false, currentMapId: data.maps.currentMapId === 'map_creative' ? null : data.maps.currentMapId };
    for (let n = 1; JSON.stringify(data).length < kb * 1024 * 0.8; n += 1) data[`loadPad${n}`] = fit.data;
    return { share, json: JSON.stringify(data) };
  });
}

/** Довести таблицы биржи до размеров живой базы: на пустых запросы быстрые всегда. */
async function growMarket(pool, { orders, ledger, prices }) {
  const { rows: [{ id }] } = await pool.query(
    "INSERT INTO users (email, password) VALUES ('load-history@load.invalid', '') ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id");
  const missing = async (table, want) => Math.max(0, want - (await pool.query(`SELECT COUNT(*)::int AS n FROM ${table}`)).rows[0].n);
  await pool.query(
    `INSERT INTO market_orders (player_id, order_type, resource, quantity, price_per_unit, status, created_at, expires_at)
     SELECT $1, 'buy', (ARRAY['ore','ice','carbon','steel'])[1 + n % 4], 100, 1, 'cancelled', NOW() - n * INTERVAL '1 minute', NOW() - n * INTERVAL '1 minute'
       FROM generate_series(1, $2::int) n`, [id, await missing('market_orders', orders)]);
  await pool.query(
    `INSERT INTO market_vault_ledger (player_id, resource, delta, reason, balance_after, created_at)
     SELECT $1, 'ore', CASE WHEN n % 2 = 0 THEN 1 ELSE -1 END, 'load_history', 0, NOW() - n * INTERVAL '30 seconds' FROM generate_series(1, $2::int) n`,
    [id, 2 * Math.ceil(await missing('market_vault_ledger', ledger) / 2)]);
  await pool.query(
    `INSERT INTO market_price_history (resource, price, volume, recorded_at)
     SELECT (ARRAY['ore','ice','carbon','steel'])[1 + n % 4], 2, 10, NOW() - n * INTERVAL '20 seconds' FROM generate_series(1, $1::int) n`,
    [await missing('market_price_history', prices)]);
  await pool.query('ANALYZE');
}

/** @returns {Promise<{ index: number, email: string, password: string, address: string, saveJson: string, guildId: string | null }[]>} */
export async function preparePlayers(pool, { count, run }) {
  // Нейросеть платная, а ключ в копии может оказаться настоящим.
  await pool.query('DELETE FROM ai_connection');
  await pool.query('UPDATE ai_characters SET enabled = TRUE WHERE NOT removed');
  await growMarket(pool, { orders: 69_000, ledger: 236_000, prices: 105_000 });

  const { rows } = await pool.query("SELECT data, length(data::text) / 1024 AS kb FROM game_save WHERE name NOT LIKE 'load%' AND data ? 'currency'");
  if (rows.length === 0) throw new Error('в копии базы нет ни одной партии: взять размер и состав сохранений не с чего');
  const sizes = savesBySize(rows);
  const password = await encodePasswordForStorage(PASSWORD);
  const players = [];
  let guildId = null;
  for (let index = 0; index < count; index += 1) {
    const email = `load-${run}-${index}@load.invalid`;
    const { json } = sizes.find(({ share }) => (index + 0.5) / count <= share);
    const { rows: [{ id }] } = await pool.query('INSERT INTO users (email, password) VALUES ($1, $2) RETURNING id', [email, password]);
    const { rows: [{ slot }] } = await pool.query("INSERT INTO game_slots (user_id, name) VALUES ($1, 'load') RETURNING id AS slot", [id]);
    const { rows: [{ save }] } = await pool.query(
      "INSERT INTO game_save (user_id, slot_id, name, save_type, data, vault_seq) VALUES ($1, $2, 'load', 'auto', $3, 0) RETURNING id AS save", [id, slot, json]);
    await pool.query('UPDATE users SET current_slot_id = $2, current_save_id = $3 WHERE id = $1', [id, slot, save]);
    const funds = Object.entries({ [CREDITS]: 1_000_000, ...Object.fromEntries(Object.keys(RESOURCES).map((r) => [r, 50_000])) });
    for (const [resource, amount] of funds) {
      await pool.query('INSERT INTO market_vault (player_id, resource, available) VALUES ($1, $2, $3)', [id, resource, amount]);
      await pool.query("INSERT INTO market_vault_ledger (player_id, resource, delta, reason, balance_after) VALUES ($1, $2, $3, 'load_start', $3)", [id, resource, amount]);
    }
    // Каждый шестой играет без гильдии.
    if (index % 6 !== 5) {
      if (index % GUILD_SIZE === 0) {
        // Тег — не длиннее четырёх знаков и ни у кого не повторяется, в том числе у гильдий прошлых проверок.
        ({ rows: [{ id: guildId }] } = await pool.query(
          `INSERT INTO guilds (name, tag, leader_id)
           SELECT $1, to_hex(n), $2 FROM generate_series(4096, 65535) n WHERE NOT EXISTS (SELECT 1 FROM guilds WHERE tag = to_hex(n)) LIMIT 1
           RETURNING id`, [`Нагрузка ${run}-${index}`, id]));
      }
      await pool.query('INSERT INTO guild_members (guild_id, player_id, role) VALUES ($1, $2, $3)', [guildId, id, index % GUILD_SIZE === 0 ? 'leader' : 'member']);
      await pool.query('INSERT INTO traders (player_id, player_name, guild_id) VALUES ($1, $2, $3)', [id, email.split('@')[0], guildId]);
    }
    players.push({ index, email, password: PASSWORD, address: `10.${index >> 16}.${(index >> 8) & 255}.${index & 255}`, saveJson: json, guildId: index % 6 === 5 ? null : guildId });
  }
  return players;
}

/** Всё, что сервер подтвердил игрокам, против того, что лежит в базе. Возвращает список расхождений. */
export async function findLosses(pool, players) {
  const losses = [];
  const played = players.filter((p) => p.slotId);
  for (const { who, acked, slotId } of played) {
    const { rows: [row] } = await pool.query("SELECT (data->>'loadMark')::int AS mark FROM game_save WHERE slot_id = $1 AND save_type = 'auto' ORDER BY updated_at DESC LIMIT 1", [slotId]);
    // Больше подтверждённого быть может: запись прошла, а ответ потерялся при перезапуске.
    if ((row?.mark ?? 0) < acked.mark) losses.push(`партия игрока ${who.index}: подтверждена запись ${acked.mark}, в базе ${row?.mark ?? 'нет'}`);
    if (row?.mark > acked.sentMark) losses.push(`партия игрока ${who.index}: в базе запись ${row.mark}, а отправлено ${acked.sentMark}`);
  }
  const missing = async (what, table, type, ids) => {
    const { rows } = await pool.query(`SELECT id::text FROM ${table} WHERE id = ANY($1::${type}[])`, [ids]);
    if (new Set(rows.map((r) => r.id)).size !== new Set(ids).size) losses.push(`${what}: подтверждено ${ids.length}, в базе ${rows.length}`);
  };
  const flat = (read) => played.flatMap((p) => read(p.acked));
  await missing('общий чат', 'global_chat', 'int', flat((a) => a.chat.filter((m) => !m.guildId).map((m) => m.id)));
  await missing('чат гильдий', 'guild_chat', 'int', flat((a) => a.chat.filter((m) => m.guildId).map((m) => m.id)));
  await missing('ордера', 'market_orders', 'uuid', flat((a) => a.orders));
  await missing('взносы в сейф', 'market_vault_ops', 'uuid', flat((a) => a.vaultOps));

  const ids = played.map((p) => p.userId);
  const { rows: broken } = await pool.query(
    `SELECT v.player_id, v.resource FROM market_vault v
       JOIN (SELECT player_id, resource, SUM(delta) AS moved FROM market_vault_ledger WHERE player_id = ANY($1::int[]) GROUP BY 1, 2) l USING (player_id, resource)
      WHERE v.available + v.locked <> l.moved OR v.available < 0 OR v.locked < 0`, [ids]);
  if (broken.length > 0) losses.push(`сейф не сходится с журналом: ${broken.length} строк`);
  const { rows: [{ given }] } = await pool.query('SELECT COALESCE(SUM(contribution), 0)::float8 AS given FROM guild_members WHERE player_id = ANY($1::int[])', [ids]);
  const deposited = flat((a) => [a.deposits]).reduce((sum, n) => sum + n, 0);
  if (given < deposited) losses.push(`казна гильдий: подтверждено ${deposited} ₡, в базе ${given} ₡`);
  return losses;
}
