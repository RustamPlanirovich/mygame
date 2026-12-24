/**
 * Начисление опыта гильдии (Scens/15, §7).
 *
 * БД здесь не нужна: проверяется решение «на сколько уровней поднять», а оно чистое.
 * Клиент подменяется заглушкой, которая запоминает запросы, — заодно видно, что при
 * начислении без повышения второй UPDATE не отправляется.
 */
import { describe, it, expect } from 'vitest';
import { grantGuildExperience, grantTradeExperience } from './guild-progress.js';
import { GUILD_XP, guildLevelExperience } from './guild-bonuses.js';

/** Заглушка pg-клиента: отдаёт заранее заданный уровень и опыт после начисления. */
function fakeClient({ level, experience, guildRows = [], tradesToday = 1 }) {
  const queries = [];
  return {
    queries,
    async query(sql, params) {
      queries.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      if (sql.includes('UPDATE guilds SET experience')) {
        return { rowCount: 1, rows: [{ level, experience: String(experience) }] };
      }
      if (sql.includes('FROM traders')) {
        return { rowCount: guildRows.length, rows: guildRows };
      }
      if (sql.includes('FROM market_trades')) return { rowCount: 1, rows: [{ n: tradesToday }] };
      return { rowCount: 1, rows: [] };
    },
  };
}

describe('начисление опыта', () => {
  it('нулевой и отрицательный опыт не трогают базу вовсе', async () => {
    const client = fakeClient({ level: 1, experience: 0 });
    expect(await grantGuildExperience(client, 'g1', 0)).toBeNull();
    expect(await grantGuildExperience(client, 'g1', -5)).toBeNull();
    expect(client.queries).toHaveLength(0);
  });

  it('без гильдии начислять некому', async () => {
    const client = fakeClient({ level: 1, experience: 0 });
    expect(await grantGuildExperience(client, null, 100)).toBeNull();
    expect(client.queries).toHaveLength(0);
  });

  it('опыта не хватило на уровень — второго запроса нет', async () => {
    const client = fakeClient({ level: 1, experience: guildLevelExperience(1) - 1 });
    const result = await grantGuildExperience(client, 'g1', 10);
    expect(result.level).toBe(1);
    expect(client.queries).toHaveLength(1);
  });

  it('порог перекрыт — уровень растёт и max_members пересчитывается', async () => {
    const client = fakeClient({ level: 1, experience: guildLevelExperience(1) });
    const result = await grantGuildExperience(client, 'g1', 1000);
    expect(result.level).toBe(2);

    const update = client.queries.find((q) => q.sql.includes('SET level'));
    expect(update).toBeTruthy();
    // 10 + 5 за уровень сверх первого — та же формула, что в guilds.js.
    expect(update.params).toEqual([2, 15, 'g1']);
  });

  it('накопленного опыта хватает на несколько уровней сразу — берём все', async () => {
    /*
     * Ровно этот случай был сломан: раньше уровень рос максимум на единицу за начисление,
     * и излишек лежал до следующего взноса. После смены шкалы у старых гильдий опыта
     * хватает сразу на несколько уровней.
     */
    const client = fakeClient({ level: 1, experience: guildLevelExperience(5) });
    const result = await grantGuildExperience(client, 'g1', 1);
    expect(result.level).toBe(6);
  });

  it('выше потолка уровень не уходит, сколько бы опыта ни было', async () => {
    const client = fakeClient({ level: 1, experience: 1e12 });
    const result = await grantGuildExperience(client, 'g1', 1);
    expect(result.level).toBe(10);
  });
});

describe('опыт за сделку', () => {
  const grants = (client) => client.queries.filter((q) => q.sql.includes('SET experience'));
  const trade = async (guildRows, tradesToday = 1) => {
    const client = fakeClient({ level: 1, experience: 0, guildRows, tradesToday });
    await grantTradeExperience(client, { buyerId: 10, sellerId: 20 });
    return client;
  };

  it('обеим сторонам из разных гильдий — каждой своей', async () => {
    const client = await trade([{ guild_id: 'g1' }, { guild_id: 'g2' }]);
    expect(grants(client).map((q) => q.params)).toEqual([[GUILD_XP.PER_TRADE, 'g1'], [GUILD_XP.PER_TRADE, 'g2']]);
  });

  it('в гильдии только один из двоих — опыт ей', async () => {
    expect(grants(await trade([{ guild_id: 'g1' }])).map((q) => q.params)).toEqual([[GUILD_XP.PER_TRADE, 'g1']]);
  });

  it('внутри одной гильдии опыта нет', async () => {
    expect(grants(await trade([{ guild_id: 'g1' }, { guild_id: 'g1' }]))).toEqual([]);
  });

  it('с одним партнёром — только до предела за сутки', async () => {
    const limit = GUILD_XP.PARTNER_TRADES.get();
    expect(grants(await trade([{ guild_id: 'g1' }], limit))).toHaveLength(1);
    expect(grants(await trade([{ guild_id: 'g1' }], limit + 1))).toEqual([]);
  });

  it('игроки вне гильдий — ни начислений, ни подсчёта сделок', async () => {
    expect((await trade([])).queries).toHaveLength(1);
  });

  it('id игроков уходят как int[], а не uuid[] — traders.player_id это INTEGER', async () => {
    const lookup = (await trade([])).queries.find((q) => q.sql.includes('FROM traders'));
    expect(lookup.sql).toContain('$1::int[]');
    expect(lookup.params[0]).toEqual([10, 20]);
  });
});
