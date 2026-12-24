/** Старт биржи, займов, гильдии и офлайн-трейдера на готовой и на старой базе (аудит 12.2026, п. 178). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { initMarketTables } from './market.js';
import { initP2PLendingTables } from './p2p-lending.js';
import { initOfflineTradingTables } from './offline-trading.js';
import { initTradingGuild } from './trading-guild/index.js';

const url = process.env.TEST_GUILD_DATABASE_URL;
describe.skipIf(!url)('Старт биржевых модулей — PostgreSQL', () => {
  let admin;
  const schema = `startup_test_${process.pid}_${Date.now()}`;
  const pools = [];

  const connect = (name, options = '') => {
    const pool = new pg.Pool({ connectionString: url, options: `-c search_path=${name} ${options}`, max: 4 });
    pools.push(pool);
    return pool;
  };
  async function emptyBase(name) {
    await admin.query(`CREATE SCHEMA ${name}`);
    const pool = connect(name);
    await pool.query("CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'player')");
    await pool.query('CREATE TABLE game_slots (id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE)');
    return pool;
  }
  /** Тот же порядок, что в server/index.js. */
  async function start(pool) {
    await initMarketTables(pool);
    await initP2PLendingTables(pool);
    await initTradingGuild(pool);
    await initOfflineTradingTables(pool);
  }
  /** Колонки, ограничения и индексы схемы одним списком. */
  async function shape(name) {
    const strip = (rows) => rows.map((r) => r.line.replaceAll(`${name}.`, '')).sort();
    const columns = await admin.query(`SELECT concat_ws(' ', table_name, column_name, data_type, is_nullable, column_default) AS line
      FROM information_schema.columns WHERE table_schema = $1`, [name]);
    const constraints = await admin.query(`SELECT concat_ws(' ', r.relname, c.conname, pg_get_constraintdef(c.oid)) AS line
      FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid WHERE c.connamespace = $1::regnamespace`, [name]);
    const indexes = await admin.query('SELECT indexdef AS line FROM pg_indexes WHERE schemaname = $1', [name]);
    return { columns: strip(columns.rows), constraints: strip(constraints.rows), indexes: strip(indexes.rows) };
  }

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await start(await emptyBase(schema));
  }, 30000);

  afterAll(async () => {
    await Promise.all(pools.map((pool) => pool.end()));
    if (admin) {
      await admin.query(`DROP SCHEMA IF EXISTS ${schema}, ${schema}_old CASCADE`);
      await admin.end();
    }
  });

  it('повторный старт не ждёт чужого чтения всех таблиц и не меняет схему', async () => {
    const before = await shape(schema);
    // Ровно то, что держит ночной pg_dump: ACCESS SHARE до конца своей транзакции.
    const dump = new pg.Client({ connectionString: url });
    await dump.connect();
    try {
      const tables = (await dump.query('SELECT format(\'%I.%I\', schemaname, tablename) AS t FROM pg_tables WHERE schemaname = $1', [schema])).rows.map((r) => r.t);
      expect(tables.length).toBeGreaterThan(20);
      await dump.query('BEGIN');
      await dump.query(`LOCK TABLE ${tables.join(', ')} IN ACCESS SHARE MODE`);
      await expect(start(connect(schema, '-c lock_timeout=1000'))).resolves.toBeUndefined();
    } finally { await dump.end(); }
    expect(await shape(schema)).toEqual(before);
  }, 20000);

  it('старая база получает все недостающие колонки и ограничения', async () => {
    const old = `${schema}_old`;
    const pool = await emptyBase(old);
    await start(pool);
    await pool.query(`INSERT INTO users (email) VALUES ('vip@test.invalid'), ('new@test.invalid')`);
    await pool.query(`INSERT INTO traders (player_id, player_name, total_volume) SELECT id, email, CASE WHEN email LIKE 'vip%' THEN 1500000.5 ELSE 0 END FROM users WHERE email LIKE '%@test.invalid'`);
    // Возвращаем схему к виду до сейфа. Колонки займов снимаются вместе со своими ограничениями.
    await pool.query(`
      ALTER TABLE traders DROP COLUMN vip_volume;
      DROP TABLE market_vip_pairs;
      ALTER TABLE users DROP COLUMN service_account;
      ALTER TABLE guilds DROP COLUMN organization_key;
      ALTER TABLE market_price_history DROP COLUMN synthetic;
      ALTER TABLE market_orders DROP COLUMN fee_percent, DROP COLUMN escrow_resource, DROP COLUMN escrow_credits,
        DROP COLUMN escrow_backed, DROP COLUMN priority_rank;
      ALTER TABLE market_trades DROP COLUMN buyer_fee, DROP COLUMN seller_fee,
        DROP CONSTRAINT market_trades_buy_order_id_fkey,
        ADD CONSTRAINT market_trades_buy_order_id_fkey FOREIGN KEY (buy_order_id) REFERENCES market_orders(id) ON DELETE SET NULL;
      ALTER TABLE market_pending_transactions DROP COLUMN settlement;
      ALTER TABLE p2p_loan_offers DROP COLUMN settlement_version, DROP COLUMN escrow_credits;
      ALTER TABLE p2p_loans DROP COLUMN settlement_version, DROP COLUMN fee_mode;
      ALTER TABLE p2p_loan_payments DROP COLUMN settlement_version`);
    await start(pool);

    const [fresh, upgraded] = [await shape(schema), await shape(old)];
    expect(upgraded.columns).toEqual(fresh.columns);
    expect(upgraded.indexes).toEqual(fresh.indexes);
    expect(upgraded.constraints).toEqual(fresh.constraints);

    /*
     * Набранный оборот засчитан для VIP целиком и один раз: перенос при каждом старте возвращал бы
     * сделки, которые новые правила отклонили (п. 136).
     */
    const volumes = async () => (await pool.query("SELECT total_volume::float AS total, vip_volume::float AS vip FROM traders WHERE player_name LIKE '%@test.invalid' ORDER BY total DESC")).rows;
    expect(await volumes()).toEqual([{ total: 1500000.5, vip: 1500000.5 }, { total: 0, vip: 0 }]);
    await pool.query("UPDATE traders SET total_volume = total_volume + 7 WHERE player_name LIKE '%@test.invalid'");
    await start(pool);
    expect(await volumes()).toEqual([{ total: 1500007.5, vip: 1500000.5 }, { total: 7, vip: 0 }]);
  }, 20000);
});
