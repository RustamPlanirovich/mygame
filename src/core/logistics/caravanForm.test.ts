/** Форма каравана подставляет получателя и прошлый рейс (bigplan 73). */
import { describe, expect, it } from 'vitest';
import type { CaravanTrip, ResourceType, SpacePlatform } from '../gameTypes';
import { D } from '../math/format';
import { BASE_ID, defaultDestination, draftCargo, firstCargoRows, rememberTrip, repeatOffer, takesStationFuel } from './caravanForm';

const one = [{ id: 'p1', name: 'Платформа 1' }];
const two = [...one, { id: 'p2', name: 'Платформа 2' }];
const trip = (over: Partial<CaravanTrip> = {}): CaravanTrip => ({ fromId: BASE_ID, toId: 'p2', cargo: { gasoline: D(300) }, ...over });

describe('получатель по умолчанию', () => {
  it('единственная платформа, платформа на экране, прошлый рейс — в этом порядке', () => {
    expect(defaultDestination(BASE_ID, { platforms: one })).toBe('p1');
    expect(defaultDestination(BASE_ID, { platforms: two, activePlatformId: 'p1', lastTrip: trip() })).toBe('p1');
    expect(defaultDestination(BASE_ID, { platforms: two, lastTrip: trip() })).toBe('p2');
  });

  it('не угадывает, когда угадать нечем, и не ведёт на погибшую', () => {
    expect(defaultDestination(BASE_ID, { platforms: two })).toBe('');
    expect(defaultDestination(BASE_ID, { platforms: two, lastTrip: trip({ toId: 'dead' }) })).toBe('');
    // Прошлый рейс вёз на базу: с базы на базу не отправишь.
    expect(defaultDestination(BASE_ID, { platforms: two, lastTrip: trip({ fromId: 'p1', toId: BASE_ID }) })).toBe('');
  });

  it('с платформы — домой', () => {
    expect(defaultDestination('p1', { platforms: two, lastTrip: trip() })).toBe(BASE_ID);
  });
});

describe('«Повторить»', () => {
  it('называет груз и маршрут, а в поля отдаёт точные числа', () => {
    const offer = repeatOffer({ platforms: two, lastTrip: trip({ cargo: { gasoline: D('1234.5'), steel: D(7), ore: D(1), ice: D(0) } }) })!;
    expect(offer).toMatchObject({ fromId: BASE_ID, toId: 'p2', input: { gasoline: '1234.5', steel: '7', ore: '1' } });
    expect(offer.label).toContain('Бензин 1.23K, Сталь 7');
    expect(offer.label).toContain('и ещё 1');
    expect(offer.label).toContain('Платформа 2');
  });

  it('нет рейса, груза или одного из концов — нет и кнопки', () => {
    expect(repeatOffer({ platforms: two })).toBeNull();
    expect(repeatOffer({ platforms: two, lastTrip: trip({ cargo: {} }) })).toBeNull();
    expect(repeatOffer({ platforms: one, lastTrip: trip() })).toBeNull();
  });
});

const stock = (amounts: Partial<Record<ResourceType, [number, number]>>) =>
  Object.fromEntries(Object.entries(amounts).map(([r, [amount, max]]) => [r, { amount: D(amount), max: D(max), production: D(0) }]));

describe('рейс на каждого получателя (bigplan 77)', () => {
  it('свёз груз домой — рейс на платформу не забыт', () => {
    const home = trip({ fromId: 'p2', toId: BASE_ID, cargo: { gasoline: D(73) } });
    const memory = rememberTrip(rememberTrip(rememberTrip({}, trip({ toId: 'p1' })), trip()), home);
    expect(memory.lastTrip).toEqual(home);
    expect(memory.olderTrips?.map((t) => t.toId)).toEqual(['p2', 'p1']);
    expect(repeatOffer({ platforms: two, ...memory }, 'p2')).toMatchObject({ fromId: BASE_ID, toId: 'p2', input: { gasoline: '300' } });
    expect(repeatOffer({ platforms: two, ...memory }, BASE_ID)).toMatchObject({ fromId: 'p2', toId: BASE_ID });
    // Второй рейс туда же заменяет первый, а не копится.
    expect(rememberTrip(memory, trip({ cargo: { ore: D(5) } })).olderTrips).toHaveLength(2);
  });

  it('везти нечего — сказано, чего и где нет', () => {
    const state = { platforms: two, lastTrip: trip({ fromId: 'p2', toId: BASE_ID }) };
    expect(repeatOffer(state, '', () => stock({ gasoline: [0, 300] }))!.reason).toContain('Платформа 2» нет: Бензин');
    expect(repeatOffer(state, '', () => stock({ gasoline: [5, 300] }))!.reason).toBeNull();
  });
});

describe('форма, заполненная ссылкой (bigplan 77)', () => {
  const wanted: ResourceType[] = ['gasoline', 'steel'];

  it('сколько есть, сколько влезет и сколько увезёт караван — целыми', () => {
    const draft = draftCargo({
      wanted,
      stock: stock({ gasoline: [900.7, 1000], steel: [900, 1000] }),
      destStock: stock({ gasoline: [10.4, 300], steel: [0, 1000] }),
      incoming: { gasoline: D(100) },
      capacity: D(500),
    });
    expect(draft).toEqual({ gasoline: '189', steel: '311' });
  });

  it('чего нет или что не влезет, в форму не попадает', () => {
    const draft = draftCargo({
      wanted,
      stock: stock({ gasoline: [0.5, 1000], steel: [900, 1000] }),
      destStock: stock({ gasoline: [0, 300], steel: [1000, 1000] }),
      incoming: {},
      capacity: D(500),
    });
    expect(draft).toEqual({});
  });

  it('груз, который оставит станции без топлива, назван', () => {
    const platform = { resources: stock({ gasoline: [300, 300], oil: [300, 300] }), status: { fuel: [{ resource: 'gasoline' }] } } as unknown as SpacePlatform;
    expect(takesStationFuel(platform, [['gasoline', D(300)], ['oil', D(300)]])).toEqual(['gasoline']);
    expect(takesStationFuel(platform, [['gasoline', D(100)]])).toEqual([]);
  });

  it('на телефоне первыми — нужное, набранное и пять самых полных складов', () => {
    const goods = ['ore', 'ice', 'carbon', 'steel', 'glass', 'oil', 'sand', 'plastic'] as ResourceType[];
    // Чем дальше в списке, тем полнее склад.
    const full = stock(Object.fromEntries(goods.map((id, i) => [id, [i * 10, 100]])) as Parameters<typeof stock>[0]);
    const first = firstCargoRows(goods, { stock: full, keep: (id) => id === 'ore' });
    expect([...first]).toEqual(['ore', 'plastic', 'sand', 'oil', 'glass', 'steel']);
    expect(firstCargoRows(goods.slice(0, 3), { stock: full, keep: () => false }).size).toBe(3);
  });
});
