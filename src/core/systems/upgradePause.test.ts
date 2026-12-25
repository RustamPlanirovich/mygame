import { describe, expect, it } from 'vitest';
import { upgradePause } from './upgradePause';

describe('простой на время улучшения (bigplan 77)', () => {
  const flows = { '0,0': 4, '1,0': 3.9, '2,0': -1.2, '3,0': 0 };

  it('складывает только выработку: сэкономленный расход потерю не прячет', () => {
    expect(upgradePause(flows, ['0,0', '2,0', '9,9'])).toEqual({ energy: 4, blackout: false });
    expect(upgradePause(flows, ['2,0', '3,0'])).toEqual({ energy: 0, blackout: false });
  });

  it('все источники сразу — станция остаётся без выработки', () => {
    expect(upgradePause(flows, ['1,0', '0,0', '0,0'])).toEqual({ energy: 7.9, blackout: true });
    expect(upgradePause({}, ['0,0'])).toEqual({ energy: 0, blackout: false });
  });
});
