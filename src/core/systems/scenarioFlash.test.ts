/** Вспышка «цель выполнена» гаснет сама, что бы ни пришло следом (bigplan 71). */
import { describe, expect, it } from 'vitest';
import type { Notification } from '../gameTypes';
import { SCENARIO_DONE_TITLE } from '../constants/scenario';
import { FLASH_MS, flashLeft, lastStepDone } from './scenarioFlash';

const T = 1_000_000;
const note = (title: string, timestamp: number): Notification =>
  ({ id: `${title}_${timestamp}`, type: 'success', title, message: 'шаг', timestamp, read: false }) as Notification;
/** Светится ли карточка в этот миг при таком списке уведомлений (новые — первыми). */
const lit = (list: Notification[], now: number) => flashLeft(lastStepDone(list), now) > 0;

describe('вспышка выполненного шага', () => {
  const done = note(SCENARIO_DONE_TITLE, T);

  it('светится две секунды и гаснет', () => {
    expect(lit([done], T)).toBe(true);
    expect(lit([done], T + FLASH_MS - 1)).toBe(true);
    expect(lit([done], T + FLASH_MS)).toBe(false);
  });

  it('чужое уведомление через секунду не гасит её раньше и не оставляет навсегда', () => {
    const list = [note('Склад полон', T + 1000), done];
    expect(lit(list, T + 1000)).toBe(true);
    expect(lit(list, T + FLASH_MS)).toBe(false);
    expect(lit(list, T + 60_000)).toBe(false);
  });

  it('объект уведомления тот же, пока не выполнен следующий шаг: таймер карточки не перезапускается', () => {
    expect(lastStepDone([note('Склад полон', T + 1000), done])).toBe(done);
  });

  it('второй шаг продлевает вспышку до своего срока', () => {
    const list = [note(SCENARIO_DONE_TITLE, T + 1500), done];
    expect(lit(list, T + 3000)).toBe(true);
    expect(lit(list, T + 3500)).toBe(false);
  });

  it('старое уведомление из сейва и пустой список не вспыхивают', () => {
    expect(lit([done], T + 86_400_000)).toBe(false);
    expect(lit([], T)).toBe(false);
  });

  it('часы, переведённые назад, не растягивают вспышку', () => {
    expect(flashLeft(done, T - 3_600_000)).toBeLessThanOrEqual(FLASH_MS);
  });
});
