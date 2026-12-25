import { describe, expect, it } from 'vitest';
import { DAILY_RUN_MS, dailyDayText, dailyRunPhase, dailySlotName, dailySubmitText, isDailySlotName, pickMainSlot } from './daily';

it('дата в разделе — словами и по Гринвичу, где бы ни сидел игрок (bigplan 77)', () => {
  const tz = process.env.TZ;
  process.env.TZ = 'America/New_York';
  expect(dailyDayText('2026-12-25')).toBe('25 декабря');
  if (tz === undefined) delete process.env.TZ;
  else process.env.TZ = tz;
});

describe('выход из карты дня', () => {
  it('слот карты дня узнаётся по имени, которое ему даёт панель', () => {
    expect(isDailySlotName(dailySlotName('2026-10-02'))).toBe(true);
    expect(isDailySlotName('Основная игра')).toBe(false);
    // Игрок назвал свою партию похоже — это не забег.
    expect(isDailySlotName('Карта дня мечты')).toBe(false);
  });

  it('основная игра — первый по списку слот, кроме текущего и забегов любых дней', () => {
    const slots = [
      { id: 7, name: dailySlotName('2026-10-02') },
      { id: 5, name: dailySlotName('2026-10-01') },
      { id: 3, name: 'Основная игра' },
      { id: 1, name: 'Старая партия' },
    ];
    expect(pickMainSlot(slots, 7)?.id).toBe(3);
  });

  it('текущий слот не выбирается, даже если его переименовали', () => {
    const slots = [
      { id: 7, name: 'Мой забег' },
      { id: 3, name: 'Основная игра' },
    ];
    expect(pickMainSlot(slots, 7)?.id).toBe(3);
  });

  it('без обычной игры — null, а не переход в чужой забег', () => {
    expect(pickMainSlot([{ id: 7, name: dailySlotName('2026-10-02') }, { id: 5, name: dailySlotName('2026-10-01') }], 7)).toBeNull();
  });
});

describe('забег виден по самой партии', () => {
  const run = { day: '2026-12-24', startedAt: 1_000_000, submittedScore: null };

  it('идёт — с первой секунды и до конца получаса', () => {
    expect(dailyRunPhase(run, 1_000_000)).toEqual({ phase: 'running', leftMs: DAILY_RUN_MS });
    expect(dailyRunPhase(run, 1_000_000 + DAILY_RUN_MS - 1000)).toEqual({ phase: 'running', leftMs: 1000 });
  });

  it('время вышло — отправляем, а не показываем отрицательные часы', () => {
    expect(dailyRunPhase(run, 1_000_000 + DAILY_RUN_MS + 5000)).toEqual({ phase: 'sending', leftMs: 0 });
  });

  it('счёт принят; обычная партия — не забег', () => {
    expect(dailyRunPhase({ ...run, submittedScore: 0 }, 1_000_000).phase).toBe('done');
    expect(dailyRunPhase({ day: null, startedAt: 0, submittedScore: null }, 1_000_000).phase).toBe('none');
  });
});

describe('что сказать, когда счёт отправлен', () => {
  it('принят — пик и место', () => {
    const said = dailySubmitText('2026-12-24', '1.20K', { ok: true, mine: { rank: 3 }, participants: 7 });
    expect(said).toEqual({ ok: true, text: 'Карта дня: 30 минут вышли, пик 1.20K ₡/с отправлен. Место 3 из 7.' });
  });

  it('день закрыт или счёт не принят — тоже словами', () => {
    expect(dailySubmitText('2026-12-23', '5', { ok: false, error: 'DAY_CLOSED' })?.text).toContain('23.12.2026');
    expect(dailySubmitText('2026-12-24', '0', { ok: false, error: 'BAD_SCORE' })?.ok).toBe(false);
  });

  it('сбой сервера — молчим: отправка повторится сама', () => {
    expect(dailySubmitText('2026-12-24', '5', { ok: false, error: 'connection reset' })).toBeNull();
  });
});
