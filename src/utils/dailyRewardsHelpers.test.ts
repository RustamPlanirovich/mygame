import { afterEach, describe, expect, it } from 'vitest';
import type { DailyLoginState, TimeBasedRewardsState } from '../core/gameTypes';
import { setTuningOverrides } from '../core/tuning/tuning';
import {
  canClaimDailyReward,
  checkStreakContinuity,
  claimDailyReward,
  collectContainer,
  generateDailyRewardsCalendar,
  sumRewards,
  untilNextDay,
  updateDailyLogin,
  updateTimeBasedRewards,
} from './dailyRewardsHelpers';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const START = Date.UTC(2026, 11, 1, 12);

const freshLogin = (): DailyLoginState => ({
  currentStreak: 0,
  longestStreak: 0,
  lastLoginDate: '',
  totalLogins: 0,
  rewards: generateDailyRewardsCalendar(),
  currentDay: 1,
});

describe('ежедневная награда (аудит 12.2026, п. 46)', () => {
  it('три недели подряд награда дня есть каждый день', () => {
    let s = freshLogin();
    for (let i = 0; i < 21; i++) {
      s = updateDailyLogin(s, START + i * DAY);
      expect(s.currentDay, `вход ${i + 1}`).toBe((i % 7) + 1);
      expect(canClaimDailyReward(s, s.currentDay), `вход ${i + 1}`).toBe(true);
      s = claimDailyReward(s, s.currentDay);
      expect(canClaimDailyReward(s, s.currentDay)).toBe(false);
    }
    expect(s.currentStreak).toBe(21);
  });

  // Такой сейв уже лежит у игроков: второй круг начат, отметки первого не сняты.
  it('сейв, застрявший со всеми семью отметками, лечится со следующего дня', () => {
    const stuck: DailyLoginState = {
      ...freshLogin(),
      rewards: generateDailyRewardsCalendar().map((r) => ({ ...r, claimed: true })),
      lastLoginDate: '2026-12-01',
      currentStreak: 10,
      currentDay: 3,
    };
    const next = updateDailyLogin(stuck, START + DAY);
    expect(next.currentDay).toBe(4);
    expect(next.rewards.map((r) => r.claimed)).toEqual([true, true, true, false, false, false, false]);
  });

  it('обрыв серии начинает календарь заново и не портит прежнее состояние', () => {
    const before = claimDailyReward(updateDailyLogin(freshLogin(), START), 1);
    const after = updateDailyLogin(before, START + 3 * DAY);
    expect(after.currentDay).toBe(1);
    expect(after.currentStreak).toBe(1);
    expect(canClaimDailyReward(after, 1)).toBe(true);
    expect(before.rewards[0].claimed).toBe(true);
  });

  it('правка награды в редакторе доходит с началом нового круга', () => {
    const last: DailyLoginState = { ...freshLogin(), lastLoginDate: '2026-12-01', currentStreak: 7, currentDay: 7 };
    setTuningOverrides({ 'rewards.daily.day1.credits': 777 });
    const next = updateDailyLogin(last, START + DAY);
    setTuningOverrides({});
    expect(next.currentDay).toBe(1);
    expect(next.rewards[0].rewards.credits?.toNumber()).toBe(777);
  });

  it('в тот же день меняется только отметка о заходе, и то раз в пять минут: таймер никого не перерисовывает', () => {
    const s = updateDailyLogin(freshLogin(), START);
    expect(updateDailyLogin(s, START + 60_000)).toBe(s);
    expect(updateDailyLogin(s, START + HOUR)).toEqual({ ...s, lastSeenAt: START + HOUR });
  });
});

describe('серия входов и перевод часов (аудит 12.2026, п. 47)', () => {
  const tz = process.env.TZ;
  afterEach(() => {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  });

  it('ночь перевода часов серию не рвёт', () => {
    process.env.TZ = 'Europe/Berlin';
    // Пояс действительно применился, иначе проверка ничего не проверяет.
    expect(new Date(Date.UTC(2026, 2, 29, 23, 30)).getHours()).toBe(1);
    // Сейв без отметки о заходе: дата и двое суток сверх неё.
    expect(checkStreakContinuity({ lastLoginDate: '2026-03-28' }, Date.UTC(2026, 2, 29, 23, 30))).toBe(true);
    expect(checkStreakContinuity({ lastLoginDate: '2026-03-26' }, Date.UTC(2026, 2, 29, 23, 30))).toBe(false);
  });
});

describe('серия — двое суток от захода, а не два числа календаря (bigplan 77)', () => {
  /** Местное время игрока в UTC+7. */
  const local = (day: number, hour: number) => Date.UTC(2026, 11, day, hour - 7);

  it('25-го в шесть утра и 26-го в восемь — для Гринвича 24-е и 26-е, а игрок был каждый день', () => {
    const first = updateDailyLogin(freshLogin(), local(25, 6));
    const second = updateDailyLogin(first, local(26, 8));
    expect([first.lastLoginDate, second.lastLoginDate]).toEqual(['2026-12-24', '2026-12-26']);
    expect(second).toMatchObject({ currentStreak: 2, currentDay: 2 });
  });

  it('считается от последней минуты в игре, а не от первой за день', () => {
    let s = updateDailyLogin(freshLogin(), START);
    s = updateDailyLogin(s, START + 10 * HOUR);
    expect(updateDailyLogin(s, START + 10 * HOUR + 2 * DAY).currentStreak).toBe(2);
    expect(updateDailyLogin(s, START + 10 * HOUR + 2 * DAY + 1).currentStreak).toBe(1);
  });

  it('пока игрок в игре, список не меняется чаще раза в пять минут', () => {
    const s = updateDailyLogin(freshLogin(), START);
    expect(updateDailyLogin(s, START + 60_000)).toBe(s);
    expect(updateDailyLogin(s, START + 6 * 60_000).lastSeenAt).toBe(START + 6 * 60_000);
  });

  it('новый день — в полночь по Гринвичу', () => {
    expect(untilNextDay(Date.UTC(2026, 11, 25, 21, 17))).toBe(2 * HOUR + 43 * 60_000);
  });
});

describe('«Забрать всё»', () => {
  it('складывает деньги, очки, влияние и ресурсы, пустого не выдумывает', () => {
    const [day1, , , , , day6] = generateDailyRewardsCalendar().map((r) => r.rewards);
    const total = sumRewards([day1, day6]);
    expect([total.credits, total.researchPoints, total.influence].map((n) => n?.toNumber())).toEqual([80_000, 1_600, 50]);
    expect(total.resources?.ore?.toNumber()).toBe(10_000);
    expect(sumRewards([day1])).not.toHaveProperty('influence');
    expect(sumRewards([day1])).not.toHaveProperty('resources');
  });
});

describe('контейнеры снабжения (аудит 12.2026, п. 48)', () => {
  const state = (patch: Partial<TimeBasedRewardsState> = {}): TimeBasedRewardsState => ({
    containers: [],
    lastCollectionTime: START,
    collectionInterval: 4 * HOUR,
    maxStoredContainers: 2,
    ...patch,
  });

  it('за двенадцать часов отсутствия ждут оба контейнера с разными id', () => {
    const s = updateTimeBasedRewards(state(), START + 12 * HOUR);
    expect(s.containers).toHaveLength(2);
    expect(new Set(s.containers.map((c) => c.id)).size).toBe(2);
  });

  it('остаток интервала переносится: пятый час — один контейнер, до второго три часа', () => {
    const s = updateTimeBasedRewards(state(), START + 5 * HOUR);
    expect(s.containers).toHaveLength(1);
    expect(s.lastCollectionTime).toBe(START + 4 * HOUR);
  });

  it('рано или полон запас — та же ссылка', () => {
    const early = state();
    expect(updateTimeBasedRewards(early, START + HOUR)).toBe(early);
    const full = updateTimeBasedRewards(early, START + 8 * HOUR);
    expect(updateTimeBasedRewards(full, START + 50 * HOUR)).toBe(full);
  });

  it('полный запас время не копит: после сбора следующий — через интервал', () => {
    const now = START + 50 * HOUR;
    const full = updateTimeBasedRewards(state(), START + 8 * HOUR);
    const taken = collectContainer(full, full.containers[0].id, now);
    expect(updateTimeBasedRewards(taken, now + HOUR).containers).toHaveLength(1);
    expect(updateTimeBasedRewards(taken, now + 4 * HOUR).containers).toHaveLength(2);
  });

  it('часы перевели назад — отсчёт идёт от нового времени', () => {
    const s = updateTimeBasedRewards(state({ lastCollectionTime: START + 100 * DAY }), START);
    expect(updateTimeBasedRewards(s, START + 4 * HOUR).containers).toHaveLength(1);
  });
});
