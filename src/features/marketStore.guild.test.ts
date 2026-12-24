/** Гильдия глазами участника: усиление от лидера доходит до панели и шага игры, чат шлёт главу автора. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { currentGuildBoosts, guildBoostStrength } from '../core/systems/guildBoosts';
import { applyGuildChange } from '../hooks/useServerStream';
import { useNotificationStore } from '../utils/notifications';
import { useChatStore } from './chatStore';
import { useMarketStore } from './marketStore';
import { setSaveUser } from './saveRevision';

const HOUR = 3_600_000;
const market = () => useMarketStore.getState();
const toasts = () => useNotificationStore.getState().notifications.map((n) => n.message);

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
  useMarketStore.setState({ myGuild: null, guildChat: [], error: null });
  useChatStore.getState().reset();
  useNotificationStore.setState({ notifications: [] });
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

it('лидер включил усиление — участник видит его в панели, в шаге игры и уведомлением', async () => {
  useMarketStore.setState({ myGuild: { id: 'g', boosts: { ...boosted().boosts, active: [] } } as never });
  expect(guildBoostStrength(currentGuildBoosts(), 'production', Date.now())).toBe(0);

  serve(() => ({ ok: true, guild: boosted() }));
  await applyGuildChange({ boost: { kind: 'production', strength: 4, buyerId: '77' } });

  expect(market().myGuild?.boosts?.active).toHaveLength(1);
  expect(guildBoostStrength(currentGuildBoosts(), 'production', Date.now())).toBe(4);
  expect(toasts()).toEqual(['Гильдия включила «Общая смена»: +4% к выпуску зданий']);
});

it('купившему уведомление не нужно, а исключённый теряет усиление сразу', async () => {
  serve(() => ({ ok: true, guild: boosted() }));
  await applyGuildChange({ boost: { kind: 'production', strength: 4, buyerId: '3' } });
  expect(toasts()).toEqual([]);
  expect(currentGuildBoosts()).toHaveLength(1);

  serve(() => ({ ok: true, guild: null }));
  await applyGuildChange({});
  expect(market().myGuild).toBeNull();
  expect(currentGuildBoosts()).toHaveLength(0);
});

it('сообщение гильдии уходит с главой автора — и из чата, и с биржи', async () => {
  useMarketStore.setState({ myGuild: { id: 'g' } as never });
  const sent = serve(() => ({ ok: true, message: { id: '1', message: 'включи архив' } }));
  expect((await useChatStore.getState().sendGuild('g', 'включи архив', 2)).ok).toBe(true);
  expect(await market().sendGuildMessage('включи архив', 4)).toBe(true);
  expect(sent).toEqual([{ message: 'включи архив', chapter: 2 }, { message: 'включи архив', chapter: 4 }]);
});

it('отказ чата на бирже — словами, а не кодом', async () => {
  useMarketStore.setState({ myGuild: { id: 'g' } as never });
  serve(() => ({ ok: false, error: 'TOO_FAST' }));
  expect(await market().sendGuildMessage('ещё раз')).toBe(false);
  expect(market().error).toBe('Слишком часто — подождите секунду');
});
