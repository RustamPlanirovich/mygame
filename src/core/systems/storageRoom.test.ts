/**
 * Замечание «на складе не хватит места» для форм покупки.
 *
 * Проверяется в первую очередь то, ради чего расчёт и вынесли из компонентов: свободное
 * место не уходит в минус, а текст замечания честно называет судьбу излишка — урежется
 * покупка, сгорит на тике или останется в сейфе.
 */

import { describe, expect, it } from 'vitest';
import Decimal from 'break_eternity.js';
import { buyPreview, checkStorageRoom, inputAmount, storageRoomNotice } from './storageRoom';

const D = (v: number | string) => new Decimal(v);

describe('checkStorageRoom', () => {
  it('считает свободное место как вместимость минус остаток', () => {
    const check = checkStorageRoom(D(30), D(70), D(100));
    expect(check.room.toNumber()).toBe(30);
    expect(check.fits.toNumber()).toBe(30);
    expect(check.overflow.toNumber()).toBe(0);
    expect(check.isOverflowing).toBe(false);
    expect(check.isFull).toBe(false);
  });

  it('делит запрошенное на «влезет» и «не влезет»', () => {
    const check = checkStorageRoom(D(100), D(90), D(100));
    expect(check.fits.toNumber()).toBe(10);
    expect(check.overflow.toNumber()).toBe(90);
    expect(check.isOverflowing).toBe(true);
    expect(check.isFull).toBe(false);
  });

  it('полный склад: места ноль, не влезает ничего', () => {
    const check = checkStorageRoom(D(5), D(100), D(100));
    expect(check.room.toNumber()).toBe(0);
    expect(check.fits.toNumber()).toBe(0);
    expect(check.overflow.toNumber()).toBe(5);
    expect(check.isFull).toBe(true);
  });

  /*
   * Буфер бывает больше вместимости: снос склада уменьшил cap, а тик ещё не прогнал
   * clampBaseBufferToCaps. Отрицательное «свободное место» показало бы игроку минус
   * и сделало бы fits отрицательным.
   */
  it('не уходит в минус, когда на складе больше вместимости', () => {
    const check = checkStorageRoom(D(10), D(150), D(100));
    expect(check.room.toNumber()).toBe(0);
    expect(check.isFull).toBe(true);
    expect(check.overflow.toNumber()).toBe(10);
  });

  it('нулевой и отрицательный запрос не считаются переполнением', () => {
    expect(checkStorageRoom(D(0), D(100), D(100)).isOverflowing).toBe(false);
    expect(checkStorageRoom(D(-5), D(0), D(100)).want.toNumber()).toBe(0);
  });

  it('переваривает строки и числа, а не только Decimal', () => {
    const check = checkStorageRoom('100', 90, '100');
    expect(check.overflow.toNumber()).toBe(90);
  });
});

describe('форма покупки (bigplan 71)', () => {
  it('стоимость — за то, что купится на самом деле, и названо, чего не хватило', () => {
    // Просят 100 по 5 ₡: влезет 40, денег хватит на 60.
    const byRoom = buyPreview({ want: D(100), room: D(40), credits: D(300), unitPrice: D(5) });
    expect([byRoom.buys, byRoom.cost].map(Number)).toEqual([40, 200]);
    expect(byRoom.limit).toBe('room');
    const byCredits = buyPreview({ want: D(100), room: D(400), credits: D(300), unitPrice: D(5) });
    expect([byCredits.buys, byCredits.cost].map(Number)).toEqual([60, 300]);
    expect(byCredits.limit).toBe('credits');
    const whole = buyPreview({ want: D(10), room: D(400), credits: D(300), unitPrice: D(5) });
    expect([whole.buys, whole.cost].map(Number)).toEqual([10, 50]);
    expect(whole.limit).toBeNull();
  });

  it('купить нельзя вовсе — показывается цена всего запроса: сколько не хватает, видно', () => {
    const none = buyPreview({ want: D(10), room: D(0), credits: D(300), unitPrice: D(5) });
    expect([none.buys, none.cost].map(Number)).toEqual([0, 50]);
  });

  it('в поле ввода — не больше двух знаков и никогда не больше, чем есть', () => {
    expect(inputAmount(D('3.3828133783926924'))).toBe('3.38');
    expect(inputAmount(D('1304.999'))).toBe('1304.99');
    expect(inputAmount(D(10))).toBe('10');
    expect(inputAmount(D('0.0042'))).toBe('0.0042');
    expect(Number(inputAmount(D('2.5e18'))) / 2.5e18).toBeCloseTo(1, 9);
  });
});

describe('storageRoomNotice', () => {
  it('clamp: «купится только 1.30K из 1.30K» — не замечание (bigplan 71)', () => {
    const almost = checkStorageRoom(D(1301), D(0), D(1300));
    expect(almost.isOverflowing).toBe(true);
    expect(storageRoomNotice(almost, 'Руда', 'clamp')).toBeNull();
    // Там, где излишек сгорит, молчать нельзя и о единице.
    expect(storageRoomNotice(almost, 'Руда', 'wait')).not.toBeNull();
  });

  it('молчит, когда всё помещается', () => {
    expect(storageRoomNotice(checkStorageRoom(D(10), D(0), D(100)), 'Руда', 'clamp')).toBeNull();
  });

  it('clamp: обещает урезанную покупку, а не потерю', () => {
    const notice = storageRoomNotice(checkStorageRoom(D(100), D(90), D(100)), 'Руда', 'clamp');
    expect(notice?.title).toContain('Руда');
    expect(notice?.text).toContain('купится только');
    expect(notice?.text).not.toContain('пропад');
  });

  it('wait: покупается, сколько влезет, остаток ждёт — и ничего не пропадает (bigplan 71, А4)', () => {
    const notice = storageRoomNotice(checkStorageRoom(D(100), D(90), D(100)), 'Сталь', 'wait');
    expect(notice?.text).toContain('купится 10.0 из 100');
    expect(notice?.text).not.toContain('пропад');
  });

  it('stuck: излишек не теряется, а ждёт в сейфе', () => {
    const notice = storageRoomNotice(checkStorageRoom(D(100), D(90), D(100)), 'Лёд', 'stuck');
    expect(notice?.text).toContain('сейфе');
    expect(notice?.text).not.toContain('пропад');
  });

  it('stay: из сейфа выводится, сколько влезает, и ничего не пропадает (п. 206)', () => {
    const part = storageRoomNotice(checkStorageRoom(D(100), D(90), D(100)), 'Лёд', 'stay');
    expect(part?.text).toBe('Свободно 10.0 — выведется только столько, ещё 90.0 останется в сейфе.');
    const full = storageRoomNotice(checkStorageRoom(D(1), D(100), D(100)), 'Лёд', 'stay');
    expect(full?.text).toContain('останется в сейфе');
  });

  it('полный склад получает свой заголовок', () => {
    const full = checkStorageRoom(D(1), D(100), D(100));
    expect(storageRoomNotice(full, 'Руда', 'clamp')?.title).toBe('Склад «Руда» заполнен');
    expect(storageRoomNotice(full, 'Руда', 'wait')?.title).toBe('Склад «Руда» заполнен');
  });

  it('подставляет подпись ресурса, а не его id', () => {
    const notice = storageRoomNotice(checkStorageRoom(D(100), D(90), D(100)), 'Природный газ', 'wait');
    expect(notice?.title).toContain('Природный газ');
    expect(notice?.title).not.toContain('natural_gas');
  });
});
