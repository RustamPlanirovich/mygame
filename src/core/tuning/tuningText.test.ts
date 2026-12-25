/** Число параметра и его текст в редакторе (bigplan 77): показанное обязано прочитаться обратно тем же числом. */
import { describe, expect, it } from 'vitest';
import '../../features/gameStore';
import { buildingTuningFields, getBaseBuildingCatalog } from './buildingTuning';
import { describeTuningKey, listTuningParams, type TuningParam } from './tuning';
import { readTuningNumber, readTuningText, tuningLimitsText, tuningNumberText, tuningSlider } from './tuningText';

// Объявления лежат рядом с местом использования — собираем все модули, где они могут быть, а не список руками.
import.meta.glob(['/src/core/**/*.ts', '/src/utils/*.ts', '!**/*.test.ts', '!**/*.d.ts', '!**/*.fixture.ts'], { eager: true });

const buildingParams = getBaseBuildingCatalog().flatMap((b) => {
  const f = buildingTuningFields(b);
  const keys = [...f.scalars, ...Object.values(f.maps).flat(), ...Object.values(f.nested).flat()];
  return keys.map((key) => {
    const param = describeTuningKey(key);
    if (!param) throw new Error(`поле здания без описания: ${key}`);
    return param;
  });
});
const numeric: TuningParam[] = [...listTuningParams(), ...buildingParams].filter((p) => p.kind === 'number' || p.kind === 'int');

const seconds = { kind: 'number', min: 60, max: 86_400, unit: 'с' } as const;
const share = { kind: 'number', min: 0, max: 1 } as const;
const free = { kind: 'number' } as const;
const value = (param: Parameters<typeof readTuningNumber>[0], text: string) => {
  const read = readTuningNumber(param, text);
  return read.ok ? read.value : read.reason;
};

describe('показали → прочитали', () => {
  it('параметры собраны все: и объявленные, и поля зданий', () => {
    expect(listTuningParams().filter((p) => p.kind === 'number' || p.kind === 'int').length).toBeGreaterThan(400);
    expect(buildingParams.length).toBeGreaterThan(1000);
  });

  it('значение по умолчанию и границы каждого параметра читаются обратно — с единицей и без', () => {
    const broken: string[] = [];
    for (const p of numeric) {
      for (const n of [p.default as number, p.min, p.max, 43_200, 1_234_567.5, 0.15]) {
        if (n === undefined) continue;
        if (n < (p.min ?? -Infinity) || n > (p.max ?? Infinity) || (p.kind === 'int' && !Number.isInteger(n))) continue;
        for (const text of [String(n), tuningNumberText(n), p.unit ? `${tuningNumberText(n)} ${p.unit}` : tuningNumberText(n)]) {
          const read = readTuningNumber(p, text);
          if (!read.ok || read.value !== n || read.note) broken.push(`${p.key}: «${text}» → ${JSON.stringify(read)}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });

  it('запятая тысяч из старой подписи ни у одного параметра не становится дробью', () => {
    const wrong: string[] = [];
    for (const p of numeric) {
      const n = p.default as number;
      if (!Number.isInteger(n) || Math.abs(n) < 1000 || Math.abs(n) >= 1e12) continue;
      const read = readTuningNumber(p, n.toLocaleString('en-US'));
      if (read.ok && read.value !== n) wrong.push(`${p.key}: ${n} → ${read.value}`);
    }
    expect(wrong).toEqual([]);
  });
});

describe('виды записи', () => {
  it.each([
    ['43,200', 43_200],
    ['43 200', 43_200],
    ['43\u00a0200 с', 43_200],
    ['43\u202f200', 43_200],
    ['12 ч', 43_200],
    ['2ч 15м', 8100],
    ['1:30', 90],
    ['1:00:00', 3600],
    ['10K', 10_000],
    ['10 тыс.', 10_000],
    ['120,5', 120.5],
    ['1 200,5', 1200.5],
  ])('секунды: «%s» → %d', (text, expected) => expect(value(seconds, text)).toBe(expected));

  it.each([
    ['75%', 0.75],
    ['12,5 %', 0.125],
    ['0,125', 0.125],
    ['.5', 0.5],
  ])('доля: «%s» → %d', (text, expected) => expect(value(share, text)).toBe(expected));

  it.each([
    ['1,000,000', 1e6],
    ['1.234.567', 1_234_567],
    ['1,234.5', 1234.5],
    ['1.234,5', 1234.5],
    ['1e6', 1e6],
    ['20.01M', 20_010_000],
    ['3 млн', 3e6],
    ['x2.5', 2.5],
    ['−5', -5],
    ['1,5', 1.5],
  ])('без единицы: «%s» → %d', (text, expected) => expect(value(free, text)).toBe(expected));

  it('процент у параметра в процентах — то же число', () => {
    expect(value({ kind: 'number', unit: '%' }, '75%')).toBe(75);
    expect(value({ kind: 'number', unit: '₡' }, '1.5M ₡')).toBe(1_500_000);
    expect(value({ kind: 'number', unit: 'мин' }, '2 ч')).toBe(120);
  });

  it('целому параметру дробь через запятую не предлагают', () => {
    expect(value({ kind: 'int' }, '1,500')).toBe(1500);
  });
});

describe('непонятное — отказ, а не другое число', () => {
  it('запятая с двумя прочтениями', () => {
    expect(readTuningNumber(free, '1,500')).toEqual({ ok: false, reason: 'Запятая непонятна: 1500 или 1.5? Напишите без неё' });
  });

  it.each(['abc', '-', '1e', '12 5', '1,2,3', '1..5', 'NaN', 'Infinity', '10 м', '5 кг'])('«%s»', (text) => {
    expect(readTuningNumber(free, text).ok).toBe(false);
  });

  it('чужая единица', () => {
    expect(readTuningNumber(seconds, '50%')).toEqual({ ok: false, reason: 'Здесь не проценты, а «с»' });
    expect(readTuningNumber(seconds, '500 ₡').ok).toBe(false);
    expect(readTuningNumber(seconds, '10m').ok).toBe(false);
    expect(readTuningNumber({ kind: 'number', unit: '₡' }, '2 ч')).toEqual({ ok: false, reason: 'Здесь не время, а «₡»' });
  });

  it('цвет', () => {
    expect(readTuningText({ kind: 'color' }, '#abc')).toEqual({ ok: true, value: '#aabbcc' });
    expect(readTuningText({ kind: 'color' }, '#ab').ok).toBe(false);
  });
});

describe('границы', () => {
  it('подвинутое число объясняют', () => {
    expect(readTuningNumber(share, '75')).toEqual({ ok: true, value: 1, note: 'Можно от 0 до 1, поставлено 1' });
    expect(readTuningNumber(seconds, '5')).toEqual({ ok: true, value: 60, note: 'Можно от 60 до 86 400 с, поставлено 60' });
    expect(readTuningNumber({ kind: 'int' }, '2.6')).toEqual({ ok: true, value: 3, note: 'Можно только целое, поставлено 3' });
  });

  it('подпись границ', () => {
    expect(tuningLimitsText(seconds)).toBe('от 60 до 86 400 с');
    expect(tuningLimitsText({ kind: 'number', min: 0 })).toBe('не меньше 0');
    expect(tuningLimitsText(free)).toBe('');
  });
});

describe('ползунок', () => {
  it('у каждого параметра попадает в значение по умолчанию и не перескакивает его одной точкой экрана', () => {
    const bad: string[] = [];
    for (const p of numeric) {
      const def = p.default as number;
      const s = tuningSlider(p, def);
      if (!s) continue;
      const span = Math.abs(s.valueAt(s.to) - s.valueAt(s.from));
      if (s.valueAt(s.at) !== def) bad.push(`${p.key}: ${def} → ${s.valueAt(s.at)}`);
      if (def !== 0 && span / 150 > Math.abs(def)) bad.push(`${p.key}: точка ${span / 150} больше ${def}`);
      for (const edge of [s.valueAt(s.from), s.valueAt(s.to)]) {
        if (edge < (p.min ?? -Infinity) || edge > (p.max ?? Infinity)) bad.push(`${p.key}: ${edge} вне границ`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('шкала — четыре значения по умолчанию, а не граница параметра', () => {
    const s = tuningSlider({ kind: 'number', min: 0, max: 1000, default: 0.15 }, 0.15)!;
    expect(s.valueAt(s.from)).toBe(0);
    expect(s.valueAt(s.to)).toBeCloseTo(0.6);
    expect(s.valueAt(s.at + 1)).toBeCloseTo(0.155);
  });

  it('далёкое действующее значение помещается на шкалу', () => {
    const s = tuningSlider({ kind: 'number', min: 0, max: 1000, default: 1 }, 700)!;
    expect(s.valueAt(s.at)).toBe(700);
    expect(s.valueAt(s.to)).toBe(700);
  });
});
