/**
 * История сохранений (аудит 12.2026, п. 121): прежние версии строк game_save.
 *
 * Сейв перезаписывается на месте раз в 30 секунд, поэтому ошибка клиента или игрока, записавшая
 * пустую базу поверх настоящей, раньше была необратимой. Снимок делается ДО перезаписи и в той же
 * транзакции: либо есть и новая версия, и прежняя в истории, либо не изменилось ничего.
 */

/**
 * КАКОЙ ЭТО ЗАБЕГ (bigplan 77). Престиж, вознесение и песочница стирают станцию, а последней версией в истории была
 * часовой давности: после самого большого сброса в игре возвращаться было некуда. Теперь смену забега видит сама запись
 * — и откладывает прежнюю станцию без просьбы вкладки. Ключ лежит отдельной колонкой: достать счётчики из сейва стоило
 * бы распаковки мегабайта на каждом автосохранении.
 */
const SANDBOX_MAP = 'map_creative';
const counter = (value) => (Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0);

export function runKeyOf(data) {
  const sandbox = data?.maps?.currentMapId === SANDBOX_MAP;
  // Песочницу начинают заново, не двигая счётчиков: её забеги различает только время старта.
  const run = sandbox ? `s${counter(data.maps.activeMapData?.startedAt)}` : '-';
  return [counter(data?.ascension?.ascensionCount), counter(data?.prestige?.prestigeCount), run].join('/');
}

/** Почему прежнюю версию надо отложить, даже если час не прошёл. null — забег тот же (или прежний неизвестен). */
export function restartReason(before, after) {
  if (!before || before === after) return null;
  const [wasAscensions, wasPrestiges, wasRun] = before.split('/');
  const [ascensions, prestiges, run] = after.split('/');
  if (Number(ascensions) > Number(wasAscensions)) return 'ascension';
  if (wasRun !== '-') return 'sandbox_exit';
  if (run !== '-') return 'sandbox';
  return Number(prestiges) > Number(wasPrestiges) ? 'prestige' : 'restart';
}

/** Обычный автосейв откладывает прежнюю версию не чаще раза в час: сейв — сотни килобайт. */
export const SNAPSHOT_INTERVAL = '1 hour';
/** Сколько последних снимков хранить и за сколько дней — ещё по одному в сутки. */
export const KEEP_LATEST = 24;
export const KEEP_DAYS = 14;

/**
 * Откладывает текущую версию сейва в историю. Данные копирует сама база: гонять мегабайт в Node
 * и обратно ради копии незачем.
 *
 * @param {import('pg').PoolClient} client соединение с открытой транзакцией, строка уже под FOR UPDATE
 * @param {number} saveId
 * @param {{reason: string, force: boolean, detail?: string|null}} options
 *        reason — autosave, other_tab («Играть здесь»), open (открыли копию или версию), overwrite, restartReason;
 *        слова для игрока — versionNote (src/core/i18n/saveTexts.ts). takeover — так до bigplan 77 звались два первых.
 *        force — снимок обязателен: игрок сознательно заменяет чужую или ручную версию либо начал новый забег.
 *        detail — что именно открывали.
 * @returns {Promise<boolean>} создан ли снимок
 */
export async function snapshotSave(client, saveId, { reason, force, detail = null }) {
  const inserted = await client.query(
    `INSERT INTO game_save_history (save_id, user_id, revision, reason, data, saved_at, vault_seq, file_run, detail)
     SELECT id, user_id, revision, $2, data, updated_at, vault_seq, file_run, $5
       FROM game_save
      WHERE id = $1
        AND ($3::boolean OR NOT EXISTS (
          SELECT 1 FROM game_save_history
           WHERE save_id = $1 AND created_at > NOW() - $4::interval
        ))`,
    [saveId, reason, force, SNAPSHOT_INTERVAL, detail]
  );
  if (inserted.rowCount === 0) return false;

  // Прореживание: последние KEEP_LATEST плюс последний снимок каждых суток за KEEP_DAYS дней.
  await client.query(
    `DELETE FROM game_save_history
      WHERE save_id = $1
        AND id NOT IN (
          SELECT id FROM (
            SELECT id FROM game_save_history WHERE save_id = $1 ORDER BY id DESC LIMIT $2
          ) latest
          UNION
          SELECT id FROM (
            SELECT DISTINCT ON (created_at::date) id
              FROM game_save_history
             WHERE save_id = $1 AND created_at > NOW() - make_interval(days => $3)
             ORDER BY created_at::date, id DESC
          ) daily
        )`,
    [saveId, KEEP_LATEST, KEEP_DAYS]
  );
  return true;
}

/** Список снимков без данных: весь список развитой базы весил бы десятки мегабайт. */
export async function listSaveHistory(pool, saveId, userId) {
  const { rows } = await pool.query(
    `SELECT id::int AS id, revision, reason, detail, saved_at AS "savedAt", created_at AS "createdAt"
       FROM game_save_history
      WHERE save_id = $1 AND user_id = $2
      ORDER BY game_save_history.id DESC`,
    [saveId, userId]
  );
  return rows;
}

/**
 * Возвращает снимок ОТДЕЛЬНОЙ ручной копией: текущая партия не трогается, игрок сам решает,
 * загружать ли её.
 *
 * updated_at копии — время самой версии, а не восстановления: загрузка берёт самую свежую строку
 * слота, и копия с сегодняшней датой подменила бы текущую партию при следующем открытии игры.
 *
 * @param name имя от вкладки: сервер написал бы время по своим часам, а не по часам игрока (bigplan 77)
 * @returns {Promise<object|null>} строка новой копии или null, если снимка у игрока нет
 */
export async function restoreFromHistory(client, historyId, userId, name = null) {
  const found = await client.query(
    `SELECT h.saved_at, s.slot_id
       FROM game_save_history h JOIN game_save s ON s.id = h.save_id
      WHERE h.id = $1 AND h.user_id = $2
        FOR UPDATE OF s`,
    [historyId, userId]
  );
  if (found.rowCount === 0) return null;
  const { saved_at: savedAt, slot_id: slotId } = found.rows[0];
  const baseName = name ?? `Из истории ${new Date(savedAt).toLocaleString('ru-RU')}`;

  // Имя ручной копии уникально в слоте; повторное восстановление того же снимка — ещё одна копия.
  for (let attempt = 1; ; attempt++) {
    const inserted = await client.query(
      `INSERT INTO game_save (user_id, slot_id, name, save_type, data, updated_at, vault_seq, file_run)
       SELECT user_id, $2, $3, 'manual', data, saved_at, vault_seq, file_run FROM game_save_history WHERE id = $1
       ON CONFLICT (slot_id, name) WHERE save_type = 'manual' AND slot_id IS NOT NULL DO NOTHING
       RETURNING id, name, save_type, slot_id, revision, created_at, updated_at`,
      [historyId, slotId, attempt === 1 ? baseName : `${baseName} (${attempt})`]
    );
    if (inserted.rowCount > 0) return inserted.rows[0];
  }
}
