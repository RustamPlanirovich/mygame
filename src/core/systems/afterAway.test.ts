import { describe, expect, it } from 'vitest';
import { dueAfterAway } from './afterAway';

const NOW = 1_800_000_000_000;

describe('сигнал и событие после отлучки (bigplan 77)', () => {
  it('в игре срок наступает как назначен', () => {
    for (const late of [-5_000, 0, 1_000, 60_000]) expect(dueAfterAway(NOW - late, NOW)).toBeNull();
  });

  it('после отлучки — через минуту-две, а не в первую секунду', () => {
    const night = NOW - 9 * 3_600_000;
    expect(dueAfterAway(night, NOW, () => 0)).toBe(NOW + 60_000);
    expect(dueAfterAway(night, NOW, () => 1)).toBe(NOW + 120_000);
  });
});
