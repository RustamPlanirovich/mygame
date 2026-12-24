import { describe, expect, it } from 'vitest';
import { platformHullWarning, platformSafety } from './platformSafety';

describe('platformSafety', () => {
  it('без турелей и кораблей спокойствие не обещает', () => {
    const calm = platformSafety({ underAttack: false, turretCount: 0, shipCount: 0, hullRatio: 1 });
    expect(calm.tone).toBe('warning');
    expect(calm.text).toContain('БЕЗ ОБОРОНЫ');
  });

  it('хватает либо турели, либо приписанного корабля', () => {
    expect(platformSafety({ underAttack: false, turretCount: 1, shipCount: 0, hullRatio: 1 }).tone).toBe('ok');
    expect(platformSafety({ underAttack: false, turretCount: 0, shipCount: 1, hullRatio: 1 }).tone).toBe('ok');
  });

  it('атака важнее всего остального', () => {
    expect(platformSafety({ underAttack: true, turretCount: 5, shipCount: 5, hullRatio: 1 }).tone).toBe('danger');
  });

  it('избитый корпус — не «под защитой», даже когда турели стоят (bigplan 71, Б31)', () => {
    const wrecked = platformSafety({ underAttack: false, turretCount: 2, shipCount: 0, hullRatio: 0.058 });
    expect(wrecked.tone).toBe('warning');
    expect(wrecked.text).toContain('корпус 6%');
    expect(wrecked.text).not.toContain('Под защитой');
    // Царапина — не повод звать чинить.
    expect(platformSafety({ underAttack: false, turretCount: 2, shipCount: 0, hullRatio: 0.9 }).tone).toBe('ok');
  });

  it('корпус при смерти не округляется до нуля', () => {
    expect(platformHullWarning(0.001)).toContain('1%');
    expect(platformHullWarning(0.5)).toBeNull();
  });
});
