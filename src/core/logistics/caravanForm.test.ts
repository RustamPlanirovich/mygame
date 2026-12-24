/** Форма каравана подставляет получателя и прошлый рейс (bigplan 73). */
import { describe, expect, it } from 'vitest';
import type { CaravanTrip } from '../gameTypes';
import { D } from '../math/format';
import { BASE_ID, defaultDestination, repeatOffer } from './caravanForm';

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
