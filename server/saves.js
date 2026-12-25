/**
 * Игровые слоты (/api/slots) и сохранения (/api/saves).
 *
 * РАБОЧИЙ СЕЙВ СЛОТА — строка game_save с save_type='auto', в неё пишет автосохранение. Ручные
 * сохранения — отдельные копии, и автосейв их не трогает: раньше после «Сохранить как…» он
 * продолжал писать в ту же строку, и контрольная точка уезжала вместе с игрой (аудит 12.2026, п. 21).
 *
 * ГЛАВНОЕ ПРАВИЛО PUT /api/saves: перезаписать строку может только тот, кто назвал её текущую
 * ревизию. Нет ревизии — отказ: запись «вслепую» почти всегда означала вкладку, которая сейв
 * не загрузила и пишет пустую базу поверх настоящей (пп. 10, 116, 117).
 *
 * Вместе с сейвом PUT принимает операцию сейфа биржи (vaultOp) и проводит обе записи одной
 * транзакцией — правила и причины в vault-ops.js (пп. 25, 35).
 *
 * СТАРУЮ КОПИЮ ОТКРЫВАЕТ СЕРВЕР (POST /api/saves/:id/open, п. 205): копия становится рабочим сейвом, а
 * сейф биржи возвращается к её моменту — одной транзакцией. Раньше копию открывала вкладка и просто
 * записывала поверх рабочей строки, и внесённое в сейф после копии удваивалось.
 *
 * ПАРТИЯ ИЗ ФАЙЛА ДРУГОЙ ИГРЫ (bigplan 77) играется, но в сейф не вносит до первого престижа — file-run.js. Какая партия
 * записывается, решает дорога записи: обычный автосейв продолжает рабочую строку, а копию и «Играть здесь» пишет вкладка, у
 * которой партия может быть другой, — она называет свою отметку сама.
 */

import { sendServerError } from './http-middleware.js';
import { isUuid } from './market-vault.js';
import { Refusal } from './refusal.js';
import { listSaveHistory, restartReason, restoreFromHistory, runKeyOf, snapshotSave } from './save-history.js';
import { continueFileRun, fileRunOfImport, readFileRun, refuseFileRunDeposit } from './file-run.js';
import {
  assertSameOp, conductRollback, conductVaultOp, findVaultOp, moveInSave, planRollback, readVaultOp,
  refuseBorrowedDeposit, refuseSandboxDeposit, takeFromCopy,
} from './vault-ops.js';

const INT4_MAX = 2_147_483_647;
const WRITER_ID_MAX = 100;

const SLOT_COLUMNS = 'id, name, description, created_at, updated_at, last_played_at, play_time_seconds';
const SAVE_RESULT_COLUMNS =
  'id, name, save_type, slot_id, revision, writer_id, created_at, updated_at, file_run AS "fileRun"';

/** Положительное целое, помещающееся в INTEGER, иначе null. Принимает число и строку из адреса. */
export function parseId(value) {
  if (typeof value === 'string' && !/^\d{1,10}$/.test(value)) return null;
  const n = typeof value === 'string' ? Number(value) : value;
  return Number.isInteger(n) && n > 0 && n <= INT4_MAX ? n : null;
}

/** Проверяет числовой параметр пути: `/api/slots/abc` раньше отвечал 500 с текстом Postgres. */
function idParam(name) {
  return (req, res, next) => {
    const id = parseId(req.params[name]);
    if (id === null) {
      res.status(400).json({ ok: false, error: 'INVALID_ID', message: 'Неверный номер в адресе запроса.' });
      return;
    }
    req.ids = { ...req.ids, [name]: id };
    next();
  };
}

async function inTransaction(pool, work) {
  const client = await pool.connect();
  let broken;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    // Откат не прошёл — соединение мёртвое, в пул его возвращать нельзя.
    await client.query('ROLLBACK').catch((rollbackError) => {
      broken = rollbackError;
    });
    throw e;
  } finally {
    client.release(broken);
  }
}

// ============================================================================
// Текущий слот
// ============================================================================

/**
 * Партия без слота: до п. 119 удаление текущего слота обнуляло current_slot_id, а игра шла
 * дальше и сохранялась со slot_id = NULL. После перезагрузки такой прогресс был не виден.
 * Если у игрока нет текущего слота и такие сейвы есть — заводим под них слот.
 *
 * @returns {Promise<number|null>} новый слот или null, если спасать нечего
 */
async function rescueSlotlessSaves(client, userId) {
  const orphans = await client.query(
    'SELECT 1 FROM game_save WHERE user_id = $1 AND slot_id IS NULL LIMIT 1',
    [userId]
  );
  if (orphans.rowCount === 0) return null;
  const slotId = await createSlotWithFreeName(client, userId, ['Моя игра', 'Восстановленная игра']);
  // Имена ручных копий уникальны в слоте, а без слота могли повторяться.
  await client.query(
    `UPDATE game_save g
        SET slot_id = $1,
            name = CASE WHEN g.save_type = 'manual' AND EXISTS (
                     SELECT 1 FROM game_save d
                      WHERE d.user_id = g.user_id AND d.slot_id IS NULL
                        AND d.save_type = 'manual' AND d.name = g.name AND d.id < g.id
                   ) THEN g.name || ' #' || g.id ELSE g.name END
      WHERE g.user_id = $2 AND g.slot_id IS NULL`,
    [slotId, userId]
  );
  await pointToSlot(client, userId, slotId);
  return slotId;
}

async function createSlotWithFreeName(client, userId, names) {
  for (let i = 0; ; i++) {
    const name = names[i] ?? `${names.at(-1)} ${i - names.length + 2}`;
    const { rows } = await client.query(
      `INSERT INTO game_slots (user_id, name, description, last_played_at)
       VALUES ($1, $2, 'Первая игра', NOW())
       ON CONFLICT (user_id, name) DO NOTHING
       RETURNING id`,
      [userId, name]
    );
    if (rows.length > 0) return rows[0].id;
  }
}

/** Делает слот текущим вместе с указателем на его последний сейв (null — в слоте пусто). */
async function pointToSlot(client, userId, slotId) {
  await client.query(
    `UPDATE users
        SET current_slot_id = $1::int,
            current_save_id = (SELECT id FROM game_save WHERE slot_id = $1::int ORDER BY updated_at DESC, id DESC LIMIT 1)
      WHERE id = $2`,
    [slotId, userId]
  );
}

const LAST_PLAYED_SLOT = `SELECT id FROM game_slots WHERE user_id = $1
  ORDER BY last_played_at DESC NULLS LAST, updated_at DESC, id DESC LIMIT 1`;

/**
 * Текущий слот игрока; если он не выбран — выбирает: партия без слота, затем слот, в котором
 * играли последним. `create` — завести слот, когда нет ни одного (вход в игру).
 */
export async function ensureCurrentSlot(pool, userId, { create = false } = {}) {
  const current = await pool.query(
    `SELECT s.id FROM users u JOIN game_slots s ON s.id = u.current_slot_id AND s.user_id = u.id WHERE u.id = $1`,
    [userId]
  );
  if (current.rowCount > 0) return current.rows[0].id;

  return inTransaction(pool, async (client) => {
    // Две вкладки открылись разом: слот заводит первая, вторая дождётся и увидит готовый.
    const user = await client.query('SELECT current_slot_id FROM users WHERE id = $1 FOR NO KEY UPDATE', [userId]);
    const chosen = user.rows[0]?.current_slot_id ?? null;
    if (chosen !== null && (await ownsSlot(client, userId, chosen))) return chosen;

    const rescued = await rescueSlotlessSaves(client, userId);
    if (rescued !== null) return rescued;

    const last = await client.query(LAST_PLAYED_SLOT, [userId]);
    const slotId = last.rows[0]?.id ?? (create ? await createSlotWithFreeName(client, userId, ['Моя игра']) : null);
    if (slotId !== null) await pointToSlot(client, userId, slotId);
    return slotId;
  });
}

async function ownsSlot(db, userId, slotId) {
  const { rowCount } = await db.query('SELECT 1 FROM game_slots WHERE id = $1 AND user_id = $2', [slotId, userId]);
  return rowCount > 0;
}

/** Слот из ?slotId= (вкладка помнит свой) или текущий слот аккаунта. Бросает Refusal. */
async function slotFromQuery(pool, req) {
  if (req.query.slotId === undefined) {
    const slotId = await ensureCurrentSlot(pool, req.userId);
    if (slotId === null) throw new Refusal(404, 'NO_CURRENT_SLOT');
    return slotId;
  }
  const slotId = parseId(req.query.slotId);
  if (slotId === null) throw new Refusal(400, 'INVALID_ID');
  if (!(await ownsSlot(pool, req.userId, slotId))) throw new Refusal(404, 'SLOT_NOT_FOUND');
  return slotId;
}

// ============================================================================
// Запись сейва
// ============================================================================

/** Строка сейва без данных; версия формата — из самих данных, отдельной колонки для неё нет. */
const ROW_FOR_WRITE = `id, save_type, revision, writer_id, updated_at, file_run, run_key, (data->>'saveVersion') AS save_version`;

const versionOf = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const describeRow = (row) => ({
  saveId: row.id,
  revision: row.revision,
  writerId: row.writer_id,
  updatedAt: row.updated_at,
});

/** Последняя auto-строка слота — рабочий сейв. */
async function findWorkingSave(db, slotId, { lock = false, columns = ROW_FOR_WRITE } = {}) {
  const { rows } = await db.query(
    `SELECT ${columns} FROM game_save WHERE slot_id = $1 AND save_type = 'auto'
      ORDER BY updated_at DESC, id DESC LIMIT 1 ${lock ? 'FOR UPDATE' : ''}`,
    [slotId]
  );
  return rows[0] ?? null;
}

function outdated(row, input) {
  const message = 'Сохранение изменено из другой вкладки или администратором.';
  /*
   * СТАРОМУ КЛИЕНТУ НОМЕР РЕВИЗИИ НЕ НАЗЫВАЕМ. Вкладка, открытая до выкатки, на 409 с номером
   * сразу пишет своё поверх — так телефон и терял прогресс (п. 11). Без номера её повтор снова
   * получает 409, и она перезагружает состояние с сервера: это её же прежняя безопасная ветка.
   */
  if (!input.writerId) return new Refusal(409, 'SAVE_OUTDATED', { message });
  return new Refusal(409, 'SAVE_OUTDATED', { message, ...describeRow(row), vaultSeq: input.slotVaultSeq });
}

/**
 * Состояние вкладки не знает о последней операции сейфа. Ревизию она при этом могла назвать верную:
 * «Играть здесь» берёт её с сервера. Записать такое нельзя и по просьбе игрока — внесённый в сейф
 * ресурс вернулся бы на склад, а выведенный пропал (аудит 12.2026, п. 25).
 */
function refuseMissedVaultOp(row, input) {
  if (input.vaultSeq === input.slotVaultSeq) return;
  if (input.vaultSeq !== null) throw outdated(row ?? {}, input);
  // Вкладка прежней сборки номера не шлёт. Пока она пишет по порядку, её состояние — продолжение
  // серверного; а «Играть здесь» поверх операции ей разрешать нельзя, и выход у неё один — обновиться.
  if (input.takeover && input.slotVaultSeq > 0) {
    throw new Refusal(409, 'SAVE_VERSION_OLDER', { message: 'Игра обновилась. Обновите страницу, чтобы продолжить.' });
  }
}

function refuseOlderVersion(row, input) {
  // Вкладка со старой сборкой не знает новых полей и записала бы сейв без них (п. 120).
  if (versionOf(input.data.saveVersion) >= versionOf(row.save_version)) return;
  throw new Refusal(409, 'SAVE_VERSION_OLDER', {
    message: 'Игра обновилась. Обновите страницу, чтобы продолжить.',
    saveVersion: versionOf(row.save_version),
  });
}

const revisionRequired = () =>
  new Refusal(409, 'REVISION_REQUIRED', {
    message: 'В слоте уже есть сохранение, а вкладка его не загрузила. Обновите страницу.',
  });

/** `fileRun` — отметка записываемой партии: у вставки и перезаписи она приходит с партией, а не со строкой. */
async function insertSave(client, input, fileRun = input.fileRun ?? null) {
  const { rows } = await client.query(
    `INSERT INTO game_save (user_id, slot_id, name, save_type, data, writer_id, vault_seq, file_run, run_key)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8::jsonb, $9)
     RETURNING ${SAVE_RESULT_COLUMNS}`,
    [
      input.userId, input.slotId, input.name, input.type, input.json, input.writerId, input.dataVaultSeq,
      fileRunColumn(fileRun, input), input.runKey,
    ]
  );
  return rows[0];
}

async function overwriteSave(client, row, input, snapshot, fileRun = input.fileRun ?? null) {
  await snapshotSave(client, row.id, snapshot);
  const { rows } = await client.query(
    `UPDATE game_save
        SET data = $1::jsonb, writer_id = $2, updated_at = NOW(), revision = revision + 1, vault_seq = $4,
            file_run = $5::jsonb, run_key = $6
      WHERE id = $3
      RETURNING ${SAVE_RESULT_COLUMNS}`,
    [input.json, input.writerId, row.id, input.dataVaultSeq, fileRunColumn(fileRun, input), input.runKey]
  );
  return rows[0];
}

/** Престиж в записываемой партии отметку снимает — здесь, чтобы ни одна дорога записи мимо этого не прошла. */
function fileRunColumn(fileRun, input) {
  const left = continueFileRun(fileRun, input.data);
  return left && JSON.stringify(left);
}

/** Отметка партии, которую кладут копией: у файла — по нему самому, у вкладки — та, что она назвала. */
async function fileRunOfCopy(client, input) {
  if (input.fileMark !== undefined) return fileRunOfImport(input.data, input.fileMark, input.slotId);
  if (input.fileRun !== undefined) return input.fileRun;
  // Вкладка прежней сборки отметок не знает: её партия — рабочая партия игры.
  return (await findWorkingSave(client, input.slotId))?.file_run ?? null;
}

/** Ручное сохранение: новая копия или явная перезапись выбранной. */
async function writeManualSave(client, input, named) {
  const fileRun = await fileRunOfCopy(client, input);
  if (!named) {
    if (!input.name) throw new Refusal(400, 'NAME_REQUIRED_FOR_MANUAL_SAVE');
    return insertSave(client, input, fileRun);
  }
  refuseOlderVersion(named, input);
  if (input.baseRevision !== null && input.baseRevision !== named.revision) throw outdated(named, input);
  // Перезапись выбрал сам игрок, ошибиться строкой легко — прежняя версия всегда в истории.
  return overwriteSave(client, named, input, { reason: 'overwrite', force: true }, fileRun);
}

/**
 * Автосохранение в рабочий сейв слота.
 * @param named строка из saveId, если она в этом слоте
 */
async function writeAutoSave(client, input, named) {
  const working = named?.save_type === 'auto' ? named : await findWorkingSave(client, input.slotId, { lock: true });
  if (named) refuseOlderVersion(named, input);
  if (working && working !== named) refuseOlderVersion(working, input);

  // Ревизия относится к строке, которую назвал клиент: у разных строк номера случайно совпадают.
  const ownRow = input.saveId === null || working === named;
  if (working && ownRow) {
    if (input.baseRevision === null) throw revisionRequired();
    if (input.baseRevision !== working.revision) throw outdated(working, input);
    refuseMissedVaultOp(working, input);
    if (input.takeover) {
      // «Играть здесь»: партия вкладки, а не продолжение строки. Чья отметка у партии, знает только она.
      const fileRun = input.fileRun !== undefined ? input.fileRun : working.file_run;
      return overwriteSave(client, working, input, { reason: 'other_tab', force: true }, fileRun);
    }
    // Новый забег: прежняя станция стёрта, и версия «до престижа» нужна сейчас, а не раз в час (bigplan 77).
    const restart = restartReason(working.run_key, input.runKey);
    const snapshot = { reason: restart ?? 'autosave', force: restart !== null };
    return overwriteSave(client, working, input, snapshot, working.file_run ?? input.fileRun);
  }

  if (input.writerId) {
    if (working) throw input.baseRevision === null ? revisionRequired() : outdated(working, input);
    refuseMissedVaultOp(null, input);
    return insertSave(client, input);
  }
  return writeAutoSaveOfOldClient(client, input, named, working);
}

/**
 * ВКЛАДКА, ОТКРЫТАЯ ДО ВЫКАТКИ: шлёт saveId строки, с которой играет, — часто это РУЧНОЕ
 * сохранение, раньше автосейв писал прямо в него. Отказать такой вкладке — потерять обычные
 * автосейвы, пустить вслепую — затереть чужое. Поэтому проверяем её ревизию по названной строке.
 */
async function writeAutoSaveOfOldClient(client, input, named, working) {
  if (named) {
    if (input.baseRevision === null) throw revisionRequired();
    if (input.baseRevision !== named.revision) throw outdated(named, input);
    // …но не поверх операции сейфа, которой в этой копии нет: пусть перечитает партию (п. 25).
    if (working && input.slotVaultSeq > 0) throw outdated(working, input);
    // Игра честно продолжает ручную копию: копия остаётся точкой, пишем в рабочий сейв.
    if (working) return overwriteSave(client, working, input, { reason: 'open', force: true }, named.file_run);
    return insertSave(client, input, named.file_run);
  }

  const elsewhere =
    input.saveId !== null &&
    (await client.query('SELECT 1 FROM game_save WHERE id = $1 AND user_id = $2', [input.saveId, input.userId]))
      .rowCount > 0;
  const occupied =
    working !== null ||
    (await client.query('SELECT 1 FROM game_save WHERE slot_id = $1 LIMIT 1', [input.slotId])).rowCount > 0;
  if (!occupied) return insertSave(client, input);
  // Партия другого слота (его переключили в соседней вкладке) или вкладка без загруженного сейва.
  if (elsewhere || input.baseRevision === null) throw revisionRequired();
  // Строку, с которой играли, удалили: прежнее поведение — новая строка, остальные не трогаем.
  return insertSave(client, input);
}

/**
 * Слот записи под блокировкой: две первые записи пустого слота встают в очередь, а не создают две
 * строки. Вместе с ним — номер последней операции сейфа: пока слот заблокирован, он не изменится.
 */
async function lockSlot(client, userId, requestedSlotId) {
  let slotId = requestedSlotId;
  if (slotId === null) {
    const user = await client.query('SELECT current_slot_id FROM users WHERE id = $1', [userId]);
    slotId = user.rows[0]?.current_slot_id ?? null;
    if (slotId === null) {
      // Перечитываем под блокировкой: соседняя запись могла только что завести слот.
      const locked = await client.query('SELECT current_slot_id FROM users WHERE id = $1 FOR NO KEY UPDATE', [userId]);
      slotId = locked.rows[0]?.current_slot_id ?? (await rescueSlotlessSaves(client, userId));
    }
  }
  const locked =
    slotId === null
      ? null
      : await client.query('SELECT id, vault_seq FROM game_slots WHERE id = $1 AND user_id = $2 FOR UPDATE', [
          slotId,
          userId,
        ]);
  if (locked?.rowCount > 0) return { slotId, slotVaultSeq: locked.rows[0].vault_seq };
  if (requestedSlotId !== null) throw new Refusal(404, 'SLOT_NOT_FOUND', { message: 'Игра удалена.' });
  // Раньше сейв без слота молча писался «в никуда» и терялся после перезагрузки (п. 119).
  throw new Refusal(409, 'NO_CURRENT_SLOT', { message: 'Игра не выбрана — прогресс сохранять некуда.' });
}

function parseSaveRequest(req) {
  const { name, saveType, data, saveId, baseRevision, slotId, writerId, takeover } = req.body;
  const vaultSeq = Number.isInteger(req.body.vaultSeq) && req.body.vaultSeq >= 0 ? req.body.vaultSeq : null;
  const type = saveType || 'manual';
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Refusal(400, 'INVALID_SAVE_DATA');
  if (!['manual', 'auto'].includes(type)) throw new Refusal(400, 'INVALID_SAVE_TYPE');
  const optionalId = (value, error) => {
    if (value === undefined || value === null) return null;
    const id = parseId(value);
    if (id === null) throw new Refusal(400, error);
    return id;
  };
  const { fileRun, fileMark } = req.body;
  /*
   * Вкладка прежней сборки кладёт партию из файла обычной копией, и чужой файл от своей партии не отличить. Причину она
   * покажет игроку сама: «обновите страницу» (bigplan 77).
   */
  if (type === 'manual' && fileRun === undefined && fileMark === undefined && /^Импорт \d/.test(name ?? '')) {
    throw new Refusal(400, 'CLIENT_OUTDATED', { message: 'Игра обновилась. Обновите страницу и откройте файл ещё раз.' });
  }
  const vaultOp = readVaultOp(req.body.vaultOp);
  if (vaultOp) {
    // Операция меняет партию, а не её копию, и без номера прошлой операции её состоянию верить нельзя.
    if (type !== 'auto' || !writerId || vaultSeq === null) throw new Refusal(400, 'INVALID_VAULT_OP');
    refuseSandboxDeposit(data, vaultOp);
    refuseBorrowedDeposit(data, vaultOp);
    moveInSave(data, vaultOp);
  }
  return {
    vaultOp,
    vaultSeq,
    userId: req.userId,
    type,
    data,
    // До транзакции: сериализация мегабайтного сейва не должна держать строку под блокировкой.
    json: JSON.stringify(data),
    name: type === 'auto' ? autoSaveName() : typeof name === 'string' ? name.trim() : '',
    saveId: optionalId(saveId, 'INVALID_SAVE_ID'),
    slotId: optionalId(slotId, 'INVALID_SLOT_ID'),
    baseRevision: Number.isInteger(baseRevision) && baseRevision > 0 ? baseRevision : null,
    writerId: readWriterId(writerId),
    takeover: takeover === true,
    runKey: runKeyOf(data),
    // undefined — вкладка прежней сборки: отметку берём со строки, которую она продолжает.
    fileRun: fileRun === undefined ? undefined : readFileRun(fileRun),
    fileMark: type === 'manual' ? fileMark : undefined,
  };
}

const autoSaveName = () => `Автосохранение ${new Date().toLocaleString('ru-RU')}`;
const readWriterId = (value) => (typeof value === 'string' && value !== '' ? value.slice(0, WRITER_ID_MAX) : null);

/**
 * Какие операции сейфа учтены в записываемом сейве. Рабочий сейв всегда идёт вслед за последней: отставший
 * до записи не доходит (refuseMissedVaultOp). Копию может сделать и отставшая вкладка, и импорт старого
 * файла — верим названному номеру, а не названному ищем пару по времени записи (NULL).
 */
function vaultSeqOfData(input, vaultSeq) {
  if (input.type === 'auto') return vaultSeq;
  return input.vaultSeq === null ? null : Math.min(input.vaultSeq, vaultSeq);
}

async function writeSave(client, request) {
  const { slotId, slotVaultSeq } = await lockSlot(client, request.userId, request.slotId);
  const input = { ...request, slotId, slotVaultSeq };
  const op = input.vaultOp;

  if (op) {
    // Тот же id второй раз (повтор прокси, двойная отправка): отвечаем итогом первого, ничего не меняя.
    const done = await findVaultOp(client, input.userId, op.id);
    if (done) {
      assertSameOp(done, op, slotId);
      return { ok: true, save: { id: done.saveId, revision: done.revision }, slotId, vaultSeq: done.vaultSeq, vaultOp: done };
    }
  }

  let named = null;
  if (input.saveId !== null) {
    const found = await client.query(
      `SELECT ${ROW_FOR_WRITE} FROM game_save WHERE id = $1 AND user_id = $2 AND slot_id = $3 FOR UPDATE`,
      [input.saveId, input.userId, slotId]
    );
    named = found.rows[0] ?? null;
  }
  // Названная партия не из этой игры или удалена. Обычный сейв тогда начинает строку заново, а
  // операцию проводить не над чем: она пришла бы в другую игру (п. 35).
  if (op && input.saveId !== null && !named) throw outdated({}, input);

  const vaultSeq = op ? slotVaultSeq + 1 : slotVaultSeq;
  input.dataVaultSeq = vaultSeqOfData(input, vaultSeq);
  const save =
    input.type === 'manual' ? await writeManualSave(client, input, named) : await writeAutoSave(client, input, named);

  if (op) refuseFileRunDeposit(save.fileRun, op);
  const vaultOp = op && (await conductVaultOp(client, { playerId: input.userId, slotId, save, vaultSeq, op }));

  await touchSlot(client, slotId, vaultSeq);
  if (input.type === 'auto') await pointToWorkingSave(client, input.userId, slotId, save.id);
  return { ok: true, save, slotId, vaultSeq, ...(vaultOp ? { vaultOp } : {}) };
}

const touchSlot = (client, slotId, vaultSeq) =>
  client.query('UPDATE game_slots SET last_played_at = NOW(), updated_at = NOW(), vault_seq = $2 WHERE id = $1', [
    slotId,
    vaultSeq,
  ]);

/** Указатель аккаунта — справка для админки и старых вкладок; вкладке чужого слота он не её. */
const pointToWorkingSave = (client, userId, slotId, saveId) =>
  client.query(
    `UPDATE users SET current_save_id = $1
      WHERE id = $2 AND current_slot_id = $3 AND current_save_id IS DISTINCT FROM $1`,
    [saveId, userId, slotId]
  );

// ============================================================================
// Открытие копии
// ============================================================================

/**
 * Копия и номер последней операции, которую она знает. У сейвов, записанных до колонки vault_seq,
 * номер — последняя операция к моменту записи. Время сравнивает сама база: в Date нет микросекунд, а
 * операция и её сейв записаны одной транзакцией, то есть в одно и то же время.
 */
const FIND_COPY = `
  SELECT id, data, name, save_type, file_run, COALESCE(vault_seq, (
           SELECT COALESCE(MAX(o.vault_seq), 0) FROM market_vault_ops o
            WHERE o.slot_id = g.slot_id AND o.created_at <= g.updated_at
         )) AS vault_seq
    FROM game_save g WHERE id = $1 AND user_id = $2 AND slot_id = $3`;

/** Отметка времени из браузера: по ней вкладка сравнивает свои снимки, а её часы могут врать. */
const CLOCK_SKEW_MAX_MS = 24 * 3600_000;
const readClock = (value) =>
  Number.isFinite(value) && Math.abs(value - Date.now()) < CLOCK_SKEW_MAX_MS ? Math.floor(value) : Date.now();

/**
 * Сделать копию рабочим сейвом игры, а сейф биржи вернуть к её моменту (п. 205; правила — planRollback).
 *
 * Если сейф при этом меняется, первый запрос получает 409 со списком изменений, и только повтор с тем же
 * списком (`accepted`) проводит их: игрок должен видеть, что уйдёт из сейфа. Прежняя партия — в истории.
 */
async function openCopy(client, { userId, copyId, slotId: requestedSlotId, writerId, now, accepted, detail }) {
  const { slotId, slotVaultSeq } = await lockSlot(client, userId, requestedSlotId);
  const working = await findWorkingSave(client, slotId, { lock: true });
  const copy = (await client.query(FIND_COPY, [copyId, userId, slotId])).rows[0];
  if (!copy) throw new Refusal(404, 'SAVE_NOT_FOUND');

  const { data } = copy;
  // Открывают сам рабочий сейв — он операции знает все.
  const copySeq = copy.id === working?.id ? slotVaultSeq : copy.vault_seq;
  const changes = await planRollback(client, { playerId: userId, slotId, copySeq, data });
  if (changes.some((c) => c.short)) {
    throw new Refusal(409, 'VAULT_ROLLBACK_SHORT', {
      message: 'После этой копии в сейф внесено то, чего там уже нет.',
      changes,
    });
  }
  if (changes.length > 0 && JSON.stringify(accepted) !== JSON.stringify(changes)) {
    throw new Refusal(409, 'VAULT_ROLLBACK_CONFIRM', {
      message: 'Сейф биржи вернётся к моменту этой копии.',
      changes,
    });
  }

  takeFromCopy(data, changes);
  // Партия продолжается с этой минуты: со старым временем вход начислил бы доход за всё, что прошло с копии.
  data.savedAt = now;
  data.writtenAt = now;

  const vaultSeq = changes.some((c) => c.toVault || c.fromVault) ? slotVaultSeq + 1 : slotVaultSeq;
  const input = {
    userId, slotId, writerId, type: 'auto', name: autoSaveName(), data, json: JSON.stringify(data), dataVaultSeq: vaultSeq,
    fileRun: copy.file_run, runKey: runKeyOf(data),
  };
  const opening = { reason: 'open', force: true, detail: detail ?? (copy.save_type === 'manual' ? `копии «${copy.name}»` : null) };
  const save = working ? await overwriteSave(client, working, input, opening) : await insertSave(client, input);
  await conductRollback(client, { playerId: userId, slotId, save, vaultSeq, changes });
  await touchSlot(client, slotId, vaultSeq);
  await pointToWorkingSave(client, userId, slotId, save.id);
  return { ok: true, save: { ...save, data }, slotId, vaultSeq, vaultChanges: changes };
}

// ============================================================================
// Маршруты
// ============================================================================

/**
 * @param {import('express').Express} app
 * @param {{
 *   pool: import('pg').Pool,
 *   authMiddleware: import('express').RequestHandler,
 *   writeGuards?: import('express').RequestHandler[],
 * }} deps writeGuards — что стоит перед записью сейва вместо обычного authMiddleware
 *   (вход, лимит записей и только потом разбор мегабайтного тела).
 */
export function createSaveRoutes(app, { pool, authMiddleware, writeGuards = [authMiddleware] }) {
  const route = (handler) => async (req, res) => {
    try {
      await handler(req, res);
    } catch (e) {
      if (e instanceof Refusal) res.status(e.status).json(e.body);
      else sendServerError(req, res, e);
    }
  };

  // ---------- Слоты ----------

  app.get('/api/slots', authMiddleware, route(async (req, res) => {
    const slots = await pool.query(
      `SELECT ${SLOT_COLUMNS} FROM game_slots WHERE user_id = $1
        ORDER BY last_played_at DESC NULLS LAST, updated_at DESC`,
      [req.userId]
    );
    const user = await pool.query('SELECT current_slot_id FROM users WHERE id = $1', [req.userId]);
    res.json({ ok: true, slots: slots.rows, currentSlotId: user.rows[0]?.current_slot_id || null });
  }));

  // NOTE: literal paths MUST be registered before the parameterised `/:id` route.
  // Express matches in registration order, so while this handler sat below `/api/slots/:id`
  // every GET /api/slots/current was answered by that route with id="current", which reached
  // Postgres as an integer and returned 500 'invalid input syntax for type integer'.
  app.get('/api/slots/current', authMiddleware, route(async (req, res) => {
    const slot = await pool.query(
      `SELECT ${SLOT_COLUMNS} FROM game_slots
        WHERE id = (SELECT current_slot_id FROM users WHERE id = $1) AND user_id = $1`,
      [req.userId]
    );
    if (slot.rowCount === 0) {
      res.json({ ok: true, slot: null, latestSave: null });
      return;
    }
    res.json({ ok: true, slot: slot.rows[0], latestSave: await latestSave(slot.rows[0].id) });
  }));

  app.get('/api/slots/:id', authMiddleware, idParam('id'), route(async (req, res) => {
    const result = await pool.query(`SELECT ${SLOT_COLUMNS} FROM game_slots WHERE id = $1 AND user_id = $2`, [
      req.ids.id,
      req.userId,
    ]);
    if (result.rowCount === 0) throw new Refusal(404, 'SLOT_NOT_FOUND');
    res.json({ ok: true, slot: result.rows[0] });
  }));

  app.post('/api/slots', authMiddleware, route(async (req, res) => {
    const { name, description } = req.body;
    if (typeof name !== 'string' || name.trim().length === 0) throw new Refusal(400, 'NAME_REQUIRED');

    const slot = await slotNameGuard(() => inTransaction(pool, async (client) => {
      const created = await client.query(
        `INSERT INTO game_slots (user_id, name, description, last_played_at)
         VALUES ($1, $2, $3, NOW())
         RETURNING ${SLOT_COLUMNS}`,
        [req.userId, name.trim(), cleanDescription(description)]
      );
      // Вместе с указателем на сейв: иначе он показывал бы на сейв прежнего слота.
      await pointToSlot(client, req.userId, created.rows[0].id);
      return created.rows[0];
    }));
    res.json({ ok: true, slot });
  }));

  app.put('/api/slots/:id', authMiddleware, idParam('id'), route(async (req, res) => {
    const { name, description } = req.body;
    if (name === undefined && description === undefined) throw new Refusal(400, 'NO_UPDATES');
    if (name !== undefined && (typeof name !== 'string' || name.trim().length === 0)) {
      throw new Refusal(400, 'INVALID_NAME');
    }

    const result = await slotNameGuard(() => pool.query(
      `UPDATE game_slots
          SET name = COALESCE($1, name),
              description = CASE WHEN $2::boolean THEN $3 ELSE description END,
              updated_at = NOW()
        WHERE id = $4 AND user_id = $5
        RETURNING ${SLOT_COLUMNS}`,
      [name?.trim() ?? null, description !== undefined, cleanDescription(description), req.ids.id, req.userId]
    ));
    if (result.rowCount === 0) throw new Refusal(404, 'SLOT_NOT_FOUND');
    res.json({ ok: true, slot: result.rows[0] });
  }));

  /**
   * Удаление слота. Если он был текущим, сервер САМ переключает на тот, где играли последним, и
   * называет его в ответе: раньше текущий слот просто обнулялся, партия шла дальше «в никуда», а
   * после перезагрузки её затирала пустая база (аудит 12.2026, п. 119).
   */
  app.delete('/api/slots/:id', authMiddleware, idParam('id'), route(async (req, res) => {
    const currentSlotId = await inTransaction(pool, async (client) => {
      const deleted = await client.query('DELETE FROM game_slots WHERE id = $1 AND user_id = $2 RETURNING id', [
        req.ids.id,
        req.userId,
      ]);
      if (deleted.rowCount === 0) throw new Refusal(404, 'SLOT_NOT_FOUND');

      const user = await client.query('SELECT current_slot_id FROM users WHERE id = $1 FOR NO KEY UPDATE', [req.userId]);
      const current = user.rows[0]?.current_slot_id ?? null;
      if (current !== null && current !== req.ids.id) return current;

      const next = (await client.query(LAST_PLAYED_SLOT, [req.userId])).rows[0]?.id ?? null;
      await pointToSlot(client, req.userId, next);
      return next;
    });
    res.json({ ok: true, currentSlotId });
  }));

  app.post('/api/slots/:id/switch', authMiddleware, idParam('id'), route(async (req, res) => {
    const slotId = req.ids.id;
    const slot = await inTransaction(pool, async (client) => {
      const found = await client.query(
        'UPDATE game_slots SET last_played_at = NOW() WHERE id = $1 AND user_id = $2 RETURNING id, name',
        [slotId, req.userId]
      );
      if (found.rowCount === 0) throw new Refusal(404, 'SLOT_NOT_FOUND');
      /*
       * Переключаем слот И перенаправляем current_save_id на последний сейв НОВОГО слота.
       * Раньше обновлялся только current_slot_id, указатель оставался на сейве прежнего слота, и
       * следующее автосохранение записывало новую игру поверх старой.
       */
      await pointToSlot(client, req.userId, slotId);
      return found.rows[0];
    });
    res.json({ ok: true, slot, latestSave: await latestSave(slotId) });
  }));

  async function latestSave(slotId) {
    const { rows } = await pool.query(
      `SELECT id, name, save_type, data, created_at, updated_at
         FROM game_save WHERE slot_id = $1 ORDER BY updated_at DESC, id DESC LIMIT 1`,
      [slotId]
    );
    return rows[0] ?? null;
  }

  // ---------- Сохранения ----------

  app.get('/api/saves', authMiddleware, route(async (req, res) => {
    const slotId = await slotFromQuery(pool, req).catch((e) => {
      // Слота ещё нет — это пустой список, а не ошибка: так отвечал и прежний маршрут.
      if (e instanceof Refusal && e.message === 'NO_CURRENT_SLOT') return null;
      throw e;
    });
    const { rows } = await pool.query(
      `SELECT id, name, save_type, slot_id, revision, created_at, updated_at
         FROM game_save WHERE user_id = $1 AND slot_id = $2 ORDER BY updated_at DESC, id DESC`,
      [req.userId, slotId]
    );
    res.json({ ok: true, saves: rows, slotId });
  }));

  /** Рабочий сейв без данных: вкладка сверяет ревизию, не скачивая мегабайт. */
  app.get('/api/saves/working', authMiddleware, route(async (req, res) => {
    const slotId = await slotFromQuery(pool, req);
    const { row, vaultSeq } = await workingWithSeq(slotId);
    res.json({ ok: true, working: row && { ...describeRow(row), vaultSeq, fileRun: row.file_run }, vaultSeq, serverNow: Date.now() });
  }));

  /**
   * Рабочая строка и номер последней операции сейфа. Номер читаем ПЕРВЫМ: операция между двумя
   * чтениями даст прежний номер с новой ревизией — вкладка перечитает партию. Наоборот вышло бы
   * право записать состояние, в котором операции нет.
   */
  async function workingWithSeq(slotId) {
    const slot = await pool.query('SELECT vault_seq FROM game_slots WHERE id = $1', [slotId]);
    const row = await findWorkingSave(pool, slotId, { columns: 'id, revision, writer_id, updated_at, file_run' });
    return { row, vaultSeq: slot.rows[0]?.vault_seq ?? 0 };
  }

  /** Прошла ли операция сейфа: сюда приходит клиент, у которого потерялся ответ на запись. */
  app.get('/api/saves/vault-op/:opId', authMiddleware, route(async (req, res) => {
    if (!isUuid(req.params.opId)) throw new Refusal(400, 'INVALID_ID');
    res.json({ ok: true, op: await findVaultOp(pool, req.userId, req.params.opId) });
  }));

  /** Последнее сохранение слота (автозагрузка) вместе с рабочим сейвом, в который писать дальше. */
  app.get('/api/saves/latest/manual', authMiddleware, route(async (req, res) => {
    const slotId = await slotFromQuery(pool, req);
    // Рабочую строку читаем ПЕРВОЙ: запись между двумя чтениями даст старую ревизию и честный
    // 409, а в обратном порядке — старые данные с новой ревизией и право их записать.
    const { row: working, vaultSeq } = await workingWithSeq(slotId);
    // Копию, не знающую последней операции сейфа, вместо партии не открываем, какой бы свежей она ни была. Партию из
    // чужого файла — тоже: открытая молча, она продолжила бы рабочую строку без своей отметки (bigplan 77).
    const { rows } = await pool.query(
      `SELECT id, name, save_type, slot_id, data, revision, created_at, updated_at, file_run AS "fileRun",
              (EXTRACT(EPOCH FROM (NOW() - updated_at)) * 1000)::float8 AS idle_ms
         FROM game_save WHERE slot_id = $1
        ORDER BY (save_type = 'manual' AND (COALESCE(vault_seq < $2, FALSE) OR file_run IS NOT NULL)), updated_at DESC, id DESC
        LIMIT 1`,
      [slotId, vaultSeq]
    );
    if (rows.length === 0) {
      const nothing = new Refusal(404, 'NO_SAVES_FOR_SLOT', { vaultSeq });
      // Новая игра — не ошибка, а 404 у каждого новичка краснел в консоли. Вкладки прежних сборок
      // ждут именно 404, поэтому обычный ответ получает только тот, кто сам о нём попросил.
      if (req.query.empty !== 'ok') throw nothing;
      res.json({ ...nothing.body, serverNow: Date.now() });
      return;
    }
    const { idle_ms: idleMs, ...save } = rows[0];
    res.json({
      ok: true,
      save,
      slotId,
      // Сколько партия пролежала без игрока — по часам базы: часам компьютера верить нельзя (bigplan 77).
      idleMs: Math.max(0, Math.round(idleMs)),
      serverNow: Date.now(),
      working: working && {
        saveId: working.id, revision: working.revision, writerId: working.writer_id, vaultSeq, fileRun: working.file_run,
      },
      vaultSeq,
    });
  }));

  app.get('/api/saves/:id', authMiddleware, idParam('id'), route(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT id, name, save_type, slot_id, data, revision, created_at, updated_at
         FROM game_save WHERE id = $1 AND user_id = $2`,
      [req.ids.id, req.userId]
    );
    if (rows.length === 0) throw new Refusal(404, 'SAVE_NOT_FOUND');
    res.json({ ok: true, save: rows[0] });
  }));

  app.put('/api/saves', ...writeGuards, route(async (req, res) => {
    const request = parseSaveRequest(req);
    try {
      const written = await inTransaction(pool, (client) => writeSave(client, request));
      res.json({ ...written, serverNow: Date.now() });
    } catch (e) {
      if (e?.code === '23505') {
        throw new Refusal(409, e.table === 'market_vault_ops' ? 'VAULT_OP_ID_REUSED' : 'SAVE_NAME_EXISTS');
      }
      if (e instanceof Refusal && e.status === 409) {
        console.warn(`[saves] запись отклонена: ${e.message}, игрок ${request.userId}, сейв ${request.saveId ?? '—'}`);
      }
      throw e;
    }
  }));

  /** Открыть копию. Отказ «подтвердите» — обычный ход дела, поэтому в журнал он не пишется. */
  app.post('/api/saves/:id/open', authMiddleware, idParam('id'), route(async (req, res) => {
    const writerId = readWriterId(req.body?.writerId);
    if (!writerId) throw new Refusal(400, 'WRITER_REQUIRED');
    const slotId = req.body.slotId === undefined ? null : parseId(req.body.slotId);
    if (req.body.slotId !== undefined && slotId === null) throw new Refusal(400, 'INVALID_SLOT_ID');
    const request = {
      userId: req.userId, copyId: req.ids.id, slotId, writerId, now: readClock(req.body.now), accepted: req.body.accepted,
      detail: shortText(req.body.detail),
    };
    res.json(await inTransaction(pool, (client) => openCopy(client, request)));
  }));

  app.delete('/api/saves/:id', authMiddleware, idParam('id'), route(async (req, res) => {
    const result = await pool.query('DELETE FROM game_save WHERE id = $1 AND user_id = $2 RETURNING id', [
      req.ids.id,
      req.userId,
    ]);
    if (result.rowCount === 0) throw new Refusal(404, 'SAVE_NOT_FOUND');
    res.json({ ok: true });
  }));

  // ---------- История ----------

  app.get('/api/saves/:id/history', authMiddleware, idParam('id'), route(async (req, res) => {
    const owned = await pool.query('SELECT 1 FROM game_save WHERE id = $1 AND user_id = $2', [req.ids.id, req.userId]);
    if (owned.rowCount === 0) throw new Refusal(404, 'SAVE_NOT_FOUND');
    res.json({ ok: true, history: await listSaveHistory(pool, req.ids.id, req.userId) });
  }));

  app.post('/api/saves/history/:historyId/restore', authMiddleware, idParam('historyId'), route(async (req, res) => {
    const save = await inTransaction(pool, (client) =>
      restoreFromHistory(client, req.ids.historyId, req.userId, shortText(req.body?.name)));
    if (!save) throw new Refusal(404, 'HISTORY_NOT_FOUND');
    res.json({ ok: true, save, slotId: save.slot_id });
  }));
}

/** Подпись от вкладки: имя копии или что открывали. Короткая — она ложится одной строкой в списке. */
const shortText = (value) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : null);

const cleanDescription = (value) => (typeof value === 'string' && value.trim()) || null;

async function slotNameGuard(work) {
  try {
    return await work();
  } catch (e) {
    if (e?.code === '23505') throw new Refusal(409, 'SLOT_NAME_EXISTS');
    throw e;
  }
}

// Возврат версии игроку из админки идёт той же дорогой, что и кнопка самого игрока (server/admin-saves.js, bigplan 77).
export { inTransaction, openCopy };
