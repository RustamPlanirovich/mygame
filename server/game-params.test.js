/** Параметры «Редактора игры», которые читает сервер (аудит 12.2026, пп. 136 и 204). */
import { afterEach, describe, expect, it } from 'vitest';
import { listServerParams, setServerTuning } from './game-params.js';
import { GUILD_FEE } from './guild-bonuses.js';
import './contact-character.js';
import './daily.js';
import './characters/chat.js';
import { VIP_PRICE_TOLERANCE } from './market-vip.js';
import '../src/core/constants/characterParams.ts';
import '../src/core/constants/exchangeParams.ts';
import '../src/core/constants/playerParams.ts';
import { listTuningParams } from '../src/core/tuning/tuning.ts';
import { MARKET_CONSTANTS } from '../src/core/gameTypes.market.ts';

afterEach(() => setServerTuning(null));

it('сервер и редактор знают одни и те же ключи, границы и значения', () => {
  const inEditor = new Map(listTuningParams().map((p) => [p.key, p]));
  const server = listServerParams();
  expect(server.length).toBeGreaterThanOrEqual(3);
  for (const { key, default: value, min, max } of server) {
    expect(inEditor.get(key), key).toMatchObject({ default: value, min, max });
  }
  const own = [...inEditor.values()].filter((p) => ['Общая биржа', 'Персонажи сети', 'Игроки'].includes(p.group)).map((p) => p.key);
  expect(own.sort()).toEqual(server.map((p) => p.key).sort());
});

it('лестница комиссий в форме ордера та же, что у сервера', () => {
  expect(MARKET_CONSTANTS).toMatchObject({
    BASE_FEE_PERCENT: GUILD_FEE.BASE_PERCENT, VIP_FEE_PERCENT: GUILD_FEE.VIP_PERCENT, VIP_VOLUME_THRESHOLD: GUILD_FEE.VIP_VOLUME,
  });
});

describe('правка из редактора', () => {
  it('действует, прижимается к границам, снимается', () => {
    const cases = [[{}, 50], [{ 'market.vip_price_tolerance': 10 }, 10], [{ 'market.vip_price_tolerance': 1e9 }, 1000], [{ 'market.vip_price_tolerance': 0 }, 1]];
    for (const [tuning, value] of cases) {
      setServerTuning(tuning);
      expect(VIP_PRICE_TOLERANCE.get()).toBe(value);
    }
  });

  it('негодная таблица — значения по умолчанию', () => {
    for (const tuning of [null, undefined, 'x', { 'market.vip_price_tolerance': '10' }, { 'market.vip_price_tolerance': NaN }]) {
      setServerTuning(tuning);
      expect(VIP_PRICE_TOLERANCE.get()).toBe(50);
    }
  });
});
