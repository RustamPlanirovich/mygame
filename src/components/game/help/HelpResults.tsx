/** Найденное: сначала место, куда нажать, потом предмет вопроса, потом статьи, потом — кого спросить (bigplan 77). */
import React from 'react';
import { ChevronRight, MessageSquare } from 'lucide-react';
import { IconText } from '../../ui/icons';
import { CHAPTERS } from '../../../core/constants/chapters';
import type { GoalTarget } from '../../../core/systems/goalLinks';
import type { CatalogItem, HelpSearchResult } from './helpSearch';
import { catalogKey, type HelpSearch } from './useHelpSearch';

/** Что открыть справа (или вместо списка): статью целиком либо один предмет из справочника. */
export interface HelpPick {
  entryId: string;
  itemId: string | null;
}

/**
 * Строка оглавления и найденного.
 *
 * Модульный компонент, а не вложенный: объявленный внутри, он пересоздавался бы на каждом рендере, и React
 * размонтировал бы весь список на каждое нажатие клавиши в поиске.
 */
export const HelpRow: React.FC<{ title: string; note: string; active?: boolean; go?: boolean; onPick: () => void }> = ({
  title,
  note,
  active = false,
  go = false,
  onPick,
}) => (
  <button
    type="button"
    onClick={onPick}
    className={`hud-touch flex w-full items-center gap-2 border-l-2 px-3 py-1.5 text-left text-xs transition-colors ${
      active ? 'border-accent bg-accent/10 text-accent' : 'border-transparent text-content-secondary hover:bg-white/5'
    }`}
  >
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-medium">
        <IconText>{title}</IconText>
      </span>
      <span className="block truncate text-content-faint">
        <IconText>{note}</IconText>
      </span>
    </span>
    {/* Место — не статья: нажатие уведёт в игру, и это должно быть видно до нажатия. */}
    {go && (
      <span className="flex shrink-0 items-center font-semibold text-info">
        Открыть <ChevronRight size={14} aria-hidden="true" />
      </span>
    )}
  </button>
);

const REFERENCE_OF: Record<Exclude<CatalogItem['kind'], 'technologies'>, string> = {
  buildings: 'ref-buildings',
  resources: 'ref-resources',
};

/** Технология живёт в дереве «Исследований»: там же её цена и кнопка. Здание и ресурс — в справочнике. */
export const catalogPick = (item: CatalogItem): GoalTarget | HelpPick =>
  item.kind === 'technologies'
    ? { to: 'technology', technologyId: item.id }
    : { entryId: REFERENCE_OF[item.kind], itemId: item.id };

/** Первая строка найденного — её открывает Enter. */
export function firstPick({ places, catalog, entries }: HelpSearchResult): GoalTarget | HelpPick | null {
  if (places[0]) return places[0].target;
  if (catalog[0]) return catalogPick(catalog[0]);
  return entries[0] ? { entryId: entries[0].id, itemId: null } : null;
}

export const HelpResults: React.FC<{
  found: HelpSearchResult;
  notes: HelpSearch['notes'];
  view?: HelpPick | null;
  onPick: (pick: GoalTarget | HelpPick) => void;
  onAsk: () => void;
}> = ({ found, notes, view = null, onPick, onAsk }) => {
  const { places, catalog, entries, later } = found;
  const laterNote = later && (
    <p className="px-3 py-2 text-xs text-content-muted">
      Об этом есть статья «{later.title}» — она откроется в главе{' '}
      {CHAPTERS.find((c) => c.prestigeRequired >= (later.prestigeRequired ?? 0))?.number}.
    </p>
  );

  if (places.length + catalog.length + entries.length === 0) {
    return (
      <div className="py-1">
        {laterNote}
        <div className="space-y-3 px-3 py-2">
          <p className="text-sm text-content-secondary">
            {later ? 'Не об этом?' : 'Не нашлось.'} Спросите в «Связи» — там ответят на любой вопрос об игре.
          </p>
          <button type="button" className="btn btn-primary hud-touch" onClick={onAsk}>
            <MessageSquare size={14} /> Спросить в «Связи»
          </button>
          <p className="text-xs text-content-muted">Ваш вопрос уже будет в поле письма. Отправите сами.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="py-1">
      {/* Первой: «платформа» в третьей главе отвечала посторонними статьями, а о пятой главе — в самом низу. */}
      {laterNote}
      {places.map((place) => (
        <HelpRow key={place.id} title={place.title} note={place.path === place.title ? 'Меню' : place.path} go onPick={() => onPick(place.target)} />
      ))}
      {catalog.map((item) => (
        <HelpRow
          key={catalogKey(item)}
          title={item.name}
          note={notes.get(catalogKey(item)) ?? ''}
          active={view?.itemId === item.id}
          go={item.kind === 'technologies'}
          onPick={() => onPick(catalogPick(item))}
        />
      ))}
      {entries.map((entry) => (
        <HelpRow
          key={entry.id}
          title={entry.title}
          note={entry.summary}
          active={view?.itemId === null && entry.id === view.entryId}
          onPick={() => onPick({ entryId: entry.id, itemId: null })}
        />
      ))}
      <p className="px-3 py-2 text-xs text-content-muted">
        Нет ответа?{' '}
        <button type="button" className="place-link" onClick={onAsk}>
          Спросить в «Связи»<span aria-hidden="true"> ▸</span>
        </button>
      </p>
    </div>
  );
};
