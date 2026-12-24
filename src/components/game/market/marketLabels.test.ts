import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MARKET_BASE_PRICES_BY_RESOURCE, TRADEABLE_RESOURCES as CORE_TRADEABLE } from '../../../core/constants/market';
import { RESOURCE_LABEL } from '../../../core/constants/labels';
import { RESOURCE_NAMES, TRADEABLE_RESOURCES, vaultAmountText, vaultResourceName } from './resourceLabels';
import { ledgerReasonLabel } from './ledgerReasons';
import { myTradeFee } from './tradeFee';

const read = (path: string) => readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8');

describe('Список торгуемых ресурсов один на всю игру (аудит 12.2026, п. 108)', () => {
  it('совпадает с тем, что принимает сервер', () => {
    const source = read('server/market-sim/universe.js');
    const block = /RESOURCE_UNIVERSE\s*=\s*(?:Object\.freeze\()?\[([\s\S]*?)\]/.exec(source)?.[1] ?? '';
    const server = [...block.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
    expect(server.length).toBeGreaterThan(40);
    expect([...CORE_TRADEABLE].sort()).toEqual([...server].sort());
    expect(TRADEABLE_RESOURCES).toBe(CORE_TRADEABLE);
  });

  it('у каждого есть базовая цена, повторов нет', () => {
    expect(CORE_TRADEABLE.filter((id) => !MARKET_BASE_PRICES_BY_RESOURCE[id])).toEqual([]);
    expect(new Set(CORE_TRADEABLE).size).toBe(CORE_TRADEABLE.length);
  });
});

describe('Подписи биржи (аудит 12.2026, п. 188)', () => {
  it('ресурс называется так же, как во всей остальной игре', () => {
    for (const id of TRADEABLE_RESOURCES) {
      expect([id, RESOURCE_NAMES[id]]).toEqual([id, RESOURCE_LABEL[id]]);
      expect(vaultResourceName(id)).toBe(RESOURCE_LABEL[id]);
    }
    expect(vaultResourceName('__credits__')).toBe('Кредиты');
  });

  it('сообщение о переводе называет сумму так, как её принял сейф (bigplan 73)', () => {
    expect(vaultAmountText('__credits__', '100')).toBe('Кредиты, 100 ₡');
    expect(vaultAmountText('steel', ' 40,0 ')).toBe(`${RESOURCE_LABEL.steel}, 40`);
  });

  it('у каждой причины, которую пишет сервер, есть русская подпись', () => {
    // Обходим весь сервер, а не список файлов: взнос в казну пишет guilds.js, в списке его не было, и в журнале
    // стояла «Прочая операция» (bigplan 73).
    const files = (readdirSync(new URL('../../../../server', import.meta.url), { recursive: true }) as string[])
      .filter((file) => file.endsWith('.js') && !file.endsWith('.test.js'))
      // Сейфы персонажей и гильдии торговцев игрок не видит.
      .filter((file) => !/^(characters|trading-guild)/.test(file));
    const reasons = new Set<string>();
    for (const file of files) {
      const source = read(`server/${file}`);
      for (const m of source.matchAll(/vault(?:Credit|Debit|Lock|Unlock|SpendLocked)\)?\([^;]*?'([a-z][a-z0-9_]{3,})'/g)) reasons.add(m[1]);
      // `reason:` значит разное; причина журнала — только там, где рядом сам сейф.
      if (/moveVault|market_vault_ledger/.test(source)) {
        for (const m of source.matchAll(/reason: '([a-z0-9_]+)'/g)) reasons.add(m[1]);
      }
    }
    // Страховка от «пустого» прохода: поиск обязан находить известные причины обоих модулей.
    expect([...reasons]).toEqual(expect.arrayContaining(['deposit', 'p2p_principal_in', 'p2p_payment_out', 'account_closed', 'guild_treasury_deposit']));
    expect(reasons.size).toBeGreaterThan(20);
    expect([...reasons].filter((r) => ledgerReasonLabel(r) === ledgerReasonLabel('нет такой'))).toEqual([]);
  });

  it('незнакомая причина не показывает игроку код', () => {
    expect(ledgerReasonLabel('some_new_code')).toBe('Прочая операция');
    expect(ledgerReasonLabel('constructor')).toBe('Прочая операция');
  });
});

describe('Комиссия в истории сделок — только своя (аудит 12.2026, п. 194)', () => {
  const trade = { buyerId: '1', sellerId: '2', totalAmount: '1000', fee: '30', buyerFee: '20', sellerFee: '10', executedAt: 5 };

  it('покупателю — его доля, продавцу — его, постороннему — ничего', () => {
    expect(myTradeFee(trade, '1')).toBe(20);
    expect(myTradeFee(trade, '2')).toBe(10);
    expect(myTradeFee(trade, '3')).toBe(0);
  });

  it('ответ без разбивки делит комиссию пополам, а не показывает её целиком', () => {
    expect(myTradeFee({ ...trade, buyerFee: undefined, sellerFee: undefined }, '1')).toBe(15);
  });
});
