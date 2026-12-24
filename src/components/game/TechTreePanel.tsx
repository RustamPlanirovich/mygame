import { useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { formatNumber } from '../../core/math/format.ts';
import {
  TECHNOLOGIES,
  ERA_NAMES,
  canResearchTechnology,
} from '../../core/constants/technologies';
import { getBuildingEmoji } from '../../core/constants/buildingEmoji';
import { GameIcon, IconText } from '../ui/icons';
import { maxEraForPrestige, selectChapterPrestige } from '../../core/constants/chapters';
import { blueprintForTechnology, isBlueprintOwned } from '../../core/constants/blueprints';
import { techTreeEras } from '../../core/research/techTreeEras';
import { technologyLabel } from '../../core/i18n/label';
import { techOpensText } from '../../core/research/techOpens';
import type { Technology, TechnologyId } from '../../core/gameTypes';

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

/** «Эра 1: Восстановление» → номер отдельно, название отдельно: в шапке они разного веса. */
function splitEraName(era: number): { num: string; title: string } {
  const [num, ...rest] = (ERA_NAMES[era] ?? `Эра ${era}`).split(': ');
  return { num, title: rest.join(': ') || num };
}

/**
 * Значок технологии — значок первого здания, которое она открывает. Своего значка у
 * технологии в данных нет, а «что я получу» читается по зданию лучше любой абстракции.
 */
function techIcon(tech: Technology): string {
  const building = tech.unlocks.buildings?.[0];
  return building ? getBuildingEmoji(building) : 'research';
}

export function TechTreePanel() {
  const research = useGameStore((s) => s.research);
  const researchPoints = useGameStore((s) => s.currency.researchPoints);
  const researchTechnology = useGameStore((s) => s.researchTechnology);
  const prestigeCount = useGameStore(selectChapterPrestige);
  /*
   * Эры старше потолка главы не показываются вообще (Scens/16, §1.2): «Мегаструктуры»
   * в первом забеге, где раздела мегаструктур нет, — это вопрос без ответа.
   */
  const maxEra = maxEraForPrestige(prestigeCount);
  const rp = researchPoints.toNumber();

  // Свёрнутые эры и раскрытая строка — состояние просмотра, в сейв ему незачем.
  const [collapsed, setCollapsed] = useState<Record<number, boolean>>({});
  const [expanded, setExpanded] = useState<string | null>(null);

  /*
   * Внутри потолка главы видны все эры: каталог, карта галактик и чертежи называют технологии
   * из ещё не наступивших эр, и подсказка должна вести туда, где эта технология есть
   * (core/research/techTreeEras.ts). Ненаступившая эра по умолчанию свёрнута — экран не
   * захламляется сотней замков, а шапка говорит, после чего эра откроется.
   */
  const eras = techTreeEras(maxEra, research.technologies);

  return (
    <div className="space-y-2.5">
      {eras.map(({ era, techs: eraTechs, done, open: eraOpen, opensAfter }) => {
        const complete = done === eraTechs.length;
        // Пока игрок сам не сворачивал и не раскрывал эру, она свёрнута ровно до того, как наступит.
        const isCollapsed = collapsed[era] ?? !eraOpen;
        const { num, title } = splitEraName(era);

        return (
          <section key={era} className="hud-card overflow-hidden rounded-lg border border-edge bg-surface-2">
            <button
              type="button"
              onClick={() => setCollapsed((c) => ({ ...c, [era]: !isCollapsed }))}
              aria-expanded={!isCollapsed}
              className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-white/[0.03]"
            >
              <GameIcon
                icon={ERA_ICON[era] ?? 'research'}
                size={18}
                className={complete ? 'text-accent' : eraOpen ? 'text-info' : 'text-content-muted'}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-3xs uppercase tracking-wider text-content-faint">{num}</span>
                <span
                  className={`hud-heading block truncate text-sm font-bold uppercase tracking-wide ${
                    eraOpen ? 'text-content-primary' : 'text-content-muted'
                  }`}
                >
                  {title}
                </span>
                {!eraOpen && opensAfter.length > 0 && (
                  <span className="mt-0.5 flex items-center gap-1 text-2xs text-content-muted">
                    <GameIcon icon="lock" size={12} className="shrink-0" />
                    <span className="truncate">
                      Откроется после: {opensAfter.map((id) => `«${technologyLabel(id)}»`).join(', ')}
                    </span>
                  </span>
                )}
              </span>
              <span className={`font-mono text-xs tabular-nums ${complete ? 'text-accent' : 'text-content-muted'}`}>
                {done}/{eraTechs.length}
              </span>
              {/* Ненаступившая эра — погасший огонёк: у 'blocked' своего цвета в hud.css нет. */}
              <span
                className="hud-led"
                data-state={complete ? 'done' : eraOpen ? 'saving' : 'blocked'}
                aria-hidden="true"
              />
              <span className="hud-era-toggle flex items-center justify-center">
                <GameIcon icon={isCollapsed ? 'expand_more' : 'expand_less'} size={18} className="text-content-muted" />
              </span>
            </button>

            {!isCollapsed && (
              <ul className="space-y-1.5 px-2 pb-2">
                {eraTechs.map((tech) => (
                  <TechRow
                    key={tech.id}
                    tech={tech}
                    rp={rp}
                    unlockedTechs={research.technologies}
                    open={expanded === tech.id}
                    onToggle={() => setExpanded((id) => (id === tech.id ? null : tech.id))}
                    onResearch={() => researchTechnology(tech.id)}
                  />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

function TechRow({
  tech,
  rp,
  unlockedTechs,
  open,
  onToggle,
  onResearch,
}: {
  tech: Technology;
  rp: number;
  unlockedTechs: Record<TechnologyId, boolean>;
  open: boolean;
  onToggle: () => void;
  onResearch: () => void;
}) {
  const unlocked = Boolean(unlockedTechs[tech.id]);
  // Технология за квантовым чертежом: показывается, но не исследуется без него.
  const blueprint = blueprintForTechnology(tech.id);
  const blueprintLocked = Boolean(blueprint) && !isBlueprintOwned(blueprint!, useGameStore.getState());
  const opensText = open ? techOpensText(tech, useGameStore.getState().buildings) : null;
  const missingPrereqs = tech.prerequisites.filter((prereq) => !unlockedTechs[prereq]);
  const blocked = !unlocked && (missingPrereqs.length > 0 || blueprintLocked);
  const canResearch = !unlocked && !blueprintLocked && canResearchTechnology(tech.id, unlockedTechs, rp);

  /*
   * Полоса — честный прогресс: изученная заполнена, доступная показывает, сколько очков уже
   * накоплено от цены. Первый вариант рисовал фиксированные 62 % и 18 % — красиво и неправда:
   * игрок видел «почти готово» у технологии, до которой копить ещё полчаса.
   */
  const progress = unlocked ? 1 : blocked ? 0 : tech.cost > 0 ? Math.min(1, rp / tech.cost) : 1;
  const status = unlocked
    ? 'изучено'
    : tech.cost > 0
      ? `${formatNumber(Math.min(rp, tech.cost))} / ${formatNumber(tech.cost)} ОИ`
      : 'базовая';

  return (
    <li
      className={`hud-tech rounded-md border transition-colors ${
        unlocked
          ? 'border-mint-400/40 bg-mint-400/[0.06]'
          : canResearch
            ? 'border-azure-400/45 bg-azure-400/[0.05]'
            : 'border-edge bg-surface-3/60'
      } ${blocked ? 'opacity-60' : ''}`}
      data-state={unlocked ? 'done' : canResearch ? 'ready' : blocked ? 'blocked' : 'saving'}
    >
      <div className="flex items-center gap-2.5 px-2 py-2">
        {/*
          Огонёк состояния — только в стиле «Стальной цех» (hud.css). Цвет = то же состояние, что
          data-state строки: на референсе огни у всех строк одинаковые, а здесь они что-то значат.
        */}
        <span className="hud-led" aria-hidden="true" />
        <span
          className={`hud-tech-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-md border ${
            unlocked ? 'border-mint-400/40 text-accent' : 'border-edge text-info'
          }`}
        >
          <GameIcon icon={blocked ? 'lock' : techIcon(tech)} size={18} mono />
        </span>

        <button type="button" onClick={onToggle} aria-expanded={open} className="min-w-0 flex-1 text-left">
          <span className="flex items-baseline justify-between gap-2">
            <span className={`truncate text-xs font-semibold ${unlocked ? 'text-content-primary' : 'text-content-secondary'}`}>
              {tech.name}
            </span>
            <span className={`shrink-0 font-mono text-3xs tabular-nums ${unlocked ? 'text-accent' : 'text-content-faint'}`}>
              {status}
            </span>
          </span>
          <span className="hud-tech-meter mt-1.5 block h-1.5 overflow-hidden rounded-full bg-black/30">
            <span
              className={`block h-full rounded-full transition-[width] duration-300 ${unlocked ? 'bg-accent' : 'bg-info'}`}
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </span>
        </button>

        {unlocked ? (
          <GameIcon icon="check_circle" size={22} className="shrink-0 text-accent" title="Изучено" />
        ) : canResearch ? (
          <button type="button" className="btn btn-primary btn-xs shrink-0" onClick={onResearch}>
            Изучить
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggle}
            aria-label={open ? 'Свернуть' : 'Подробнее'}
            className="flex h-7 w-5 shrink-0 items-center justify-center text-content-muted"
          >
            <GameIcon icon={open ? 'expand_less' : 'chevron_right'} size={18} />
          </button>
        )}
      </div>

      {open && (
        <div className="space-y-1 border-t border-edge-subtle px-3 py-2 text-[11px]">
          <div className="text-content-muted">
            <IconText>{tech.description}</IconText>
          </div>
          {opensText && (
            <div className="text-2xs text-info">
              <GameIcon icon="🏗️" /> {opensText}
            </div>
          )}
          {!unlocked && missingPrereqs.length > 0 && (
            <div className="text-2xs text-danger">
              <GameIcon icon="🔒" /> Требуется: {missingPrereqs.map((id) => TECHNOLOGIES[id].name).join(', ')}
            </div>
          )}
          {!unlocked && blueprintLocked && blueprint && (
            <div className="text-2xs text-warning">
              <GameIcon icon="🔒" /> Чертёж «{blueprint.name}» за {blueprint.cost} QP — панель «Престиж»
            </div>
          )}
          {!unlocked && !blocked && rp < tech.cost && (
            <div className="text-2xs text-warning">
              <GameIcon icon="⚠️" /> Не хватает очков исследований: ещё {formatNumber(tech.cost - rp)}
            </div>
          )}
        </div>
      )}
    </li>
  );
}
