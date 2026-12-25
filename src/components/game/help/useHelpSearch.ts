/** Поиск по справке и местам для экрана: собирает всё, что нужно searchHelp, из партии (bigplan 77). */
import { useCallback, useDeferredValue, useMemo } from 'react';
import { useGameStore } from '../../../features/gameStore';
import { useUiStore } from '../../../features/uiStore';
import { followGoalLink } from '../../../features/goalNavigation';
import { selectChapterPrestige } from '../../../core/constants/chapters';
import { openPlaces } from '../../../core/constants/places';
import { HELP_ENTRIES } from './articles';
import { catalogRows, type CatalogRow } from './catalogItems';
import { questionDraft, searchHelp, type HelpSearchResult } from './helpSearch';

/** Черновик собственного диалога в «Связи» — тот же ключ, что у ContactPanel. */
const OWN_DIALOG = 'own';

export interface HelpSearch {
  /** null — ничего не набрано. */
  found: HelpSearchResult | null;
  notes: ReadonlyMap<string, string>;
  /** Найти сразу: Enter жмут раньше, чем список догонит набранное. */
  search: (query: string) => HelpSearchResult | null;
}

export const catalogKey = (item: Pick<CatalogRow, 'kind' | 'id'>): string => `${item.kind}:${item.id}`;

export function useHelpSearch(query: string): HelpSearch {
  const prestige = useGameStore(selectChapterPrestige);
  const buildings = useGameStore((s) => s.buildings);
  const catalog = useMemo(() => catalogRows(buildings, prestige), [buildings, prestige]);
  const notes = useMemo(() => new Map(catalog.map((row) => [catalogKey(row), row.note])), [catalog]);
  const search = useCallback(
    (text: string) => {
      if (!text.trim()) return null;
      // Что открыто, спрашиваем по каждой набранной букве: подписка на это пересчитывала бы поиск каждый шаг игры.
      const places = openPlaces(useGameStore.getState(), prestige);
      return searchHelp({ query: text, entries: HELP_ENTRIES, catalog, places, prestige });
    },
    [catalog, prestige],
  );
  const deferred = useDeferredValue(query);
  const found = useMemo(() => search(deferred), [search, deferred]);
  return { found, notes, search };
}

/** «Спросить в „Связи“»: вопрос уже в поле письма, отправит его сам игрок. */
export function askInContact(query: string): void {
  const ui = useUiStore.getState();
  ui.setContactDraft(OWN_DIALOG, questionDraft(ui.contactDrafts[OWN_DIALOG] ?? '', query));
  followGoalLink({ target: { to: 'section', section: 'contact' } });
}
