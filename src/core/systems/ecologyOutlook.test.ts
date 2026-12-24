/**
 * Строка об отходах в карточке мегаструктуры обязана совпасть с тем, что потом сделает шаг.
 */

import { describe, expect, it } from 'vitest';
import type { Building, PollutionState } from '../gameTypes';
import { D } from '../math/format';
import { ECOLOGY_ALARM } from './ecologyAdvice';
import { megastructureWaste, secondsToAlarm } from './ecologyOutlook';
import type { WasteRates } from './outputMeter';
import { stepPollution, wasteFlow } from './pollution';

const clean: PollutionState = { wasteAmount: D(0), radioactiveWasteAmount: D(0), pollutionZones: [], efficiencyMultiplier: 1 };
const rates = (extra: Partial<WasteRates> = {}): WasteRates => ({
  waste: 4, radioactive: 0, recycled: 0, burnsWaste: 0, burnsRadioactive: 0, ...extra,
});

describe('когда экология упадёт', () => {
  it('назван тот же миг, к которому придёт шаг, с переработчиком и ураном на поле', () => {
    const factory = { id: 'steel_smelter', count: 1, production: { steel: D(900) } } as unknown as Building;
    const uranium = { id: 'enriched_uranium_plant', count: 1, production: { enriched_uranium: D(10) } } as unknown as Building;
    const recycler = { id: 'recycler_mk1', count: 1, production: { ore: D(1) } } as unknown as Building;
    const input = {
      buildings: [factory, uranium, recycler],
      tiles: { '0,0': 'steel_smelter', '1,0': 'enriched_uranium_plant', '2,0': 'recycler_mk1' },
      dt: 1,
      autoRecycleWaste: false,
    };
    const flow = wasteFlow(input);
    const seconds = secondsToAlarm(clean, rates({
      waste: flow.waste.toNumber(), radioactive: flow.radioactive.toNumber(), recycled: flow.recycled.toNumber(),
    }))!;
    expect(seconds).toBeGreaterThan(60);

    // Одним шагом: формула не зависит от его длины.
    const before = stepPollution(clean, { ...input, dt: seconds - 5 });
    const after = stepPollution(clean, { ...input, dt: seconds + 5 });
    expect(before.efficiencyMultiplier).toBeGreaterThan(ECOLOGY_ALARM);
    expect(after.efficiencyMultiplier).toBeLessThan(ECOLOGY_ALARM);
  });

  it('уборка справляется — не упадёт; уже упала — ноль', () => {
    expect(secondsToAlarm(clean, rates({ burnsWaste: 25 }))).toBeNull();
    expect(secondsToAlarm({ ...clean, wasteAmount: D(20_000) }, rates())).toBe(0);
  });

  it('«Санитар» от выпуска не ускоряется: вчетверо больший мусор ему уже не по силам', () => {
    expect(secondsToAlarm(clean, rates({ waste: 10, burnsWaste: 25 }))).toBeNull();
    expect(secondsToAlarm(clean, rates({ waste: 10, burnsWaste: 25 }), 4)).toBeGreaterThan(0);
  });
});

describe('карточка мегаструктуры', () => {
  it('без прибавки к производству об отходах молчит', () => {
    expect(megastructureWaste(1, 1, false, clean, rates())).toBeNull();
  });

  it('до постройки называет новую ставку: прибавки сооружений складываются', () => {
    // Работает одно с +50 %, это даст ещё +100 %: 2.5 вместо 1.5, отходов 6.67 вместо 4.
    const line = megastructureWaste(2, 1.5, false, clean, rates())!;
    expect(line.text).toContain('6.67/с вместо 4.00/с');
    expect(line.text).toContain('упадёт до 50%');
    expect(line.bad).toBe(true);
  });

  it('построенная называет свою долю в том, что есть сейчас', () => {
    const line = megastructureWaste(2, 2.5, true, clean, rates({ waste: 10 }))!;
    expect(line.text).toContain('4.00/с');
    expect(line.text).toContain('всего 10.0/с');
  });

  it('уборка справится — строка не тревожная', () => {
    expect(megastructureWaste(2, 1, false, clean, rates({ burnsWaste: 25 }))).toMatchObject({ bad: false });
  });

  it('пустое поле: ставок ещё нет, названа кратность', () => {
    expect(megastructureWaste(2, 1, false, clean, rates({ waste: 0 }))!.text).toContain('x2.00');
  });
});
