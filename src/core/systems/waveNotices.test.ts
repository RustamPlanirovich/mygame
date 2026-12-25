/** Тревога о волне — только когда оборона не держит, и слова сходятся с числами (bigplan 73). */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { computePlatformThreat } from './platformDefense';
import type { NextWave } from './waveForecast';
import { baseWaveNotice, firstWaveNotice, platformWaveNotice, spokenTime } from './waveNotices';

describe('первая оборона готова', () => {
  it('первый забег: волна учебная, и сказано, во сколько раз она меньше', () => {
    const { title, message } = firstWaveNotice({ turrets: 1, seconds: 120, share: 0.25 });
    expect(title).toBe('Турель готова');
    expect(message).toContain('Учебная волна через 2 минуты, врагов в 4 раза меньше обычного');
  });

  it('дальше послаблений нет — и не обещаны; щит назван щитом', () => {
    const { title, message } = firstWaveNotice({ turrets: 0, seconds: 90, share: 1 });
    expect(title).toBe('Щит готов');
    expect(message).toContain('Первая волна через 90 секунд, сразу в полном составе');
    expect(message).not.toMatch(/чебная|меньше/);
  });

  it('время склоняется', () => {
    expect([60, 120, 300, 61, 1].map(spokenTime)).toEqual(['1 минуту', '2 минуты', '5 минут', '61 секунду', '1 секунду']);
  });
});

describe('волна у базы', () => {
  const forecast = (over: Partial<NextWave>): NextWave => ({
    chapter: 2, threat: 3, power: 1.2, share: 1, armed: true,
    hullLost: 78.4, verdict: 'breaks', ...over,
  });
  const base = { turrets: 1, shields: 0, fleetLine: '' };

  it('оборона держит — тишина; мирная карта — тоже', () => {
    expect(baseWaveNotice(forecast({ verdict: 'holds' }), base)).toBeNull();
    expect(baseWaveNotice(null, base)).toBeNull();
  });

  it('не держит — тревога называет потерю', () => {
    const notice = baseWaveNotice(forecast({}), base)!;
    expect(notice.type).toBe('attack');
    expect(notice.message).toContain('корпус потеряет около 79');
    expect(notice.message).toContain('Сейчас турелей 1, щитов 0.');
    // «Впритык» — не поражение: заголовок не спорит ни с шапкой, ни со своим же текстом (bigplan 77).
    expect(notice.title).toContain('не удержит');
    expect(baseWaveNotice(forecast({ verdict: 'leaks', hullLost: 12 }), base)!.title).toContain('впритык');
  });

  it('пустая база: сказано, что поставить; корабли — уже оборона', () => {
    const bare = { turrets: 0, shields: 0, fleetLine: '' };
    expect(baseWaveNotice(forecast({ armed: false }), bare)!.title).toContain('без обороны');
    expect(baseWaveNotice(forecast({}), { ...bare, fleetLine: 'Кораблей у базы: 2.' })!.title).not.toContain('без обороны');
  });
});

describe('волна у платформы', () => {
  const threat = (defenseDps: number) =>
    computePlatformThreat({
      hp: D(1000), maxHp: D(1000), armor: D(0), shieldHp: D(0), now: 0,
      enemies: [{ hp: D(100), dps: D(20) }], defenseDps: D(defenseDps),
    });
  const about = { name: 'Альфа', count: 1, boss: false, turrets: 2, fleetOpen: true, fuelOut: [] };

  it('оборона успевает — тишина, а о боссе сказано спокойно', () => {
    expect(platformWaveNotice(threat(50), about)).toBeNull();
    expect(platformWaveNotice(threat(50), { ...about, boss: true })).toMatchObject({ type: 'info' });
  });

  it('не успевает — срок до разрушения и что делать; «1 враг», а не «1 врагов»', () => {
    const notice = platformWaveNotice(threat(1), about)!;
    expect(notice.type).toBe('attack');
    expect(notice.message).toBe('1 враг у платформы «Альфа». До разрушения около 50 с. Добавьте турели или отправьте корабли.');
    expect(platformWaveNotice(threat(1), { ...about, count: 3 })!.message).toMatch(/^3 врага у/);
  });

  it('стрелять некому — причина своя: нет турелей или нет энергии', () => {
    expect(platformWaveNotice(threat(0), about)!.message).toContain('Турели без энергии');
    expect(platformWaveNotice(threat(0), { ...about, turrets: 0 })!.message).toContain('Стрелять нечем');
  });

  it('флот ещё закрыт — о кораблях ни слова; станция без топлива — совет о топливе, а не о второй станции (bigplan 77)', () => {
    const fuelOut = [{ resource: 'gasoline' as const, share: 0, left: 0, grace: false }];
    for (const dps of [0, 1]) for (const turrets of [0, 2]) {
      expect(platformWaveNotice(threat(dps), { ...about, turrets, fleetOpen: false })!.message).not.toContain('корабли');
    }
    const dry = platformWaveNotice(threat(0), { ...about, fuelOut })!.message;
    expect(dry).toContain('Привезите бензин');
    expect(dry).not.toContain('поставьте на платформе электростанцию');
  });
});
