/**
 * Начисление опыта гильдии (Scens/15-Новый-сценарий.md, §7).
 *
 * Отдельный модуль, потому что начисляют ДВА источника: взнос в казну (guilds.js) и
 * закрытая сделка на бирже (market.js). Пока начисление жило внутри маршрута казны,
 * второй источник было некуда добавить, не скопировав и повышение уровня заодно —
 * а копия неизбежно разъехалась бы.
 *
 * Пороги и размеры наград — в guild-bonuses.js, здесь только SQL.
 */

import { GUILD_XP, guildLevelExperience } from './guild-bonuses.js';

/** Потолок уровня. Держится здесь же, чтобы цикл повышения не ушёл в бесконечность. */
const MAX_LEVEL = 10;

/**
 * Начислить гильдии опыт и поднять уровень, пока порог перекрыт.
 *
 * ЦИКЛ, А НЕ ОДНО ПОВЫШЕНИЕ. Раньше за одно начисление уровень рос максимум на единицу:
 * при крупном взносе излишек просто лежал, и следующий уровень приходил только со
 * следующим взносом. С переходом на новую шкалу это стало ещё заметнее — у старых
 * гильдий накопленного опыта хватает сразу на несколько уровней.
 *
 * @param {object} client  подключение В ТРАНЗАКЦИИ вызывающего
 * @param {string} guildId
 * @param {number} amount  сколько опыта добавить (≤ 0 — ничего не делаем)
 * @returns {Promise<{ level: number, experience: string } | null>}
 */
export async function grantGuildExperience(client, guildId, amount) {
  if (!guildId || !Number.isFinite(amount) || amount <= 0) return null;

  const updated = await client.query(
    `UPDATE guilds SET experience = experience + $1
      WHERE id = $2
      RETURNING level, experience::text AS experience`,
    [Math.floor(amount), guildId]
  );
  if (updated.rowCount === 0) return null;

  let { level } = updated.rows[0];
  const experience = Number(updated.rows[0].experience);
  let levelsGained = 0;
  while (level < MAX_LEVEL && experience >= guildLevelExperience(level)) {
    level++;
    levelsGained++;
  }

  if (levelsGained > 0) {
    await client.query(
      // max_members задан той же формулой, что и в guilds.js: 10 + 5 за уровень сверх первого.
      'UPDATE guilds SET level = $1, max_members = $2 WHERE id = $3',
      [level, 10 + (level - 1) * 5, guildId]
    );
  }

  return { level, experience: updated.rows[0].experience };
}

/**
 * Опыт обеим сторонам закрытой сделки — тем из них, кто состоит в гильдии.
 *
 * Фиксированная величина за сделку, а не доля от объёма: объём инфлирует вместе с
 * экономикой, число сделок — нет. Иначе один поздний ордер закрывал бы гильдию целиком.
 */
export async function grantTradeExperience(client, playerIds) {
  const unique = [...new Set(playerIds.filter(Boolean))];
  if (unique.length === 0) return;

  /*
   * `traders.player_id` — INTEGER (ссылка на users.id), а НЕ uuid: uuid здесь только у
   * guilds.id. Неверное приведение массива уронило бы запрос, а вместе с ним и всю
   * транзакцию расчёта сделки — то есть биржа перестала бы исполнять ордера вообще.
   */
  const guilds = await client.query(
    'SELECT DISTINCT guild_id FROM traders WHERE player_id = ANY($1::int[]) AND guild_id IS NOT NULL',
    [unique]
  );
  for (const row of guilds.rows) {
    await grantGuildExperience(client, row.guild_id, GUILD_XP.PER_TRADE);
  }
}
