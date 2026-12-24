/** Награда пишется одинаково везде (bigplan 73). */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { rewardLabel } from './rewardLabel';

const plain = (text: string) => text.replace(/\s/g, ' ');

describe('запись награды', () => {
  it('валюты по порядку, через точку, целыми', () => {
    expect(plain(rewardLabel({ credits: 500, researchPoints: 50 }))).toBe('500 ₡ · 50 ОИ');
    expect(plain(rewardLabel({ influence: D(30), researchPoints: '3000', credits: D(20_000) }))).toBe('20 000 ₡ · 3 000 ОИ · 30 влияния');
  });

  it('ресурсы — своими именами; ноль и пустое не пишутся', () => {
    expect(plain(rewardLabel({ credits: 0, resources: { ore: 5000, steel: undefined } }))).toBe('Руда 5 000');
    expect(rewardLabel({ credits: 0 })).toBe('');
    expect(rewardLabel(undefined)).toBe('');
  });

  it('миллионы — сокращением, как во всей игре', () => {
    expect(rewardLabel({ credits: 5e9 })).not.toContain('000');
  });
});
