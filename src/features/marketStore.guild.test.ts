/** Гильдия глазами участника: усиление от лидера доходит до панели и шага игры, а выход забирает и чат. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { currentGuildBoosts, guildBoostStrength } from '../core/systems/guildBoosts';
import { useChatStore } from './chatStore';
import { useMarketStore } from './marketStore';
import { setSaveUser } from './saveRevision';

const HOUR = 3_600_000;
const market = () => useMarketStore.getState();

/** Что ответит сервер на запрос по этому адресу; возвращает отправленные тела. */
function serve(answer: (url: string) => object) {
  const sent: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.body) sent.push(JSON.parse(String(init.body)));
    return { ok: true, status: 200, json: async () => answer(url) };
  }));
  return sent;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  setSaveUser(3);
});
afterEach(() => {
  useMarketStore.setState({ myGuild: null, guilds: [], guildBans: [], guildRules: null, error: null });
  useChatStore.getState().reset();
  setSaveUser(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Гильдия с усилением: до события его у клиента нет. */
const boosted = () => {
  const now = Date.now();
  const active = [{ kind: 'production', strength: 4, startsAt: now, endsAt: now + 24 * HOUR, forMe: true }];
  return { id: 'g', boosts: { serverNow: now, slots: 1, activeMembers: 2, hours: 24, maxHours: 72, active, offers: [], log: [] } };
};

it('лидер включил усиление — участник видит его в панели и в шаге игры', async () => {
  useMarketStore.setState({ myGuild: { id: 'g', boosts: { ...boosted().boosts, active: [] } } as never });
  expect(guildBoostStrength(currentGuildBoosts(), 'production', Date.now())).toBe(0);

  serve(() => ({ ok: true, guild: boosted() }));
  await market().refreshMyGuild();

  expect(market().myGuild?.boosts?.active).toHaveLength(1);
  expect(guildBoostStrength(currentGuildBoosts(), 'production', Date.now())).toBe(4);
});

it('исключённый теряет усиление и чат гильдии сразу и знает, когда сможет вернуться', async () => {
  serve(() => ({ ok: true, guild: boosted() }));
  await market().refreshMyGuild();
  useChatStore.getState().receive({ id: '1', channel: 'guild', guildId: 'g', playerId: '9', playerName: 'Заря', message: 'привет', createdAt: 1 }, false);
  expect(currentGuildBoosts()).toHaveLength(1);

  // Часы игрока отстают от сервера на час: срок показываем по его часам.
  const now = Date.now();
  serve(() => ({ ok: true, guild: null, serverNow: now + HOUR, bans: [{ guildId: 'g', until: now + HOUR + 24 * HOUR }] }));
  await market().refreshMyGuild();
  expect(market().myGuild).toBeNull();
  expect(currentGuildBoosts()).toHaveLength(0);
  expect(useChatStore.getState()).toMatchObject({ guild: [], unread: 0 });
  expect(market().guildBans).toEqual([{ guildId: 'g', until: now + 24 * HOUR }]);
});

it('обновление той же гильдии её переписку не стирает', async () => {
  serve(() => ({ ok: true, guild: boosted() }));
  await market().refreshMyGuild();
  useChatStore.getState().receive({ id: '1', channel: 'guild', guildId: 'g', playerId: '9', playerName: 'Заря', message: 'привет', createdAt: 1 }, false);
  await market().refreshMyGuild();
  expect(useChatStore.getState().guild).toHaveLength(1);
});

it('список гильдий: сроки усилений — в часах игрока, правила — из ответа', async () => {
  const now = Date.now();
  const rules = { tradeXp: 5 };
  serve(() => ({ ok: true, total: 1, serverNow: now - HOUR, rules, guilds: [{ id: 'g', liveBoosts: [{ kind: 'production', strength: 4, endsAt: now }] }] }));
  await market().fetchGuilds();
  expect(market().guilds[0].liveBoosts).toEqual([{ kind: 'production', strength: 4, endsAt: now + HOUR }]);
  expect(market().guildRules).toEqual(rules);
});

it('сообщение гильдии уходит с главой автора', async () => {
  const sent = serve(() => ({ ok: true, message: { id: '1', message: 'включи архив' } }));
  expect((await useChatStore.getState().sendGuild('g', 'включи архив', 2)).ok).toBe(true);
  expect(sent).toEqual([{ message: 'включи архив', chapter: 2 }]);
});
