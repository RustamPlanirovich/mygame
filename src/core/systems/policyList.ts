/**
 * ПОРЯДОК ПОЛИТИК В РАЗДЕЛЕ (bigplan 73).
 *
 * Сорок политик лежали по семи категориям вперемешку: рядом с той, что включается сейчас, стояла закрытая
 * технологией седьмой главы. Чтобы узнать, что вообще доступно, листали все семь. Теперь первой открыта вкладка
 * «Доступные» — от дешёвых к дорогим, а закрытые технологией стоят отдельно, под «Откроются позже».
 */
import type { Policy, PolicyCategory, PolicyId, TechnologyId } from '../gameTypes';
import { POLICIES, missingTechnologies } from '../constants/policies';

export type PolicyTab = 'available' | PolicyCategory;

/** Коротко: восемь вкладок обязаны поместиться в две строки узкой панели. */
export const POLICY_TABS: readonly { id: PolicyTab; label: string }[] = [
  { id: 'available', label: 'Доступные' },
  { id: 'production', label: 'Производство' },
  { id: 'energy', label: 'Энергия' },
  { id: 'economic', label: 'Экономика' },
  { id: 'science', label: 'Наука' },
  { id: 'military', label: 'Оборона' },
  { id: 'space', label: 'Космос' },
  { id: 'special', label: 'Особые' },
];

export interface PolicyRow {
  policy: Policy;
  active: boolean;
  /** Каких технологий не хватает; пусто — включить мешают только влияние и места. */
  missing: TechnologyId[];
}

export interface PolicyList {
  open: PolicyRow[];
  /** Закрытые технологией — в конце списка. */
  later: PolicyRow[];
}

/**
 * `kept` — включённые только что, пока открыта вкладка (bigplan 77). Из «Доступных» они исчезали сразу, и под курсор
 * вставало «Включить» следующей: второе касание тратило влияние на чужую политику.
 */
export function policyList(
  tab: PolicyTab,
  technologies: Record<string, boolean>,
  activePolicies: readonly PolicyId[],
  kept: readonly PolicyId[] = [],
): PolicyList {
  const rows = Object.values(POLICIES)
    .filter((policy) => tab === 'available' || policy.category === tab)
    .map((policy): PolicyRow => ({
      policy,
      active: activePolicies.includes(policy.id),
      missing: missingTechnologies(policy, technologies),
    }))
    .sort((a, b) => a.policy.influenceCost - b.policy.influenceCost);
  return {
    // Включённые стоят строками над списком — повторять их среди доступных незачем, в своей категории они есть.
    open: rows.filter((row) => row.missing.length === 0 && !(tab === 'available' && row.active && !kept.includes(row.policy.id))),
    later: rows.filter((row) => row.missing.length > 0),
  };
}
