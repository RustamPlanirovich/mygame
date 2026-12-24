/** Решения Старшей смены: взносы, усиления, приветствия, места (docs/CHARACTERS_PLAN.md, этап 4). База — в guild-integration.test.js. */
import { afterEach, describe, expect, it } from 'vitest';
import { setServerTuning } from '../game-params.js';
import { BOOST_KINDS } from '../guild-boosts.js';
import { checkReply } from '../ai-character.js';
import { guildFacts, initialShift, nextBoost, planShift, shiftMemory } from './guild.js';
import { stationFacts } from './index.js';
import { BOOSTS, FOREMAN, phrase } from './roster.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 24, 12);

const CREW = [FOREMAN, 'supplier', 'smelter', 'lender'].map((id, i) => ({ id, playerId: 100 + i }));
const PRICES = { production: 100_000, research: 100_000, fee: 50_000 };
const player = (id, patch = {}) => ({ id, name: `p${id}`, joinedAt: NOW - DAY, seenAt: NOW - HOUR, gave: 0, ...patch });
const bought = (kind, ago, patch = {}) => ({ kind, strength: 2, boughtAt: NOW - ago, endsAt: NOW - ago + DAY, ...patch });
const input = (patch = {}) => ({
  treasury: 0, seats: 10, slots: 1, prices: PRICES, active: 1, boosts: [], characters: CREW, players: [player(1)],
  daily: 25_000, absentDays: 30, now: NOW, ...patch,
});
const plan = (patch, state = {}) => planShift({ ...initialShift(NOW), ...state }, input(patch));
const given = (p) => p.gifts.reduce((sum, g) => sum + g.amount, 0);

afterEach(() => setServerTuning(null));

describe('на что копят', () => {
  it('сначала то, чего не покупали ни разу, потом то, что покупали раньше всех; просьба важнее', () => {
    expect(nextBoost(null, input())).toEqual({ kind: 'production', price: 100_000 });
    expect(nextBoost(null, input({ boosts: [bought('production', DAY)] })).kind).toBe('research');
    const all = [bought('production', DAY), bought('research', 3 * DAY), bought('fee', 2 * DAY)];
    expect(nextBoost(null, input({ boosts: all })).kind).toBe('research');
    expect(nextBoost('fee', input({ boosts: all }))).toEqual({ kind: 'fee', price: 50_000 });
  });

  it('последняя просьба заменяет прежнюю и запоминается, если денег не хватило', () => {
    const { state, buy } = plan({ treasury: 10_000, want: 'fee' }, { goal: 'research' });
    expect([state.goal, buy]).toEqual(['fee', null]);
    expect(plan({ now: NOW + HOUR }, state).state.goal).toBe('fee');
  });

  it('просят то, что уже действует, — чужая цель остаётся', () => {
    const boosts = [bought('production', HOUR)];
    expect(plan({ boosts, want: 'production' }, { goal: 'fee' }).state.goal).toBe('fee');
    expect(plan({ boosts, want: 'production' }).state.goal).toBeNull();
    expect(plan({ boosts, want: 'research' }, { goal: 'fee' }).state.goal).toBe('research');
    // Кончилось — просить снова можно.
    expect(plan({ boosts: [bought('production', DAY)], want: 'production' }, { goal: 'fee' }).state.goal).toBe('production');
  });

  it('усиления выключены — ни взносов, ни покупки', () => {
    const p = plan({ prices: null, treasury: 1e9 });
    expect([p.gifts, p.buy]).toEqual([[], null]);
  });
});

describe('взносы', () => {
  it('поровну, по целому кредиту, и не чаще раза в сутки', () => {
    const first = plan();
    expect(first.gifts).toEqual(CREW.map(({ playerId }) => ({ playerId, amount: 6250 })));
    expect(plan({ now: NOW + DAY - MIN, treasury: 25_000 }, first.state).gifts).toEqual([]);
    expect(given(plan({ now: NOW + DAY, treasury: 25_000 }, first.state))).toBe(25_000);
  });

  it('пропущенное время не догоняют: после месяца простоя — обычный взнос', () => {
    expect(given(plan({ now: NOW + 30 * DAY }, plan().state))).toBe(25_000);
  });

  it('не больше недостающего, с точностью казны', () => {
    const p = plan({ treasury: 99_999.123456, active: 0 });
    expect(p.gifts).toEqual([{ playerId: 100, amount: 0.876544 }]);
    expect(given(plan({ treasury: 90_000 }))).toBe(10_000);
    expect(plan({ treasury: 100_000 }).gifts).toEqual([]);
    expect(plan({ treasury: 1e30 }).gifts).toEqual([]);
  });

  it('состав за день сменился — общий предел прежний', () => {
    const alone = plan({ characters: CREW.slice(0, 1) });
    expect(given(alone)).toBe(25_000);
    expect(plan({ now: NOW + HOUR, treasury: 25_000 }, alone.state).gifts).toEqual([]);
    // Вчетвером внесли по четверти, трое ушли: оставшаяся не вносит за всех второй раз.
    const crew = plan();
    expect(plan({ now: NOW + HOUR, treasury: 25_000, characters: CREW.slice(0, 1) }, crew.state).gifts).toEqual([]);
  });

  it('предел — ноль: не вносят, а купить на взносы игроков можно', () => {
    const p = plan({ daily: 0, treasury: 100_000 });
    expect([p.gifts, p.buy?.kind]).toEqual([[], 'production']);
    expect(plan({ daily: 0 }).gifts).toEqual([]);
  });

  it('30 дней: за любые сутки не больше предела, а усиления всё равно покупаются', () => {
    let state = initialShift(NOW);
    let treasury = 0;
    let boosts = [];
    const gifts = [];
    const kinds = [];
    for (let now = NOW; now < NOW + 30 * DAY; now += 5 * MIN) {
      // Торговцев включают и выключают посреди дня.
      const characters = CREW.slice(0, 1 + (Math.floor((now - NOW) / (7 * HOUR)) % 4));
      const p = planShift(state, input({ now, treasury, boosts, characters }));
      state = p.state;
      for (const g of p.gifts) gifts.push({ at: now, amount: g.amount });
      treasury += given(p);
      if (p.gifts.length > 0) expect(treasury).toBeLessThanOrEqual(100_000);
      if (p.buy) {
        treasury -= p.buy.price;
        state.goal = null;
        kinds.push(p.buy.kind);
        boosts = [...boosts.filter((b) => b.kind !== p.buy.kind), { kind: p.buy.kind, strength: 2, boughtAt: now, endsAt: now + DAY }];
      }
    }
    for (const { at } of gifts) {
      const day = gifts.filter((g) => g.at > at - DAY && g.at <= at).reduce((sum, g) => sum + g.amount, 0);
      expect(day).toBeLessThanOrEqual(25_000);
    }
    expect(kinds.length).toBeGreaterThan(6);
    expect(kinds.slice(0, 4)).toEqual(['production', 'research', 'fee', 'production']);
  });
});

describe('покупка', () => {
  it('хватает казны, есть место и активный игрок', () => {
    expect(plan({ treasury: 100_000 }).buy).toEqual({ kind: 'production', price: 100_000 });
    // Последний взнос добрал до цены — включает в этот же шаг.
    expect(plan({ treasury: 90_000 }).buy?.kind).toBe('production');
  });

  it('без активного живого не покупает, но копит', () => {
    const p = plan({ treasury: 90_000, active: 0 });
    expect([given(p), p.buy]).toEqual([10_000, null]);
  });

  it('действующее не продлевает и слотов сверх уровня не занимает', () => {
    const boosts = [bought('production', HOUR)];
    expect(plan({ treasury: 1e6, boosts }).buy).toBeNull();
    expect(plan({ treasury: 1e6, boosts, slots: 2 }).buy?.kind).toBe('research');
    expect(plan({ treasury: 1e6, boosts, slots: 2 }, { goal: 'production' }).buy).toBeNull();
    expect(plan({ treasury: 1e6, boosts: [bought('production', DAY)] }).buy?.kind).toBe('research');
  });
});

describe('приветствия', () => {
  it('до трёх имён сразу, следующие — через час, каждого один раз', () => {
    const players = [1, 2, 3, 4, 5].map((id) => player(id));
    const first = plan({ players });
    expect(first.welcome).toEqual(['p1', 'p2', 'p3']);
    expect(plan({ players, now: NOW + 59 * MIN }, first.state).welcome).toEqual([]);
    const second = plan({ players, now: NOW + HOUR }, first.state);
    expect(second.welcome).toEqual(['p4', 'p5']);
    expect(plan({ players, now: NOW + 9 * HOUR }, second.state).welcome).toEqual([]);
  });

  it('вышел и вернулся — уже знакомы', () => {
    const { state } = plan();
    expect(plan({ now: NOW + DAY, players: [player(1, { joinedAt: NOW + 23 * HOUR })] }, state).welcome).toEqual([]);
  });
});

describe('места', () => {
  const absent = (id, days, patch) => player(id, { joinedAt: NOW - 90 * DAY, seenAt: NOW - days * DAY, ...patch });

  it('исключает одного, кого нет дольше всех, и только когда мест нет', () => {
    const players = [absent(1, 31), absent(2, 50), absent(3, 29)];
    expect(plan({ players, seats: 3 }).kick).toBe(2);
    expect(plan({ players, seats: 4 }).kick).toBeNull();
    expect(plan({ players, seats: 3, absentDays: 0 }).kick).toBeNull();
    expect(plan({ players: [absent(3, 29)], seats: 1 }).kick).toBeNull();
  });

  it('кто вносил в казну, уступает место последним', () => {
    const players = [absent(1, 90, { gave: 0.5 }), absent(2, 40), absent(3, 60, { gave: 5000 }), absent(4, 31)];
    expect(plan({ players, seats: 4 }).kick).toBe(2);
    expect(plan({ players: players.filter((p) => p.gave > 0), seats: 2 }).kick).toBe(1);
  });

  it('ни разу не замеченного считает от вступления', () => {
    expect(plan({ players: [absent(1, 0, { seenAt: null })], seats: 1 }).kick).toBe(1);
    expect(plan({ players: [player(1, { seenAt: null })], seats: 1 }).kick).toBeNull();
  });
});

describe('приглашение', () => {
  it('раз в сутки с того, как сказано, и пока есть места', () => {
    const { state } = plan();
    expect(state.news).toEqual({ kind: 'invite', at: NOW });
    // Очередь до неё не дошла — новость не стареет.
    const later = plan({ now: NOW + 5 * HOUR }, state).state;
    expect(later.news.at).toBe(NOW + 5 * HOUR);
    const said = { ...later, news: null, saidAt: NOW + 5 * HOUR };
    expect(plan({ now: NOW + 28 * HOUR }, said).state.news).toBeNull();
    expect(plan({ now: NOW + 29 * HOUR }, said).state.news.kind).toBe('invite');
    expect(plan({ seats: 1 }, { news: { kind: 'invite', at: NOW - HOUR } }).state.news).toBeNull();
  });
});

it('решение не меняет прежнее состояние, а память переживает удаление', () => {
  const before = initialShift(NOW);
  const copy = structuredClone(before);
  const { state } = planShift(before, input());
  expect(before).toEqual(copy);
  const back = { ...initialShift(NOW + HOUR), ...JSON.parse(JSON.stringify(shiftMemory({ ...state, saidAt: NOW, goal: 'fee' }))) };
  const again = planShift(back, input({ now: NOW + HOUR }));
  expect([again.gifts, again.welcome, again.state.news, back.goal]).toEqual([[], [], undefined, null]);
});

describe('слова', () => {
  it('усиления названы теми же ключами, что на сервере', () => {
    expect(Object.keys(BOOSTS)).toEqual(BOOST_KINDS);
  });

  it('в готовых фразах все поля подставлены, и точки не двоятся', () => {
    const fields = {
      invite: { guild: 'Третья смена', tag: 'SM', seats: 9 },
      welcome: { names: 'ann, bob и carl' },
      boost: { title: 'Торговая сеть', gives: BOOSTS.fee.gives(0.5), hours: 24, price: 50_000 },
    };
    for (const [kind, values] of Object.entries(fields)) {
      const texts = new Set(Array.from({ length: 12 }, (_, i) => phrase(FOREMAN, kind, values, i / 12)));
      expect(texts.size).toBeGreaterThanOrEqual(2);
      for (const text of texts) {
        expect(text).not.toMatch(/undefined|[{}]|\.\./);
        // Действующее усиление вступившего не касается, и об этом он узнаёт сразу, а не по нулям в панели.
        if (kind === 'welcome') expect(text).toMatch(/следующее усиление/i);
        for (const value of kind === 'invite' ? ['Третья смена', 'SM', '9'] : kind === 'welcome' ? ['ann, bob и carl'] : ['Торговая сеть', '0,5 п. п.', '24 ч']) {
          expect(text).toContain(value);
        }
      }
    }
  });

  it('объявление о покупке всегда называет усиление: по нему чат узнаёт, что просьбе уже ответили', () => {
    for (const { title, gives } of Object.values(BOOSTS)) {
      for (let i = 0; i < 12; i += 1) {
        expect(phrase(FOREMAN, 'boost', { title, gives: gives(2), hours: 24, price: 50_000 }, i / 12)).toContain(`«${title}»`);
      }
    }
  });

  const guild = {
    id: 'g', name: 'Третья смена', tag: 'SM', level: 1, players: 3, active: 2, seats: 10, characters: 4, treasury: 62_500.5,
    next: { kind: 'research', price: 150_000 }, boosts: [{ kind: 'production', strength: 4, endsAt: NOW + 13 * HOUR }],
  };

  it('в фактах есть каждое число, которое можно назвать', () => {
    const facts = stationFacts(FOREMAN, { guild }, NOW).replaceAll('\u00a0', ' ');
    for (const part of ['«Третья смена» [SM]', 'уровень — 1', '7 из 14', 'Вступивших станций — 3', 'заходили 2', 'Свободных мест: 7',
      'В казне 62 500 ₡', '«Общая смена» (выпуск зданий выше на 4%), ещё 13 ч', '«Общий архив» (исследования быстрее на 6%)',
      'цена 150 000 ₡', 'Не хватает 87 500 ₡', 'не больше 25 000 ₡ в сутки']) expect(facts).toContain(part);
    // Кто из участников персонаж, игроку знать неоткуда — в том числе от неё самой.
    expect(facts).not.toMatch(/персонаж|(?<![а-яё])(жив(ой|ых|ые)|ии)(?![а-яё])|нейросет/i);
    const known = new Set([...facts.matchAll(/[а-яёa-z]+/gi)].map(([w]) => w.toLowerCase()));
    expect(checkReply('Свободных мест 7, до следующего усиления не хватает 87 500 ₡.', { source: facts, known, offers: facts })).toBeNull();
    expect(checkReply('Свободных мест 8.', { source: facts, known, offers: facts })).toMatch(/нет в знаниях/);
  });

  it('когда включится — по делу: мест для усиления нет, некому, выключено, гильдии нет', () => {
    const say = (patch) => {
      const facts = guildFacts({ ...guild, treasury: 200_000, ...patch }, NOW);
      expect(facts).not.toMatch(/включ(ишь|у)(?![а-яё])/i);
      return facts;
    };
    expect(say()).toContain('когда кончится действующее');
    expect(say({ boosts: [] })).toContain('в ближайшие минуты');
    expect(say({ boosts: [], active: 0 })).toContain('как только в гильдии будет станция');
    expect(say({ next: null })).toContain('отключены');
    expect(guildFacts(null, NOW)).toBe('Гильдии у тебя сейчас нет.');
    expect(stationFacts(FOREMAN, null)).toBe('');
  });
});
