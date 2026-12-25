/**
 * ДЕРЕВО ТЕХНОЛОГИЙ (bigplan 73): сверху «Открыты для изучения», ниже — эры, изученные свёрнуты.
 *
 * Раньше сюда приходили за одной-двумя доступными технологиями и искали их среди десятка изученных. Ссылка на
 * технологию (uiStore.techFocus) раскрывает её эру, прокручивает к ней и подсвечивает.
 */
import { useEffect, useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { useNowTicker } from '../../hooks/useNowTicker';
import { ERA_NAMES, TECHNOLOGIES } from '../../core/constants/technologies';
import { CHAPTERS, maxEraForPrestige, selectChapterPrestige } from '../../core/constants/chapters';
import { blueprintsAhead, technologiesNow } from '../../core/research/techPath';
import { techTreeEras } from '../../core/research/techTreeEras';
import { baseOutputMeter } from '../../core/systems/outputMeter';
import { technologyLabel } from '../../core/i18n/label';
import type { TechnologyId } from '../../core/gameTypes';
import { GameIcon } from '../ui/icons';
import { PlaceLink } from './PlaceLink';
import { TechRow } from './research/TechRow';

/** Значок эры в шапке карточки — по смыслу названия (ERA_NAMES). */
const ERA_ICON: Record<number, string> = {
  1: 'construction',
  2: 'factory',
  3: 'memory',
  4: 'shield',
  5: 'rocket_launch',
  6: 'galaxy',
  7: 'crown',
  8: 'megastructure',
  9: 'infinity',
};

/** Дальше этого список доступного закрыл бы собой дерево: дорогие всё равно ждут очков. */
const NOW_SHOWN = 5;
const HIGHLIGHT_MS = 2500;
const rowId = (id: string) => `tech-${id}`;

export function TechTreePanel() {
  const technologies = useGameStore((s) => s.research.technologies);
  const prestigeCount = useGameStore(selectChapterPrestige);
  /*
   * Эры старше потолка главы не показываются вообще (Scens/16, §1.2): «Мегаструктуры»
   * в первом забеге, где раздела мегаструктур нет, — это вопрос без ответа.
   */
  const maxEra = maxEraForPrestige(prestigeCount);
  // Очки растут пять раз в секунду, а строкам хватает одного: перерисовывать полсотни строк чаще незачем.
  useNowTicker(1000);
  const state = useGameStore.getState();
  const points = state.currency.researchPoints.toNumber();
  const perSecond = baseOutputMeter.research;

  // Свёрнутые эры и раскрытая строка — состояние просмотра, в сейв ему незачем.
  const [collapsed, setCollapsed] = useState<Record<number, boolean>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [allNow, setAllNow] = useState(false);
  /** Технология, к которой привела ссылка. Объект, а не id: второе нажатие обязано прокрутить снова. */
  const [found, setFound] = useState<{ id: TechnologyId } | null>(null);
  const [later, setLater] = useState<TechnologyId | null>(null);

  const focus = useUiStore((s) => s.techFocus);
  useEffect(() => {
    if (!focus) return;
    useUiStore.getState().clearTechFocus();
    const tech = TECHNOLOGIES[focus.technologyId as TechnologyId];
    if (!tech) return;
    // Технологии будущей главы в дереве нет: молча открыть его — значит отправить искать то, чего там нет.
    const hidden = tech.era > maxEra;
    setLater(hidden ? tech.id : null);
    if (hidden) return;
    setCollapsed((c) => ({ ...c, [tech.era]: false }));
    setExpanded(tech.id);
    setFound({ id: tech.id });
  }, [focus, maxEra]);
  useEffect(() => {
    if (!found) return;
    document.getElementById(rowId(found.id))?.scrollIntoView({ block: 'center' });
    const timer = setTimeout(() => setFound(null), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [found]);

  const now = technologiesNow(state);
  const shownNow = allNow ? now : now.slice(0, NOW_SHOWN);
  const blueprints = blueprintsAhead(state);
  const toggle = (key: string) => setExpanded((current) => (current === key ? null : key));

  /*
   * Внутри потолка главы видны все эры: каталог, карта галактик и чертежи называют технологии
   * из ещё не наступивших эр, и подсказка должна вести туда, где эта технология есть
   * (core/research/techTreeEras.ts). Ненаступившая эра по умолчанию свёрнута — экран не
   * захламляется сотней замков, а шапка говорит, после чего эра откроется.
   */
  const eras = techTreeEras(maxEra, technologies);

  return (
    <div className="space-y-4">
      {later && (
        <p className="rounded border border-warning/50 px-2.5 py-2 text-[0.75rem] leading-snug text-warning">
          «{technologyLabel(later)}» появится в дереве с главы {CHAPTERS.find((c) => c.maxEra >= TECHNOLOGIES[later].era)?.number}.
        </p>
      )}

      <section>
        {/* Не «Можно изучать сейчас»: в списке и те, на что ещё копить. Дешёвые, на которые уже хватает, — сверху (bigplan 77). */}
        <h3 className="mb-1.5 text-sm font-semibold text-content-primary">Открыты для изучения</h3>
        {now.length === 0 && (
          <p className="text-[0.75rem] text-content-secondary">
            {blueprints.length > 0 ? 'Дальше технологии закрыты чертежами.' : 'Всё, что открывает эта глава, изучено.'}
          </p>
        )}
        <ul className="space-y-1.5">
          {shownNow.map((id, i) => (
            <TechRow
              key={id}
              tech={TECHNOLOGIES[id]}
              points={points}
              perSecond={perSecond}
              open={expanded === `now:${id}`}
              onToggle={() => toggle(`now:${id}`)}
              main={i === 0}
              showOpens
            />
          ))}
        </ul>
        {now.length > NOW_SHOWN && (
          <button type="button" className="hud-touch mt-1 text-[0.75rem] font-semibold text-info" onClick={() => setAllNow(!allNow)}>
            {allNow ? 'Показать только дешёвые' : `Ещё ${now.length - NOW_SHOWN} — дороже`}
          </button>
        )}
        {blueprints.length > 0 && (
          <p className="mt-1.5 text-[0.75rem] leading-snug text-content-secondary">
            За чертежами:{' '}
            {blueprints.map((bp, i) => (
              <span key={bp.id}>
                {i > 0 && ', '}
                <PlaceLink target={{ to: 'prestige', tab: 'blueprints' }}>{bp.name}</PlaceLink> {bp.cost} QP
              </span>
            ))}
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-content-primary">Все технологии</h3>
        {eras.map(({ era, techs, done, open, opensAfter }) => {
          const complete = done === techs.length;
          // Пока игрок сам не трогал эру, раскрыта только та, что идёт: в изученной делать нечего, будущая закрыта.
          const isCollapsed = collapsed[era] ?? (!open || complete);
          return (
            <section key={era} className="hud-card overflow-hidden rounded-lg border border-edge bg-surface-2">
              <button
                type="button"
                onClick={() => setCollapsed((c) => ({ ...c, [era]: !isCollapsed }))}
                aria-expanded={!isCollapsed}
                className="flex w-full items-center gap-2.5 px-2.5 py-2 text-left hover:bg-white/[0.03]"
              >
                <GameIcon
                  icon={ERA_ICON[era] ?? 'research'}
                  size={18}
                  className={complete ? 'text-accent' : open ? 'text-info' : 'text-content-muted'}
                />
                <span className="min-w-0 flex-1">
                  <span className={`hud-heading block text-[0.8125rem] font-semibold leading-snug ${open ? 'text-content-primary' : 'text-content-secondary'}`}>
                    {ERA_NAMES[era] ?? `Эра ${era}`}
                  </span>
                  {!open && opensAfter.length > 0 && (
                    <span className="block text-[0.75rem] leading-snug text-content-muted">
                      Откроется после: {opensAfter.map((id) => `«${technologyLabel(id)}»`).join(', ')}
                    </span>
                  )}
                </span>
                <span className={`shrink-0 text-[0.75rem] tabular-nums ${complete ? 'text-accent' : 'text-content-muted'}`}>
                  {done} из {techs.length}
                </span>
                {/* Ненаступившая эра — погасший огонёк: у 'blocked' своего цвета в hud.css нет. */}
                <span className="hud-led" data-state={complete ? 'done' : open ? 'saving' : 'blocked'} aria-hidden="true" />
                <span className="hud-era-toggle flex items-center justify-center">
                  <GameIcon icon={isCollapsed ? 'expand_more' : 'expand_less'} size={18} className="text-content-muted" />
                </span>
              </button>

              {!isCollapsed && (
                <ul className="space-y-1.5 px-2 pb-2">
                  {techs.map((tech) => (
                    <TechRow
                      key={tech.id}
                      id={rowId(tech.id)}
                      tech={tech}
                      points={points}
                      perSecond={perSecond}
                      open={expanded === tech.id}
                      onToggle={() => toggle(tech.id)}
                      highlighted={found?.id === tech.id}
                    />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </section>
    </div>
  );
}
