/**
 * СОХРАНЕНИЯ ИГРОКА В АДМИНКЕ (bigplan 77).
 *
 * «Всё пропало, верните» — самая частая просьба, а карточка показывала строку «auto · 412 КБ» и мегабайт JSON: какая
 * из записей хорошая, было не понять, и вернуть её мог только сам игрок или запрос в базу. Здесь то же, что видит игрок
 * в «Сохранениях»: глава, здания, кредиты — и возврат версии ТОЙ ЖЕ дорогой: через копию, с откатом сейфа биржи и с
 * нынешней партией в истории. Второй дороги быть не должно: запись в обход сейфа оставила бы внесённое и там, и там.
 */
import { pushNotices, saveNotices } from './notices.js';
import { Refusal } from './refusal.js';
import { listSaveHistory, restoreFromHistory } from './save-history.js';
import { summaries } from './save-summary.js';
import { inTransaction, openCopy } from './saves.js';
import { sendServerError } from './http-middleware.js';

/** Каждая сводка — распаковка сейва: больше на экране карточки и не бывает. */
const SAVES_LIMIT = 12;

const idOf = (value) => {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) throw new Refusal(400, 'INVALID_ID', { message: 'Некорректный номер.' });
  return id;
};

/** @param {{ pool: import('pg').Pool, authMiddleware: Function, guard: Function, audit: Function }} deps */
export function createAdminSaveRoutes(app, { pool, authMiddleware, guard, audit }) {
  const route = (handler) => async (req, res) => {
    try {
      res.json({ ok: true, ...(await handler(req)) });
    } catch (e) {
      if (e instanceof Refusal) res.status(e.status).json(e.body);
      else sendServerError(req, res, e);
    }
  };

  /** Что за партия в каждом сохранении. */
  app.get('/api/admin/players/:id/save-summary', authMiddleware, guard('moderator'), route(async (req) => ({
    saves: await summaries(
      pool,
      'SELECT id, data FROM game_save WHERE user_id = $2 ORDER BY updated_at DESC LIMIT $3',
      [idOf(req.params.id), SAVES_LIMIT],
    ),
  })));

  /** Запас в рабочей строке партии: к нему и прибавит выдача. */
  app.get('/api/admin/players/:id/stock', authMiddleware, guard('moderator'), route(async (req) => {
    const slotId = req.query.slotId ? idOf(req.query.slotId) : null;
    const { rows } = await pool.query(
      `SELECT updated_at AS "savedAt", data->'currency' AS currency, data #> '{grid,buffers,base}' AS base
         FROM game_save
        WHERE user_id = $1 AND slot_id = COALESCE($2, (SELECT current_slot_id FROM users WHERE id = $1))
        ORDER BY (save_type = 'auto') DESC, updated_at DESC LIMIT 1`,
      [idOf(req.params.id), slotId],
    );
    return { stock: rows[0] ?? null };
  }));

  /** Прежние версии одной строки: размер и что за партия. */
  app.get('/api/admin/players/:id/saves/:saveId/history', authMiddleware, guard('moderator'), route(async (req) => {
    const [userId, saveId] = [idOf(req.params.id), idOf(req.params.saveId)];
    const [versions, sizes, parties] = await Promise.all([
      listSaveHistory(pool, saveId, userId),
      pool.query('SELECT id::int AS id, pg_column_size(data)::int AS bytes FROM game_save_history WHERE save_id = $1 AND user_id = $2', [saveId, userId]),
      summaries(pool, 'SELECT id, data FROM game_save_history WHERE save_id = $3 AND user_id = $2', [userId, saveId]),
    ]);
    const bytes = new Map(sizes.rows.map((r) => [r.id, r.bytes]));
    return { versions: versions.map((v) => ({ ...v, sizeBytes: bytes.get(v.id) ?? null, party: parties[v.id] ?? null })) };
  }));

  /**
   * Вернуть игроку версию. `accepted` — список изменений сейфа, который администратор видел: правила те же, что у игрока.
   * Открытая вкладка игрока перезаписать возвращённое не сможет: строку записала не она (writer_id пуст), и на своём
   * автосохранении она спросит, что делать.
   */
  app.post('/api/admin/players/:id/history/:historyId/restore', authMiddleware, guard('admin'), route(async (req) => {
    const [userId, historyId] = [idOf(req.params.id), idOf(req.params.historyId)];
    const done = await inTransaction(pool, async (client) => {
      const copy = await restoreFromHistory(client, historyId, userId);
      if (!copy) throw new Refusal(404, 'HISTORY_NOT_FOUND', { message: 'Этой версии уже нет: обновите карточку.' });
      const opened = await openCopy(client, {
        userId, copyId: copy.id, slotId: copy.slot_id, writerId: null, now: Date.now(), accepted: req.body?.accepted,
      });
      // Копия была ступенькой: в «Моих копиях» у игрока лишней строке взяться неоткуда.
      await client.query('DELETE FROM game_save WHERE id = $1 AND user_id = $2 AND save_type = $3', [copy.id, userId, 'manual']);
      const notices = await saveNotices(client, [{
        playerId: userId,
        tone: 'info',
        title: 'Партия возвращена к прежней версии',
        message: 'Это сделала поддержка. То, что было до возврата, лежит в «Сохранениях», в прежних версиях.',
        link: { to: 'window', window: 'saves' },
      }]);
      return { saveId: opened.save.id, slotId: opened.slotId, versionAt: copy.updated_at, vaultChanges: opened.vaultChanges, notices };
    });
    pushNotices(done.notices);
    const { notices: _sent, ...result } = done;
    await audit(req, 'player.save_restored', userId, { historyId, ...result });
    return result;
  }));
}
