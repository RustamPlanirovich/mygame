/** Найденное из поиска в «Меню»: то же, что в «Справке», но вместо списка разделов (bigplan 77). Грузится с ней же. */
import { useEffect, useRef } from 'react';
import { followGoalLink } from '../../../features/goalNavigation';
import { useUiStore } from '../../../features/uiStore';
import type { GoalTarget } from '../../../core/systems/goalLinks';
import { firstPick, HelpResults, type HelpPick } from './HelpResults';
import { askInContact, useHelpSearch } from './useHelpSearch';

export function MenuResults({ query, enterAt }: { query: string; /** Когда нажали Enter: открыть первую строку. */ enterAt: number }) {
  const { found, notes, search } = useHelpSearch(query);

  const pick = (next: GoalTarget | HelpPick) => {
    // Запрос уходит в «Справку» вместе со статьёй: там «К найденному» вернёт к этому же списку.
    if ('to' in next) followGoalLink({ target: next });
    else useUiStore.getState().openHelp({ ...next, query });
  };

  // Нажали раньше, чем справка загрузилась, — откроется, как только загрузится.
  const entered = useRef(0);
  useEffect(() => {
    if (entered.current === enterAt) return;
    entered.current = enterAt;
    if (enterAt === 0) return;
    // Ищем заново: список на экране отстаёт от набранного на кадр.
    const result = search(query);
    const first = result && firstPick(result);
    if (first) pick(first);
  });

  if (!found) return null;
  return (
    <div className="h-full overflow-y-auto">
      <HelpResults found={found} notes={notes} onPick={pick} onAsk={() => askInContact(query)} />
    </div>
  );
}
