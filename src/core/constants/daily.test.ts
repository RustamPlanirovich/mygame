import { describe, expect, it } from 'vitest';
import { dailySlotName, isDailySlotName, pickMainSlot } from './daily';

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
