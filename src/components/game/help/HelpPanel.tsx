/**
 * РАЗДЕЛ «СПРАВКА».
 *
 * Работает в двух местах одним и тем же компонентом: как боковая панель (`HelpPanel`) и как модалка на F1 (`HelpModal`).
 *
 * ОТКРЫВАЕТСЯ НА ПОИСКЕ (bigplan 73). Раньше на узкой панели первой стояла статья для новичка, а поиск прятался за
 * кнопкой «Оглавление и поиск»: сюда приходят с вопросом, а не читать с начала. Ищет `helpSearch.ts` — по местам игры,
 * справочникам и статьям; не нашлось — вопрос уходит черновиком в «Связь», а не теряется.
 *
 * ИЗ СТАТЬИ — В ИГРУ И ОБРАТНО (bigplan 77). Названное в статье место нажимается, а «‹» возвращает к той же строке той
 * же статьи: что было открыто, перед уходом записывается в `uiStore.helpView`. Кнопка «?» в шапке раздела и F1
 * открывают сразу статью об этом разделе (`sectionArticles.ts`).
 *
 * Слева оглавление с поиском, справа — либо статья, либо живой справочник (здания / ресурсы / технологии / политики),
 * который считается из игровых данных. На узкой ширине они сменяют друг друга: две колонки по 200px нечитаемы.
 */

import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Book, Search, X } from 'lucide-react';
import { EmptyState, Modal } from '../../ui';
import { GameIcon, IconText } from '../../ui/icons';
import { HelpMarkup } from './HelpArticle';
import { HELP_ENTRIES } from './articles';
import { HELP_SECTIONS, isReference, type HelpEntry, type HelpReference } from './helpTypes';
import { canFollow, linkOf } from './helpLinks';
import { firstPick, HelpResults, HelpRow, type HelpPick } from './HelpResults';
import { sectionArticle } from './sectionArticles';
import { askInContact, useHelpSearch } from './useHelpSearch';
import { BuildingBrowser } from './BuildingBrowser';
import { ResourceBrowser } from './ResourceBrowser';
import { TechBrowser } from './TechBrowser';
import { PolicyBrowser } from './PolicyBrowser';
import { useGameStore } from '../../../features/gameStore';
import { useUiStore, type HelpView } from '../../../features/uiStore';
import { followGoalLink } from '../../../features/goalNavigation';
import { selectChapterPrestige } from '../../../core/constants/chapters';
import type { GoalTarget } from '../../../core/systems/goalLinks';
import { useBackLayer } from '../../../hooks/useBackLayer';
import { hasMouse } from '../../../utils/pointer';

/** Что стоит в правой колонке модалки, пока ничего не выбрано: с этого начинается любая партия. */
const DEFAULT_ENTRY_ID = 'quickstart';

const ReferenceView: React.FC<{
  kind: HelpReference['kind'];
  itemId: string | null;
  onShowAll: () => void;
  onLink: (target: GoalTarget) => void;
}> = ({ kind, itemId, onShowAll, onLink }) => {
  switch (kind) {
    case 'buildings':
      return <BuildingBrowser onlyId={itemId ?? undefined} onShowAll={onShowAll} onLink={onLink} />;
    case 'resources':
      return <ResourceBrowser onlyId={itemId ?? undefined} onShowAll={onShowAll} onLink={onLink} />;
    case 'technologies':
      return <TechBrowser />;
    case 'policies':
      return <PolicyBrowser />;
  }
};

/** Оглавление: разделы в порядке HELP_SECTIONS. */
const Contents: React.FC<{ entries: readonly HelpEntry[]; view: HelpPick | null; onPick: (view: HelpPick) => void }> = ({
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
            <HelpRow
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

/**
 * Сама справка без обёртки.
 *
 * ПОЧЕМУ РЕЖИМ — ПРОП, А НЕ МЕДИАЗАПРОС. Тот же компонент живёт и в модалке на весь экран, и в
 * боковой панели шириной ~400px. Медиазапрос `lg:` смотрит на ВЬЮПОРТ, а не на контейнер:
 * на десктопе 1920px он сработал бы и внутри боковой панели, разложив там две колонки — 288px
 * оглавления и ~110px на статью. Контейнерных запросов в проекте нет, поэтому режим задаёт
 * вызывающий, который единственный знает, сколько места он даёт.
 */
export const HelpBrowser: React.FC<{
  layout?: 'split' | 'stacked';
  /** С чего начать: статья раздела или то, что читали перед уходом по ссылке. */
  start?: Partial<HelpView> | null;
  /** Окно на F1: ссылка закрывает его, а место в справке остаётся за «‹» панели. */
  onLeave?: () => void;
}> = ({ layout = 'split', start, onLeave }) => {
  const [query, setQuery] = useState(start?.query ?? '');
  const [view, setView] = useState<HelpPick | null>(
    start?.entryId ? { entryId: start.entryId, itemId: start.itemId ?? null } : null,
  );
  /** Там, где колонка одна: на экране оглавление или статья. */
  const [showContents, setShowContents] = useState(!start?.entryId);
  /** Статью открыли из списка — «Назад» телефона сначала вернёт к нему. */
  const [fromList, setFromList] = useState(false);
  const [mouse] = useState(hasMouse);
  const input = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const startTop = useRef(start?.top ?? 0);

  const prestige = useGameStore(selectChapterPrestige);
  const { found, notes, search } = useHelpSearch(query);
  // Статьи о системах из будущих глав в оглавлении не показываются — как и сами системы.
  const visible = useMemo(() => HELP_ENTRIES.filter((entry) => prestige >= (entry.prestigeRequired ?? 0)), [prestige]);
  const active = HELP_ENTRIES.find((entry) => entry.id === (view?.entryId ?? DEFAULT_ENTRY_ID));
  const itemId = view?.itemId ?? null;

  const stacked = layout === 'stacked';
  useBackLayer(stacked && !showContents && fromList, () => setShowContents(true));

  // Вернулись по «‹» — на ту же строку статьи, а не в её начало.
  useLayoutEffect(() => {
    if (startTop.current > 0 && body.current) body.current.scrollTop = startTop.current;
    startTop.current = 0;
  }, []);

  /** Уходим в игру: запомнить, что читали и докуда. Из списка найденного — вернуть к нему, а не к статье рядом. */
  const leave = (go: () => void, fromContents = false) => {
    const ui = useUiStore.getState();
    const here = fromContents
      ? { entryId: null, itemId: null, query, top: 0 }
      : { entryId: active?.id ?? null, itemId, query, top: body.current?.scrollTop ?? 0 };
    if (onLeave) ui.openHelp(here);
    else ui.keepHelpView(here);
    go();
    onLeave?.();
  };

  const pick = (next: GoalTarget | HelpPick) => {
    if ('to' in next) {
      leave(() => followGoalLink({ target: next }), true);
      return;
    }
    setView(next);
    setFromList(true);
    setShowContents(false);
  };

  const follow = (target: GoalTarget) => {
    // В окне на F1 статьи листают, не закрывая его; в панели переход к другой статье — такой же шаг, как в раздел.
    if (target.to === 'help' && onLeave) {
      setView({ entryId: target.article, itemId: target.item ?? null });
      setShowContents(false);
      return;
    }
    leave(() => followGoalLink({ target }));
  };

  const resolve = (name: string, before: string): GoalTarget | null => {
    const link = linkOf(name, before);
    if (!link || (link.target.to === 'help' && link.target.article === active?.id)) return null;
    return canFollow(link, useGameStore.getState(), prestige) ? link.target : null;
  };

  const clear = () => {
    setQuery('');
    input.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      const result = search(query);
      const first = result && firstPick(result);
      if (first) pick(first);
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
              placeholder="Что ищете? Например: звук"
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
            <HelpResults found={found} notes={notes} view={view} onPick={pick} onAsk={() => leave(() => askInContact(query), true)} />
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
        <div ref={body} key={`${view?.entryId}:${itemId}`} className="min-h-0 flex-1 overflow-y-auto p-4">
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
                  onLink={follow}
                />
              ) : (
                <HelpMarkup source={active.body} resolve={resolve} onLink={follow} />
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

/** Модалка на F1 и на кнопку в интерфейсе. Открыт раздел — начинается со статьи о нём. */
export const HelpModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const [article] = useState(() => {
    const ui = useUiStore.getState();
    return sectionArticle(ui.section, ui);
  });
  return (
    <Modal open={isOpen} onClose={onClose} title="Справка" icon={<Book size={18} />} size="full" fixedHeight>
      <div className="h-full min-h-0">
        <HelpBrowser layout="split" start={article ? { entryId: article } : null} onLeave={onClose} />
      </div>
    </Modal>
  );
};

/** Раздел боковой панели. Панель узкая (~400px), поэтому здесь одна колонка с переключателем. */
export const HelpPanel: React.FC = () => {
  // Только время: своё место панель записывает сама, и перерисовывать её от этого незачем.
  const openedAt = useUiStore((s) => s.helpView?.at ?? 0);
  return (
    <div className="h-full min-h-0">
      <HelpBrowser key={openedAt} layout="stacked" start={useUiStore.getState().helpView} />
    </div>
  );
};
