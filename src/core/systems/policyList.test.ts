/** Что и в каком порядке показывает «Политика» (bigplan 73). */
import { describe, expect, it } from 'vitest';
import type { PolicyId } from '../gameTypes';
import { POLICIES, canActivatePolicy } from '../constants/policies';
import { POLICY_TABS, policyList } from './policyList';

const ids = (rows: { policy: { id: string } }[]) => rows.map((row) => row.policy.id);

describe('список политик', () => {
  it('«Доступные» — ровно то, чему не мешает технология, от дешёвых к дорогим', () => {
    const { open, later } = policyList('available', {}, []);
    const free = (Object.keys(POLICIES) as PolicyId[]).filter((id) => canActivatePolicy(id, 1e9, {}, [], 3).can);
    expect([...ids(open)].sort()).toEqual([...free].sort());
    const costs = open.map((row) => row.policy.influenceCost);
    expect(costs).toEqual([...costs].sort((a, b) => a - b));
    expect(open.length + later.length).toBe(Object.keys(POLICIES).length);
    expect(later.every((row) => row.missing.length > 0)).toBe(true);
  });

  it('технология изучена — политика переходит из «позже» в доступные', () => {
    const before = policyList('energy', {}, []);
    expect(ids(before.later)).toContain('solar_grid');
    const after = policyList('energy', { solar_panels: true }, []);
    expect(ids(after.open)).toContain('solar_grid');
  });

  it('включённая не повторяется среди доступных, но в своей категории отмечена', () => {
    const active: PolicyId[] = ['overtime'];
    expect(ids(policyList('available', {}, active).open)).not.toContain('overtime');
    expect(policyList('production', {}, active).open.find((row) => row.policy.id === 'overtime')?.active).toBe(true);
  });

  it('включённая только что остаётся на своём месте: под курсор не встаёт чужое «Включить» (bigplan 77)', () => {
    const before = ids(policyList('available', {}, []).open);
    const active = [before[1]] as PolicyId[];
    expect(ids(policyList('available', {}, active, active).open)).toEqual(before);
    expect(policyList('available', {}, active, active).open[1].active).toBe(true);
  });

  it('каждая политика есть на какой-нибудь вкладке категории', () => {
    const shown = POLICY_TABS.filter((tab) => tab.id !== 'available').flatMap((tab) => {
      const { open, later } = policyList(tab.id, {}, []);
      return ids([...open, ...later]);
    });
    expect([...shown].sort()).toEqual(Object.keys(POLICIES).sort());
  });
});
