/**
 * РАЗДЕЛ «СПРАВКА».
 *
 * Работает в двух местах одним и тем же компонентом: как боковая панель (`HelpPanel`) и как модалка на F1 (`HelpModal`).
 *
 * ОТКРЫВАЕТСЯ НА ПОИСКЕ (bigplan 73). Раньше на узкой панели первой стояла статья для новичка, а поиск прятался за
 * кнопкой «Оглавление и поиск»: сюда приходят с вопросом, а не читать с начала. Ищет `helpSearch.ts` — по словам, вместе
 * со справочниками; не нашлось — вопрос уходит черновиком в «Связь», а не теряется.
 *
 * Слева оглавление с поиском, справа — либо статья, либо живой справочник (здания / ресурсы / технологии / политики),
 * который считается из игровых данных. На узкой ширине они сменяют друг друга: две колонки по 200px нечитаемы.
 */

import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Book, MessageSquare, Search, X } from 'lucide-react';
import { EmptyState, Modal } from '../../ui';
import { GameIcon, IconText } from '../../ui/icons';
import { HelpMarkup } from './HelpArticle';
import { HELP_ENTRIES } from './articles';
import { HELP_SECTIONS, isReference, type HelpEntry, type HelpReference } from './helpTypes';
import { questionDraft, searchHelp, type CatalogItem, type HelpSearchResult } from './helpSearch';
import { buildBuildingReference } from './buildingReference';
import { buildResourceReference } from './resourceReference';
import { BuildingBrowser } from './BuildingBrowser';
import { ResourceBrowser } from './ResourceBrowser';
import { TechBrowser } from './TechBrowser';
import { PolicyBrowser } from './PolicyBrowser';
import { useGameStore } from '../../../features/gameStore';
import { useUiStore } from '../../../features/uiStore';
import { CHAPTERS, selectChapterPrestige } from '../../../core/constants/chapters';
import { resourceLabel } from '../../../core/i18n/label';
import { BASE_RESOURCE_MAX } from '../../../core/systems/baseStorage';
import { OWN_DIALOG } from '../../../utils/contactDraft';
import { hasMouse } from '../../../utils/pointer';

/** Что стоит в правой колонке модалки, пока ничего не выбрано: с этого начинается любая партия. */
const DEFAULT_ENTRY_ID = 'quickstart';

const REFERENCE_OF: Record<CatalogItem['kind'], string> = { buildings: 'ref-buildings', resources: 'ref-resources' };

/** Здание или ресурс в найденном: под названием сразу короткий ответ, ради которого часто и спрашивают. */
type CatalogRow = CatalogItem & { note: string };

function useCatalog(): CatalogRow[] {
  const buildings = useGameStore((s) => s.buildings);
  return useMemo(() => {
    const resources = buildResourceReference({ buildings, baseCaps: BASE_RESOURCE_MAX }).map((f): CatalogRow => ({
      kind: 'resources',
      id: f.id,
      name: f.label,
      note: f.producedBy.length > 0
        ? `Ресурс · делает ${f.producedBy.slice(0, 2).map((link) => link.buildingName).join(', ')}`
        : 'Ресурс · здания его не делают',
    }));
    const facts = buildBuildingReference(buildings).map((f): CatalogRow => ({
      kind: 'buildings',
      id: f.id,
      name: f.name,
      note: f.production.length > 0
        ? `Здание · выпускает: ${f.production.map((rate) => resourceLabel(rate.resource)).join(', ')}`
        : 'Здание',
    }));
    return [...resources, ...facts];
  }, [buildings]);
}

const ReferenceView: React.FC<{ kind: HelpReference['kind']; itemId: string | null; onShowAll: () => void }> = ({
  kind,
  itemId,
  onShowAll,
}) => {
  switch (kind) {
    case 'buildings':
      return <BuildingBrowser onlyId={itemId ?? undefined} onShowAll={onShowAll} />;
    case 'resources':
      return <ResourceBrowser onlyId={itemId ?? undefined} onShowAll={onShowAll} />;
    case 'technologies':
      return <TechBrowser />;
    case 'policies':
      return <PolicyBrowser />;
  }
};

/**
 * Строка оглавления и найденного.
 *
 * Модульный компонент, а не вложенный в Contents: объявленный внутри, он пересоздавался бы на
 * каждом рендере, и React размонтировал бы весь список на каждое нажатие клавиши в поиске.
 */
const ContentsItem: React.FC<{ title: string; note: string; active: boolean; onPick: () => void }> = ({
  title,
  note,
  active,
  onPick,
}) => (
  <button
    type="button"
    onClick={onPick}
    className={`hud-touch w-full border-l-2 px-3 py-1.5 text-left text-xs transition-colors ${
      active
        ? 'border-accent bg-accent/10 text-accent'
        : 'border-transparent text-content-secondary hover:bg-white/5'
    }`}
  >
    <span className="block truncate text-sm font-medium">
      <IconText>{title}</IconText>
    </span>
    <span className="block truncate text-content-faint">
      <IconText>{note}</IconText>
    </span>
  </button>
);

interface View {
  entryId: string;
  /** Одно здание или один ресурс из справочника; null — весь справочник или статья. */
  itemId: string | null;
}

/** Оглавление: разделы в порядке HELP_SECTIONS. */
const Contents: React.FC<{ entries: readonly HelpEntry[]; view: View | null; onPick: (view: View) => void }> = ({
  entries,
  view,
  onPick,
}) => (
  <div className="py-1">
    {HELP_SECTIONS.map((section) => {
      const items = entries.filter((entry) => entry.section === section.id);
      if (items.length === 0) return null;
      return (
        <div key={section.id} className="mb-2">
          <div className="flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-content-muted">
            <GameIcon icon={section.icon} size={14} className="text-info" />
            {section.title}
          </div>
          {items.map((entry) => (
            <ContentsItem
              key={entry.id}
              title={entry.title}
              note={entry.summary}
              active={entry.id === view?.entryId}
              onPick={() => onPick({ entryId: entry.id, itemId: null })}
            />
          ))}
        </div>
      );
    })}
  </div>
);

/** Найденное: сначала сам предмет вопроса из справочников, потом статьи, потом — куда спросить. */
const Results: React.FC<{
  found: HelpSearchResult;
  notes: ReadonlyMap<string, string>;
  view: View | null;
  onPick: (view: View) => void;
  onAsk: () => void;
}> = ({ found, notes, view, onPick, onAsk }) => {
  const { catalog, entries, later } = found;
  const laterNote = later && (
    <p className="px-3 py-2 text-xs text-content-muted">
      Об этом есть статья «{later.title}» — она откроется в главе{' '}
      {CHAPTERS.find((c) => c.prestigeRequired >= (later.prestigeRequired ?? 0))?.number}.
    </p>
  );

  if (catalog.length === 0 && entries.length === 0) {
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
      {catalog.map((item) => (
        <ContentsItem
          key={`${item.kind}:${item.id}`}
          title={item.name}
          note={notes.get(`${item.kind}:${item.id}`) ?? ''}
          active={view?.itemId === item.id}
          onPick={() => onPick({ entryId: REFERENCE_OF[item.kind], itemId: item.id })}
        />
      ))}
      {entries.map((entry) => (
        <ContentsItem
          key={entry.id}
          title={entry.title}
          note={entry.summary}
          active={view?.itemId === null && entry.id === view.entryId}
          onPick={() => onPick({ entryId: entry.id, itemId: null })}
        />
      ))}
      {laterNote}
      <p className="px-3 py-2 text-xs text-content-muted">
        Нет ответа?{' '}
        <button type="button" className="place-link" onClick={onAsk}>
          Спросить в «Связи»<span aria-hidden="true"> ▸</span>
        </button>
      </p>
    </div>
  );
};

/**
 * Сама справка без обёртки.
 *
 * ПОЧЕМУ РЕЖИМ — ПРОП, А НЕ МЕДИАЗАПРОС. Тот же компонент живёт и в модалке на весь экран, и в
 * боковой панели шириной ~400px. Медиазапрос `lg:` смотрит на ВЬЮПОРТ, а не на контейнер:
 * на десктопе 1920px он сработал бы и внутри боковой панели, разложив там две колонки — 288px
 * оглавления и ~110px на статью. Контейнерных запросов в проекте нет, поэтому режим задаёт
 * вызывающий, который единственный знает, сколько места он даёт.
 */
export const HelpBrowser: React.FC<{ layout?: 'split' | 'stacked'; onLeave?: () => void }> = ({
  layout = 'split',
  onLeave,
}) => {
  const [query, setQuery] = useState('');
  // Пришли по ссылке на статью — она и открыта: «в справке, статья „…“» заставляло искать её самому (bigplan 77).
  const [asked] = useState(() => useUiStore.getState().helpEntry);
  useEffect(() => useUiStore.getState().takeHelpEntry(), []);
  const [view, setView] = useState<View | null>(asked ? { entryId: asked, itemId: null } : null);
  /** Там, где колонка одна: на экране оглавление или статья. */
  const [showContents, setShowContents] = useState(!asked);
  const [mouse] = useState(hasMouse);
  const input = useRef<HTMLInputElement>(null);

  const prestige = useGameStore(selectChapterPrestige);
  const catalog = useCatalog();
  const deferred = useDeferredValue(query);
  const found = useMemo(
    () => (deferred.trim() ? searchHelp({ query: deferred, entries: HELP_ENTRIES, catalog, prestige }) : null),
    [deferred, catalog, prestige],
  );
  const notes = useMemo(() => new Map(catalog.map((row) => [`${row.kind}:${row.id}`, row.note])), [catalog]);
  // Статьи о системах из будущих глав в оглавлении не показываются — как и сами системы.
  const visible = useMemo(() => HELP_ENTRIES.filter((entry) => prestige >= (entry.prestigeRequired ?? 0)), [prestige]);
  const active = HELP_ENTRIES.find((entry) => entry.id === (view?.entryId ?? DEFAULT_ENTRY_ID));
  const itemId = view?.itemId ?? null;

  const pick = (next: View) => {
    setView(next);
    setShowContents(false);
  };

  const clear = () => {
    setQuery('');
    input.current?.focus();
  };

  const ask = () => {
    const ui = useUiStore.getState();
    ui.setContactDraft(OWN_DIALOG, questionDraft(ui.contactDrafts[OWN_DIALOG] ?? '', query));
    onLeave?.();
    ui.open('contact');
  };

  const stacked = layout === 'stacked';

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && found) {
      const [item] = found.catalog;
      const [entry] = found.entries;
      if (item) pick({ entryId: REFERENCE_OF[item.kind], itemId: item.id });
      else if (entry) pick({ entryId: entry.id, itemId: null });
    }
    // В поле ввода горячие клавиши игры молчат, а раздел открылся сразу с фокусом в нём: Escape обязан работать и отсюда.
    if (e.key === 'Escape' && stacked) {
      if (query) setQuery('');
      else useUiStore.getState().close();
    }
  };

  /*
   * Классы `display` собраны в одну строку на состояние, а не дописаны поверх базовых:
   * `flex` и `hidden` живут в одном слое Tailwind, и порядок в атрибуте на исход не влияет.
   *
   * 'stacked' — всегда одна колонка, переключаемая состоянием.
   * 'split' — две колонки от `lg` и одна колонка ниже: модалка растянута на весь вьюпорт, и
   * там медиазапрос как раз уместен — на телефоне 375px две колонки не поместятся.
   */
  const asideClass = stacked
    ? `w-full ${showContents ? 'flex' : 'hidden'}`
    : `w-full lg:w-80 lg:shrink-0 ${showContents ? 'flex' : 'hidden lg:flex'}`;
  const bodyClass = stacked
    ? showContents
      ? 'hidden'
      : 'flex'
    : showContents
      ? 'hidden lg:flex'
      : 'flex';

  return (
    <div className="flex h-full min-h-0 w-full">
      {/* data-autofocus: окно ставит фокус в первое поле, а на телефоне это подняло бы клавиатуру. */}
      <aside
        className={`min-h-0 flex-col border-r border-edge-subtle bg-surface-base/40 outline-none ${asideClass}`}
        tabIndex={-1}
        data-autofocus={mouse ? undefined : true}
      >
        <div className="shrink-0 border-b border-edge-subtle p-2">
          <div className="relative">
            <Search size={16} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-content-faint" />
            <input
              ref={input}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              autoFocus={mouse && stacked}
              aria-label="Поиск по справке"
              placeholder="Что ищете? Например: пластик"
              className="hud-touch w-full rounded border border-edge bg-surface-base py-2 pl-9 pr-9 text-sm text-content-primary placeholder-content-faint focus:border-accent focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={clear}
                aria-label="Очистить поиск"
                className="absolute right-0 top-0 flex h-full w-9 items-center justify-center text-content-faint hover:text-content-primary"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {found ? (
            <Results found={found} notes={notes} view={view} onPick={pick} onAsk={ask} />
          ) : (
            <Contents entries={visible} view={view} onPick={pick} />
          )}
        </div>
      </aside>

      <section className={`min-h-0 min-w-0 flex-1 flex-col ${bodyClass}`}>
        {/* Кнопка нужна только там, где колонка одна: в 'split' — ниже `lg`. */}
        <button
          type="button"
          onClick={() => setShowContents(true)}
          className={`hud-touch shrink-0 items-center gap-1.5 border-b border-edge-subtle px-3 py-2 text-sm text-content-secondary hover:bg-white/5 ${
            stacked ? 'flex' : 'flex lg:hidden'
          }`}
        >
          <ArrowLeft size={16} />
          {found ? 'К найденному' : 'Поиск и оглавление'}
        </button>

        {/* key: новая статья открывается с начала, а не с места, где бросили прежнюю. */}
        <div key={`${view?.entryId}:${itemId}`} className="min-h-0 flex-1 overflow-y-auto p-4">
          {active ? (
            <div className="mx-auto max-w-3xl space-y-4">
              {itemId === null && (
                <header className="space-y-1">
                  <h3 className="text-lg font-semibold text-content-primary">
                    <IconText>{active.title}</IconText>
                  </h3>
                  <p className="text-xs text-content-muted">
                    <IconText>{active.summary}</IconText>
                  </p>
                </header>
              )}
              {isReference(active) ? (
                <ReferenceView
                  kind={active.kind}
                  itemId={itemId}
                  onShowAll={() => setView({ entryId: active.id, itemId: null })}
                />
              ) : (
                <HelpMarkup source={active.body} />
              )}
            </div>
          ) : (
            <EmptyState icon={<Book size={22} />} title="Выберите тему слева" />
          )}
        </div>
      </section>
    </div>
  );
};

/** Модалка на F1 и на кнопку в интерфейсе. */
export const HelpModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => (
  <Modal open={isOpen} onClose={onClose} title="Справка" icon={<Book size={18} />} size="full" fixedHeight>
    <div className="h-full min-h-0">
      <HelpBrowser layout="split" onLeave={onClose} />
    </div>
  </Modal>
);

/** Раздел боковой панели. Панель узкая (~400px), поэтому здесь одна колонка с переключателем. */
export const HelpPanel: React.FC = () => (
  <div className="h-full min-h-0">
    <HelpBrowser layout="stacked" />
  </div>
);
