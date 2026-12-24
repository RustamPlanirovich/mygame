import { describe, expect, it } from 'vitest';
import Decimal from 'break_eternity.js';
import type { Building } from '../gameTypes';
import { upgradePrice } from './baseStock';
import { ascensionMessage, demolishMessage, downgradeMessage, formatRefund, prestigeMessage, sandboxExitMessage, scrapShipMessage } from './confirmTexts';
import { SHIP_DEFINITIONS } from '../constants/ships';

const D = (n: number) => new Decimal(n);

describe('formatRefund', () => {
  it('подписывает ресурсы по-русски и пропускает нули', () => {
    const text = formatRefund({ steel: D(750), ore: D(0) }, D(40));
    expect(text).toContain('750');
    expect(text).toContain('кредиты 40');
    expect(text).not.toMatch(/steel|ore/);
    expect(text.split(', ')).toHaveLength(2);
  });
});

describe('demolishMessage', () => {
  it('называет потерянную эволюцию и возврат вместе с улучшениями', () => {
    const text = demolishMessage({ name: 'Шахта', level: 12, evolution: 1, refund: { steel: D(30) } });
    expect(text).toContain('Эволюция пропадёт без возврата');
    expect(text).toContain('Сталь 30');
    expect(text).toContain('улучшениями до 12 уровня: за них — 50%');
  });

  it('без улучшений о них не говорит', () => {
    expect(demolishMessage({ name: 'Шахта', level: 1, evolution: 0, refund: { steel: D(30) } })).not.toMatch(
      /улучшени|без возврата/,
    );
  });

  it('возврат неизвестен — чисел не выдумывает', () => {
    const text = demolishMessage({ name: 'Турель', level: 1, evolution: 0, refund: null });
    expect(text).not.toContain('Вернётся');
    expect(text.length).toBeGreaterThan(0);
  });
});

describe('downgradeMessage (bigplan 73)', () => {
  const building = { baseCost: { steel: D(10) }, creditCost: D(100) } as unknown as Building;
  const price = upgradePrice(building, 4).credits!;

  it('₡ не записаны — называет, что не вернётся, и во что обойдётся поднять обратно', () => {
    const text = downgradeMessage(building, 5, undefined)!;
    expect(text).toContain('Кредиты за уровень 5 не вернутся');
    expect(text).toContain(`Поднять обратно: ${formatRefund({ steel: upgradePrice(building, 4).steel }, price)}`);
    expect(text).toMatch(/Вернётся: Сталь [\d.]+\.$/);
  });

  it('записано с запасом — вопроса нет; записано меньше цены — есть', () => {
    expect(downgradeMessage(building, 5, price.mul(3).toString())).toBeNull();
    expect(downgradeMessage(building, 5, price.div(2).toString())).toContain('вернутся не все');
  });

  it('здание без цены в кредитах терять их не может', () => {
    expect(downgradeMessage({ baseCost: { steel: D(10) } } as unknown as Building, 5, undefined)).toBeNull();
  });
});

describe('scrapShipMessage', () => {
  it('возврат — 30% ресурсов постройки, кредиты не обещает', () => {
    const text = scrapShipMessage({ steel: D(1000), credits: D(5000) }, 1);
    // Строка возврата целиком: лишняя позиция в ней — обещание, которое стор не выполнит.
    expect(text).toMatch(/^Вернётся: Сталь 300(\.0+)?\. Кредиты не возвращаются\.$/m);
  });

  it('у каждого корабля текст без сырых id', () => {
    for (const def of Object.values(SHIP_DEFINITIONS)) {
      expect(scrapShipMessage(def.buildCost, 3)).not.toMatch(/[a-z]+_[a-z]+/);
    }
  });
});

describe('престиж и вознесение', () => {
  it('обещают ровно посчитанное и говорят, что отменить нельзя', () => {
    expect(prestigeMessage(12)).toContain('12 Quantum Points');
    expect(ascensionMessage(3)).toContain('3 Ascension Points');
    // Было «5.87e+6»: игрок сверяет окно с панелью, а там 5867235.
    expect(prestigeMessage(5867235).replace(/\s/g, '')).toContain('5867235QuantumPoints');
    for (const text of [prestigeMessage(1), ascensionMessage(1)]) expect(text).toContain('Отменить нельзя');
  });

  it('выход из песочницы не обещает Quantum Points (аудит 12.2026, п. 68)', () => {
    expect(sandboxExitMessage()).toContain('не начисляются');
    expect(sandboxExitMessage()).not.toContain('Вы получите');
    expect(sandboxExitMessage()).toContain('Отменить нельзя');
  });

  it('называют, что сгорит из банка и взносов (п. 135)', () => {
    const losses = ['банк: вклад 5.00K ₡', 'мегаструктуры: Сфера Дайсона'];
    for (const text of [prestigeMessage(1, losses), ascensionMessage(1, losses), sandboxExitMessage(losses)]) {
      for (const line of losses) expect(text).toContain(line);
    }
    expect(prestigeMessage(1)).not.toContain('Сгорит и это');
  });
});
