/**
 * ОПЕРАЦИЯ СЕЙФА БИРЖИ В ОДНОЙ ТРАНЗАКЦИИ С СЕЙВОМ (аудит 12.2026, пп. 25 и 35).
 *
 * ЧТО ЛОМАЛОСЬ. Ресурс списывался в игре, а сейф пополнялся отдельным запросом. Сейв не дошёл,
 * пополнение дошло — ресурс и на складе, и в сейфе; то же давала вторая вкладка со старым
 * состоянием. Вывод терялся наоборот: из сейфа списан, а сейв с начислением не записался. И заявка
 * на вывод не помнила слот: её забирала первая открывшаяся партия.
 *
 * КАК ТЕПЕРЬ. PUT /api/saves принимает сейв вместе с операцией. Клиент присылает партию КАК ОНА
 * ЕСТЬ, без списания, а перекладывает ресурс сервер — сам, в присланном сейве и в сейфе, одной
 * транзакцией с проверкой ревизии. Поэтому «списал ли клиент» — вопрос, которого больше нет, и
 * сумма «на складе + в сейфе» при операции не меняется никогда.
 *
 * vault_seq — номер последней операции слота. Вкладка называет номер, который учтён в её состоянии:
 * ревизии для этого мало, потому что «Играть здесь» честно берёт свежую ревизию, а состояние
 * остаётся старым — с ресурсом, который уже лежит в сейфе.
 */
import Decimal from 'break_eternity.js';
import {
  fromUnits, isUuid, isVaultResource, lockVaultRows, readPositiveAmount,
  vaultBalance, vaultCredit, vaultDebit, VAULT_CREDITS,
} from './market-vault.js';
import { Refusal } from './refusal.js';

/** claim — вывод, начатый старым клиентом: из сейфа он списан ещё тогда, осталось начислить. */
const KINDS = new Set(['deposit', 'withdraw', 'claim']);

/** Дольше ждать строку сейфа незачем: сейв держит блокировку слота, а клиент спросит об операции сам. */
const LOCK_TIMEOUT = '5s';

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Таблица операций — отдельная и маленькая: одна строка на действие игрока. Уникальность нельзя было
 * положить на market_vault_ledger: там полмиллиона строк, и построение индекса остановило бы торговлю.
 * slot_id и save_id — справка без внешних ключей: иначе удаление игры искало бы здесь строки перебором.
 */
export async function initVaultOpsTable(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS market_vault_ops (
      player_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id UUID NOT NULL,
      slot_id INTEGER NOT NULL,
      kind VARCHAR(10) NOT NULL,
      resource VARCHAR(50) NOT NULL,
      amount NUMERIC NOT NULL CHECK (amount > 0),
      save_id INTEGER NOT NULL,
      revision INTEGER NOT NULL,
      vault_seq INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (player_id, id)
    );
  `);
  await pool.query('CREATE INDEX IF NOT EXISTS idx_vault_ops_created ON market_vault_ops(created_at);');
}

/** Операция из тела запроса или null. Бросает Refusal, если она записана с ошибкой. */
export function readVaultOp(raw) {
  if (raw === undefined || raw === null) return null;
  if (!isUuid(raw.id) || !KINDS.has(raw.kind)) throw new Refusal(400, 'INVALID_VAULT_OP');
  if (!isVaultResource(raw.resource)) {
    throw new Refusal(400, 'INVALID_RESOURCE', { message: 'Неизвестный ресурс для сейфа биржи.' });
  }
  const amountU = readPositiveAmount(raw.amount);
  if (amountU === null) {
    throw new Refusal(400, 'INVALID_AMOUNT', { message: 'Некорректная сумма (до 6 знаков после запятой).' });
  }
  return { id: raw.id.toLowerCase(), kind: raw.kind, resource: raw.resource, amountU };
}

const unreadable = () =>
  new Refusal(400, 'VAULT_SAVE_UNREADABLE', { message: 'Этого ресурса нет в сохранении. Обновите страницу.' });

/** Число из сейва. Строки клиента — это Decimal.toString(); всё прочее там не запас. */
function stockOf(raw) {
  if (raw === undefined || raw === null) return new Decimal(0);
  if (typeof raw !== 'string' && typeof raw !== 'number') throw unreadable();
  const value = new Decimal(raw);
  if (value.isNan() || !value.isFinite()) throw unreadable();
  return value;
}

/**
 * Перекладывает ресурс В САМОМ СЕЙВЕ: взнос — со склада, вывод — на склад. Меняет переданный объект.
 *
 * Склад — grid.buffers.base: при загрузке resources[*].amount перезаписывается из него. Копию правим
 * тоже, чтобы сейв не противоречил сам себе.
 */
export function moveInSave(data, { kind, resource, amountU }) {
  const amount = new Decimal(fromUnits(amountU));
  const isCredits = resource === VAULT_CREDITS;
  const holder = isCredits ? data.currency : data.grid?.buffers?.base;
  const key = isCredits ? 'credits' : resource;
  const entry = isCredits ? null : data.resources?.[resource];
  if (!isPlainObject(holder) || (!isCredits && !isPlainObject(entry))) throw unreadable();

  const held = stockOf(holder[key]);
  if (kind === 'deposit' && held.lt(amount)) {
    throw new Refusal(400, 'NOT_ENOUGH_IN_SAVE', { message: 'В игре столько нет.', required: fromUnits(amountU) });
  }
  holder[key] = (kind === 'deposit' ? held.sub(amount) : held.add(amount)).toString();
  if (entry) entry.amount = holder[key];
}

const OP_COLUMNS = `id, slot_id, kind, resource, trim_scale(amount)::text AS amount, save_id, revision, vault_seq`;

const describeOp = (row) => ({
  id: row.id,
  slotId: row.slot_id,
  kind: row.kind,
  resource: row.resource,
  amount: row.amount,
  saveId: row.save_id,
  revision: row.revision,
  vaultSeq: row.vault_seq,
});

/** Проведённая операция или null. По ней клиент узнаёт исход, если ответ потерялся. */
export async function findVaultOp(db, playerId, id) {
  const { rows } = await db.query(`SELECT ${OP_COLUMNS} FROM market_vault_ops WHERE player_id = $1 AND id = $2`, [
    playerId,
    id,
  ]);
  return rows[0] ? describeOp(rows[0]) : null;
}

/** Повтор с тем же id — это та же операция. Другое содержимое под старым id проводить нельзя. */
export function assertSameOp(done, op, slotId) {
  const same =
    done.slotId === slotId && done.kind === op.kind && done.resource === op.resource && done.amount === fromUnits(op.amountU);
  if (!same) throw new Refusal(409, 'VAULT_OP_ID_REUSED', { message: 'Операция с таким номером уже была другой.' });
}

/**
 * Провести операцию по сейфу. Вызывается ПОСЛЕ записи сейва внутри той же транзакции: сейф
 * блокируется последним и на самое короткое время, а отказ откатывает и сейв.
 */
export async function conductVaultOp(client, { playerId, slotId, save, vaultSeq, op }) {
  await client.query(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`);
  const { id, kind, resource, amountU } = op;
  const amount = fromUnits(amountU);

  if (kind === 'claim') {
    const claimed = await client.query(
      `UPDATE market_withdrawals SET status = 'applied', applied_at = NOW()
        WHERE id = $1 AND player_id = $2 AND status = 'pending' AND resource = $3 AND amount = $4::numeric`,
      [id, playerId, resource, amount]
    );
    if (claimed.rowCount === 0) throw new Refusal(409, 'WITHDRAWAL_NOT_PENDING', { message: 'Этот вывод уже получен.' });
  } else {
    const locked = await lockVaultRows(client, [{ playerId, resource }]);
    if (kind === 'deposit') {
      await vaultCredit(client, playerId, resource, amountU, 'deposit', id);
    } else {
      const { availableU } = vaultBalance(locked, playerId, resource);
      if (availableU < amountU) {
        throw new Refusal(400, 'INSUFFICIENT_VAULT_BALANCE', {
          message: 'В сейфе биржи недостаточно средств для вывода.',
          required: amount,
          available: fromUnits(availableU),
        });
      }
      await vaultDebit(client, playerId, resource, amountU, 'withdraw', id);
    }
  }

  const { rows } = await client.query(
    `INSERT INTO market_vault_ops (player_id, id, slot_id, kind, resource, amount, save_id, revision, vault_seq)
     VALUES ($1, $2, $3, $4, $5, $6::numeric, $7, $8, $9)
     RETURNING ${OP_COLUMNS}`,
    [playerId, id, slotId, kind, resource, amount, save.id, save.revision, vaultSeq]
  );
  return describeOp(rows[0]);
}
