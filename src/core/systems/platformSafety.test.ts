import { describe, expect, it } from 'vitest';
import { platformSafety } from './platformSafety';

describe('platformSafety', () => {
  it('без турелей и кораблей спокойствие не обещает', () => {
    const calm = platformSafety({ underAttack: false, turretCount: 0, shipCount: 0 });
    expect(calm.tone).toBe('warning');
    expect(calm.text).toContain('БЕЗ ОБОРОНЫ');
  });

  it('хватает либо турели, либо приписанного корабля', () => {
    expect(platformSafety({ underAttack: false, turretCount: 1, shipCount: 0 }).tone).toBe('ok');
    expect(platformSafety({ underAttack: false, turretCount: 0, shipCount: 1 }).tone).toBe('ok');
  });

  it('атака важнее всего остального', () => {
    expect(platformSafety({ underAttack: true, turretCount: 5, shipCount: 5 }).tone).toBe('danger');
  });
});
