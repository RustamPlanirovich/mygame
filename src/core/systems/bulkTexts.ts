/**
 * СЛОВА ПОЛОСЫ ВЫДЕЛЕНИЯ (bigplan 73): что сделает кнопка и почему она сделает это не со всеми.
 *
 * «Выключить» на генераторах просто серела: выделил десять зданий, нажал — и гадай, что не так.
 */
import type { Building } from '../gameTypes';
import { plural } from '../i18n/plural';
import type { BulkSkip, BulkUpgradePlan } from './upgradePlan';

const SKIP_ORDER: BulkSkip[] = ['busy', 'ruined', 'useless', 'max'];
const SKIP_TEXT: Record<BulkSkip, string> = {
  busy: 'уже в работе',
  ruined: 'на выработанной жиле',
  useless: 'уровень ничего не даёт',
  max: 'предельный уровень',
};

/**
 * «Улучшить все +1» — деньги есть на всех; «Улучшить 7 из 10 +1» — только на семь; «Улучшить 8 +1» — улучшать
 * можно восемь, остальным незачем. Не хватает ни на одно — кнопка серая и зовётся как полная.
 */
export function bulkUpgradeLabel(plan: BulkUpgradePlan, steps: number): string {
  const { items, eligible, skipped } = plan;
  if (items.length > 0 && items.length < eligible) return `Улучшить ${items.length} из ${eligible} +${steps}`;
  const others = SKIP_ORDER.reduce((sum, why) => sum + skipped[why], 0);
  return `Улучшить ${others > 0 && eligible > 0 ? eligible : 'все'} +${steps}`;
}

/** «Не улучшаются: 2 — уже в работе, 1 — на выработанной жиле»; '' — улучшаются все. */
export function bulkSkipNote({ skipped }: Pick<BulkUpgradePlan, 'skipped'>): string {
  const parts = SKIP_ORDER.filter((why) => skipped[why] > 0).map((why) => `${skipped[why]} — ${SKIP_TEXT[why]}`);
  return parts.length > 0 ? `Не улучшаются: ${parts.join(', ')}` : '';
}

/** «Не выключаются: Генератор v1, Склад v1 и ещё 2 вида»; '' — выключить можно каждое. */
export function cannotStopNote(
  buildingIds: Iterable<string>,
  buildings: ReadonlyArray<Pick<Building, 'id' | 'name'>>,
  canStop: (buildingId: string) => boolean,
): string {
  const names = [...new Set(buildingIds)]
    .filter((id) => !canStop(id))
    .flatMap((id) => buildings.find((b) => b.id === id)?.name ?? []);
  if (names.length === 0) return '';
  const more = names.length - 2;
  return `Не выключаются: ${names.slice(0, 2).join(', ')}${more > 0 ? ` и ещё ${more} ${plural(more, 'вид', 'вида', 'видов')}` : ''}`;
}
