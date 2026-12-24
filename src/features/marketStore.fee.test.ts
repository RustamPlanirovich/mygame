/** Ставка комиссии в форме ордера — та, которую возьмёт сервер (аудит 12.2026, п. 136). */
import { afterEach, expect, it, vi } from 'vitest';
import { useMarketStore } from './marketStore';
import { setSaveUser } from './saveRevision';
import { setGuildBoosts } from '../core/systems/guildBoosts';

const fresh = useMarketStore.getState();

afterEach(() => {
  vi.unstubAllGlobals();
  setSaveUser(null);
  useMarketStore.setState({ myFeePercent: fresh.myFeePercent, myVipVolume: fresh.myVipVolume });
});

/** Профиль с сервера и адрес, по которому его спросили. */
async function ask(userId: number | null, trader: Record<string, unknown>) {
  const fetchMock = vi.fn(async (_url: string) => ({ ok: true, status: 200, json: async () => ({ ok: true, trader }) }));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  setSaveUser(userId);
  await useMarketStore.getState().fetchMyFeePercent();
  const { myFeePercent, myVipVolume } = useMarketStore.getState();
  return { urls: fetchMock.mock.calls.map(([url]) => url), myFeePercent, myVipVolume };
}

it('спрашивает профиль вошедшего игрока и считает ставку по засчитанному обороту', async () => {
  expect(await ask(3, { totalVolume: '5000000', vipVolume: '250000' })).toEqual({ urls: ['/api/traders/3'], myFeePercent: 2, myVipVolume: 250_000 });
  expect(await ask(3, { totalVolume: '5000000', vipVolume: '250000', guildId: 'g' })).toMatchObject({ myFeePercent: 1.5 });
  expect(await ask(3, { totalVolume: '5000000', vipVolume: '1000000' })).toMatchObject({ myFeePercent: 1 });
});

it('сервер прежней сборки засчитанного не присылает — ставка по общему обороту, как он её и считает', async () => {
  expect(await ask(3, { totalVolume: '1000000' })).toMatchObject({ myFeePercent: 1, myVipVolume: 1_000_000 });
});

it('без входа не спрашивает никого', async () => {
  expect((await ask(null, {})).urls).toEqual([]);
});

it('«Торговая сеть» гильдии снижает ставку, но не ниже 0,5%', async () => {
  const now = Date.now();
  const network = (strength: number) => setGuildBoosts([{ kind: 'fee', strength, from: now - 1000, until: now + 60_000 }]);
  network(0.5);
  expect(await ask(3, { vipVolume: '0', guildId: 'g' })).toMatchObject({ myFeePercent: 1 });
  network(2);
  expect(await ask(3, { vipVolume: '1000000', guildId: 'g' })).toMatchObject({ myFeePercent: 0.5 });
  setGuildBoosts([]);
  expect(await ask(3, { vipVolume: '0', guildId: 'g' })).toMatchObject({ myFeePercent: 1.5 });
});

it('«Торговая сеть» кончилась сама — ставка в форме возвращается к обычной', async () => {
  vi.useFakeTimers();
  const start = Date.now();
  const active = [{ kind: 'fee' as const, strength: 0.5, startsAt: start, endsAt: start + 60_000, forMe: true }];
  const guild = () => ({
    id: 'g',
    boosts: { serverNow: Date.now(), slots: 1, activeMembers: 1, hours: 24, maxHours: 72, offers: [], log: [], active: active.filter((b) => b.endsAt > Date.now()) },
  });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
    ok: true, status: 200,
    json: async () => (url.includes('/guilds/my') ? { ok: true, guild: guild() } : { ok: true, trader: { vipVolume: '0', guildId: 'g' } }),
  })));
  setSaveUser(3);
  try {
    await useMarketStore.getState().refreshMyGuild();
    await vi.advanceTimersByTimeAsync(0);
    expect(useMarketStore.getState().myFeePercent).toBe(1);
    await vi.advanceTimersByTimeAsync(62_000);
    expect(useMarketStore.getState().myFeePercent).toBe(1.5);
  } finally {
    useMarketStore.setState({ myGuild: null });
    vi.useRealTimers();
  }
});
