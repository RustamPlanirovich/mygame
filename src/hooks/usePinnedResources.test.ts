import { describe, expect, it } from 'vitest';
import { INITIAL_UI_PREFS } from '../core/constants/initialState';
import { samePins } from './usePinnedResources';

describe('перенос закреплённых из аккаунта в партию (bigplan 77)', () => {
  it('умолчание аккаунта не перебивает порядок новой партии', () => {
    expect(samePins(['energy', 'ore', 'ice', 'carbon', 'steel'], INITIAL_UI_PREFS.pinnedResources)).toBe(true);
  });

  it('свой набор игрока переносится — и больше, и меньше, и другой', () => {
    const { pinnedResources } = INITIAL_UI_PREFS;
    expect(samePins(['energy', 'ore', 'ice'], pinnedResources)).toBe(false);
    expect(samePins(['ore', 'ice', 'carbon', 'steel', 'copper'], pinnedResources)).toBe(false);
    expect(samePins(['ore', 'ice', 'carbon', 'copper'], pinnedResources)).toBe(false);
  });
});
