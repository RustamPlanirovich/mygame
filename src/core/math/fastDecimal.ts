/**
 * БЫСТРЫЙ ПУТЬ ДЛЯ ОБЫЧНЫХ ЧИСЕЛ (аудит 12.2026, п. 76).
 *
 * break_eternity считает числа до 10^^1e308 и платит за это на каждом действии: сложить два и
 * два — это пять сравнений с бесконечностями, две копии аргументов и нормализация. Шаг игры на
 * базе в 400 зданий состоял из этого почти целиком: 18 мс процессора, на слабом телефоне игра
 * шла вдвое медленнее реального времени.
 *
 * При этом почти все числа игры лежат в «слое 0» — это обычный double от 1/9e15 до 9e15. Для них
 * библиотека в конце концов делает ровно одно действие над double, и здесь оно делается сразу.
 * Любой другой случай (слой выше нулевого, NaN, бесконечность, строка, результат за границей
 * слоя) уходит в исходный метод, поэтому итог совпадает с библиотечным ДО БИТА, а не «примерно»:
 * это проверяет fastDecimal.test.ts, сверяя с непропатченной копией библиотеки.
 *
 * КАК ПОДКЛЮЧЕНО. Модуль отдаёт сам класс, и `D()` (utils/bigNumber.ts) строит числа из этого
 * импорта: кто пользуется `D`, тот уже получил быстрый путь, а сборщик не может выбросить модуль
 * как «импорт ради побочного эффекта». Прототип у библиотеки один на всех, поэтому прямые
 * `import Decimal from 'break_eternity.js'` в остальных файлах тоже считают быстро.
 *
 * ⚠️ `min`, `max` возвращают ТУ ЖЕ ссылку, а не копию. Менять поля Decimal на месте в проекте
 * нельзя — иначе вместе с результатом поменялся бы и аргумент (в `src` таких мест нет, это держит
 * тот же тест).
 */

import Decimal, { type DecimalSource } from 'break_eternity.js';

/** Границы слоя 0 — те же, что у библиотеки (EXP_LIMIT и FIRST_NEG_LAYER). */
const LAYER_LIMIT = 9e15;
const LAYER_FLOOR = 1 / 9e15;

/** Помещается ли модуль числа в слой 0 (ноль — отдельный случай у каждого действия). */
const fits = (abs: number): boolean => abs >= LAYER_FLOOR && abs < LAYER_LIMIT;

/** Значение для сравнения; NaN — «сравнивать не здесь». Число вне слоя 0 сравнивается верно и так. */
function comparable(v: DecimalSource): number {
  if (typeof v === 'number') return v;
  return v instanceof Decimal && v.layer === 0 ? v.sign * v.mag : NaN;
}

/**
 * Значение для арифметики. Строже сравнения: число за границами слоя библиотека сначала переводит
 * в логарифм, и сложение напрямую дало бы другой последний знак.
 */
function operand(v: DecimalSource): number {
  if (typeof v === 'number') return v === 0 || fits(v < 0 ? -v : v) ? v : NaN;
  return v instanceof Decimal && v.layer === 0 ? v.sign * v.mag : NaN;
}

/** Decimal слоя 0 из double, который заведомо в него помещается. */
function make(r: number): Decimal {
  const d = new Decimal();
  if (r > 0) {
    d.sign = 1;
    d.mag = r;
  } else if (r < 0) {
    d.sign = -1;
    d.mag = -r;
  }
  return d;
}

const INSTALLED = Symbol.for('yggdrasil.fastDecimal');

type Method = 'add' | 'sub' | 'mul' | 'div' | 'cmp' | 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'min' | 'max';

function install(): void {
  const proto = Decimal.prototype as Decimal & { [INSTALLED]?: true };
  // Горячая перезагрузка модуля в dev: второй слой обёрток поверх первого не нужен.
  if (proto[INSTALLED]) return;
  Object.defineProperty(proto, INSTALLED, { value: true, enumerable: false });

  const slow = {
    add: proto.add,
    sub: proto.sub,
    mul: proto.mul,
    div: proto.div,
    cmp: proto.cmp,
    gt: proto.gt,
    gte: proto.gte,
    lt: proto.lt,
    lte: proto.lte,
    eq: proto.eq,
    min: proto.min,
    max: proto.max,
  };
  const replace = <K extends Method>(name: K, fn: (this: Decimal, v: DecimalSource) => ReturnType<Decimal[K]>) =>
    Object.defineProperty(proto, name, { value: fn, configurable: true, writable: true, enumerable: false });

  replace('add', function (v) {
    if (this.layer === 0) {
      const r = this.sign * this.mag + operand(v);
      if (r === 0 || fits(r < 0 ? -r : r)) return make(r);
    }
    return slow.add.call(this, v);
  });
  replace('sub', function (v) {
    if (this.layer === 0) {
      const r = this.sign * this.mag - operand(v);
      if (r === 0 || fits(r < 0 ? -r : r)) return make(r);
    }
    return slow.sub.call(this, v);
  });
  replace('mul', function (v) {
    if (this.layer === 0) {
      // Ноль получается только из нуля: наименьшее произведение слоя 0 — около 1e-32.
      const r = this.sign * this.mag * operand(v);
      if (r === 0 || fits(r < 0 ? -r : r)) return make(r);
    }
    return slow.mul.call(this, v);
  });
  replace('div', function (v) {
    if (this.layer === 0) {
      // Как у библиотеки: умножение на обратное, а не деление, — у них разный последний знак.
      const inverse = 1 / operand(v);
      if (fits(inverse < 0 ? -inverse : inverse)) {
        const r = this.sign * this.mag * inverse;
        if (r === 0 || fits(r < 0 ? -r : r)) return make(r);
      }
    }
    return slow.div.call(this, v);
  });

  replace('cmp', function (v) {
    if (this.layer === 0) {
      const b = comparable(v);
      const a = this.sign * this.mag;
      if (a > b) return 1;
      if (a < b) return -1;
      if (a === b) return 0;
    }
    return slow.cmp.call(this, v);
  });
  replace('gt', function (v) {
    if (this.layer === 0) {
      const b = comparable(v);
      if (b === b) return this.sign * this.mag > b;
    }
    return slow.gt.call(this, v);
  });
  replace('gte', function (v) {
    if (this.layer === 0) {
      const b = comparable(v);
      if (b === b) return this.sign * this.mag >= b;
    }
    return slow.gte.call(this, v);
  });
  replace('lt', function (v) {
    if (this.layer === 0) {
      const b = comparable(v);
      if (b === b) return this.sign * this.mag < b;
    }
    return slow.lt.call(this, v);
  });
  replace('lte', function (v) {
    if (this.layer === 0) {
      const b = comparable(v);
      if (b === b) return this.sign * this.mag <= b;
    }
    return slow.lte.call(this, v);
  });
  replace('eq', function (v) {
    if (this.layer === 0) {
      const b = comparable(v);
      if (b === b) return this.sign * this.mag === b;
    }
    return slow.eq.call(this, v);
  });

  replace('min', function (v) {
    if (this.layer === 0) {
      const b = comparable(v);
      if (b === b) {
        if (this.sign * this.mag <= b) return this;
        return v instanceof Decimal ? v : new Decimal(v);
      }
    }
    return slow.min.call(this, v);
  });
  replace('max', function (v) {
    if (this.layer === 0) {
      const b = comparable(v);
      if (b === b) {
        if (this.sign * this.mag >= b) return this;
        return v instanceof Decimal ? v : new Decimal(v);
      }
    }
    return slow.max.call(this, v);
  });
}

install();

export default Decimal;
