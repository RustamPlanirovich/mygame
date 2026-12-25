import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import type { ResourceType } from '../gameTypes';
import { D } from '../math/format';
import { shortageOf } from './placement';
import { secondsToAfford, shortageNote, storageBuildingFor, storagesNeeded } from './priceWait';

const lack = (held: number, cap = 1000, credits = 1e6) =>
  shortageOf({ energy: D(100), ore: D(50) }, D(200), (res) => ({ held: D(res === 'energy' ? held : 1000), cap: D(cap) }), D(credits));
const rates = (energy: number) => (res: ResourceType) => D(res === 'energy' ? energy : 0);

describe('сколько ждать до нужного запаса (bigplan 73)', () => {
  it('недостающее делится на показанную ставку, вверх до секунды', () => {
    expect(secondsToAfford(lack(72), rates(1.2))).toBe(24);
    expect(shortageNote(lack(72), rates(1.2))).toMatch(/^Энергия 28(\.0)? — через 24/);
  });

  it('ждём самый медленный ресурс', () => {
    const both = shortageOf({ energy: D(100), ore: D(50) }, D(0), () => ({ held: D(0), cap: D(1000) }), D(0));
    expect(secondsToAfford(both, (res) => D(res === 'energy' ? 10 : 1))).toBe(50);
  });

  it('срока нет там, где он был бы неправдой', () => {
    expect(secondsToAfford(lack(72), rates(0))).toBeNull();
    expect(secondsToAfford(lack(72), rates(-1))).toBeNull();
    // Не поместится никогда, сколько ни жди.
    expect(secondsToAfford(lack(72, 80), rates(5))).toBeNull();
    expect(shortageNote(lack(72, 80), rates(5))).toMatch(/^Энергия 28(\.0)? — накопитель вмещает 80/);
    // Кредиты приходят рывками: сделками и наградами.
    expect(secondsToAfford(lack(72, 1000, 0), rates(5))).toBeNull();
    expect(shortageNote(lack(72, 1000, 0), rates(5))).not.toContain('через');
  });

  it('энергия убывает — ждать нечего, и об этом сказано (bigplan 77)', () => {
    expect(shortageNote(lack(72), rates(-0.65))).toMatch(/^Энергия 28(\.0)? — убывает, 0\.65\/с: нужен ещё генератор$/);
    // Рядом с другими нехватками «убывает» без слова «энергия» было бы неизвестно о чём.
    expect(shortageNote(lack(72, 1000, 0), rates(-0.65))).toContain('₡ — энергия убывает');
    // Энергии на цену хватает — о ней и речи нет, хоть она и тает.
    expect(shortageNote(lack(100, 1000, 0), rates(-0.65))).not.toContain('убывает');
    expect(shortageNote(lack(100), rates(-0.65))).toBe('');
  });

  it('сколько конденсаторов нужно — числом (bigplan 77)', () => {
    const battery = storageBuildingFor('energy', BUILDINGS_WITH_PROXIMITY)!;
    const each = battery.productionMultipliers!.energy!.toNumber();
    expect(storagesNeeded(battery, 'energy', D(each))).toBe(1);
    expect(storagesNeeded(battery, 'energy', D(each * 2 + 1))).toBe(3);
  });

  it('хватает всего — пусто', () => {
    expect(shortageNote(lack(100), rates(1))).toBe('');
    expect(secondsToAfford(lack(100), rates(1))).toBeNull();
  });

  it('склад мал — названо здание, которое его увеличит', () => {
    expect(storageBuildingFor('energy', BUILDINGS_WITH_PROXIMITY)?.id).toBe('battery_mk1');
    expect(storageBuildingFor('ore', BUILDINGS_WITH_PROXIMITY)?.id).toBe('warehouse_mk1');
    expect(storageBuildingFor('titanium', BUILDINGS_WITH_PROXIMITY)?.id).toBe('warehouse_mk1');
  });
});
