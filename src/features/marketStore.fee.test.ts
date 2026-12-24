/** Ставка комиссии в форме ордера — та, которую возьмёт сервер (аудит 12.2026, п. 136). */
import { afterEach, expect, it, vi } from 'vitest';
import { useMarketStore } from './marketStore';
import { setSaveUser } from './saveRevision';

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
