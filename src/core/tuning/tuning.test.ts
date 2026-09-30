import { afterEach, describe, expect, it } from 'vitest';
import {
  __resetTuningForTests,
  collectTuningOverrides,
  defineColor,
  defineInt,
  defineNumber,
  defineText,
  describeTuningKey,
  getTuningVersion,
  listTuningParams,
  markTuningReady,
  normalizeTuningTable,
  normalizeTuningValue,
  setTuningLoader,
  setTuningOverrides,
  subscribeTuning,
  whenTuningReady,
} from './tuning';

afterEach(() => {
  setTuningOverrides({});
});

describe('объявленный параметр', () => {
  it('без правки отдаёт значение из кода, с правкой — правку', () => {
    const wave = defineNumber({ key: 't.wave', group: 'Бой', label: 'Интервал', default: 120, min: 1, max: 3600 });
    expect(wave.get()).toBe(120);
    setTuningOverrides({ 't.wave': 60 });
    expect(wave.get()).toBe(60);
  });

  // Ползунок или ручной ввод не должны класть игру: границы объявления решают.
  it('правка прижимается к границам объявления', () => {
    const wave = defineNumber({ key: 't.wave2', group: 'Бой', label: 'Интервал', default: 120, min: 1, max: 3600 });
    setTuningOverrides({ 't.wave2': 0 });
    expect(wave.get()).toBe(1);
    setTuningOverrides({ 't.wave2': 1e9 });
    expect(wave.get()).toBe(3600);
  });

  it('целое округляется, строка вместо числа игнорируется', () => {
    const size = defineInt({ key: 't.size', group: 'Поле', label: 'Размер', default: 18, min: 6, max: 60 });
    setTuningOverrides({ 't.size': 20.6 });
    expect(size.get()).toBe(21);
    setTuningOverrides({ 't.size': 'двадцать' });
    expect(size.get()).toBe(18);
  });

  it('цвет: #rrggbb и число для pixi; мусор — значение из кода', () => {
    const red = defineColor({ key: 't.red', group: 'Цвета', label: 'Красный', default: '#FF5555' });
    expect(red.get()).toBe('#ff5555');
    expect(red.num()).toBe(0xff5555);
    setTuningOverrides({ 't.red': '#00ff00' });
    expect(red.get()).toBe('#00ff00');
    expect(red.num()).toBe(0x00ff00);
    setTuningOverrides({ 't.red': 'красный' });
    expect(red.num()).toBe(0xff5555);
  });

  it('пустой текст — это «нет правки», а не пустая подпись', () => {
    const name = defineText({ key: 't.name', group: 'Тексты', label: 'Название', default: 'Шахта' });
    setTuningOverrides({ 't.name': '   ' });
    expect(name.get()).toBe('Шахта');
    setTuningOverrides({ 't.name': 'Рудник' });
    expect(name.get()).toBe('Рудник');
  });

  it('цвет по умолчанию не в формате #rrggbb — ошибка объявления, а не тихий чёрный', () => {
    expect(() => defineColor({ key: 't.bad', group: 'Цвета', label: 'x', default: 'red' })).toThrow();
  });

  it('объявление попадает в реестр — редактор видит его без отдельного списка', () => {
    defineNumber({ key: 't.listed', group: 'Рынок', label: 'Цена', default: 5 });
    expect(listTuningParams().some((p) => p.key === 't.listed' && p.group === 'Рынок')).toBe(true);
    expect(describeTuningKey('t.listed')?.default).toBe(5);
  });
});

describe('публикация', () => {
  it('будит подписчиков и растит версию', () => {
    let calls = 0;
    const off = subscribeTuning(() => {
      calls += 1;
    });
    const before = getTuningVersion();
    setTuningOverrides({ a: 1 });
    expect(calls).toBe(1);
    expect(getTuningVersion()).toBe(before + 1);
    off();
    setTuningOverrides({ a: 2 });
    expect(calls).toBe(1);
  });
});

describe('нормализация таблицы', () => {
  it('известный параметр приводится к своему виду, непригодное значение выбрасывается', () => {
    defineColor({ key: 'n.color', group: 'Цвета', label: 'x', default: '#000000' });
    defineNumber({ key: 'n.num', group: 'Бой', label: 'x', default: 1, min: 0, max: 10 });
    expect(normalizeTuningTable({ 'n.color': '#ABC', 'n.num': 50 })).toEqual({ 'n.color': '#aabbcc', 'n.num': 10 });
    expect(normalizeTuningTable({ 'n.color': 'не цвет' })).toEqual({});
  });

  // Клиент старой сборки, сохранив конфигурацию, не должен стирать правки, о которых не знает.
  it('неизвестный ключ сохраняется как есть', () => {
    expect(normalizeTuningTable({ 'future.param': 7, 'future.text': 'x' })).toEqual({
      'future.param': 7,
      'future.text': 'x',
    });
  });

  it('недопустимый ключ и не-объект отбрасываются', () => {
    expect(normalizeTuningTable({ 'два слова': 1 })).toEqual({});
    expect(normalizeTuningTable([1, 2])).toEqual({});
    expect(normalizeTuningTable(null)).toEqual({});
  });

  it('на сервер уходят только отличия от значений по умолчанию', () => {
    defineNumber({ key: 'c.a', group: 'Бой', label: 'x', default: 3 });
    defineColor({ key: 'c.b', group: 'Цвета', label: 'x', default: '#112233' });
    expect(collectTuningOverrides({ 'c.a': 3, 'c.b': '#112233', 'c.x': 1 })).toEqual({ 'c.x': 1 });
    expect(collectTuningOverrides({ 'c.a': 4, 'c.b': '#112234' })).toEqual({ 'c.a': 4, 'c.b': '#112234' });
  });

  it('число из строки ввода — «1e6» и «1.5» тоже числа', () => {
    expect(normalizeTuningValue({ kind: 'number' }, '1e6')).toBe(1e6);
    expect(normalizeTuningValue({ kind: 'number' }, '1.5')).toBe(1.5);
    expect(normalizeTuningValue({ kind: 'number' }, '')).toBeNull();
    expect(normalizeTuningValue({ kind: 'number' }, 'abc')).toBeNull();
  });
});

describe('ожидание первой конфигурации', () => {
  it('отпускает по готовности и зовёт загрузчик', async () => {
    let asked = 0;
    setTuningLoader(async () => {
      asked += 1;
    });
    const waiting = whenTuningReady(10_000);
    expect(asked).toBe(1);
    markTuningReady();
    await expect(waiting).resolves.toBeUndefined();
    // Готово — дальше ждать нечего, загрузчик больше не нужен.
    await whenTuningReady(10_000);
    expect(asked).toBe(1);
  });
});

describe('таймаут ожидания', () => {
  it('без ответа сервера игра не зависает', async () => {
    __resetTuningForTests();
    // Модуль уже отметил готовность выше; проверяем сам таймаут на свежем обещании.
    const started = Date.now();
    await whenTuningReady(20);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
