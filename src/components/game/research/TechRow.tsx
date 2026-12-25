/**
 * СТРОКА ТЕХНОЛОГИИ (bigplan 73): название, цена и сколько ждать; по нажатию — что она откроет и вся дорога к ней
 * ссылками. Одна и та же в списке «Открыты для изучения» и в дереве.
 */
import { useGameStore } from '../../../features/gameStore';
import { formatNumber } from '../../../core/math/format';
import type { Technology, TechnologyId } from '../../../core/gameTypes';
import { getBuildingEmoji } from '../../../core/constants/buildingEmoji';
import { blueprintForTechnology, isBlueprintOwned } from '../../../core/constants/blueprints';
import { TECHNOLOGIES } from '../../../core/constants/technologies';
import { technologyLabel } from '../../../core/i18n/label';
import { techOpensText } from '../../../core/research/techOpens';
import { techPath, waitSeconds } from '../../../core/research/techPath';
import { formatTimeRemaining } from '../../../utils/contractHelpers';
import { GameIcon, IconText } from '../../ui/icons';
import { PlaceLink } from '../PlaceLink';

/** Сколько шагов дороги показать: у последних технологий их четыре десятка. */
const PATH_SHOWN = 6;

/**
 * Значок технологии — значок первого здания, которое она открывает. Своего значка у
 * технологии в данных нет, а «что я получу» читается по зданию лучше любой абстракции.
 */
function techIcon(tech: Technology): string {
  const building = tech.unlocks.buildings?.[0];
  return building ? getBuildingEmoji(building) : 'research';
}

/** «· ещё 1м 12с»; очки не прибывают — «· не хватает 1.2K». */
function waitText(cost: number, points: number, perSecond: number): string {
  const seconds = waitSeconds(cost, points, perSecond);
  if (seconds === 0) return '';
  return seconds === null ? ` · не хватает ${formatNumber(cost - points)}` : ` · ещё ${formatTimeRemaining(seconds)}`;
}

export function TechRow({
  tech,
  points,
  perSecond,
  open,
  onToggle,
  id,
  highlighted = false,
  main = false,
  showOpens = false,
}: {
  tech: Technology;
  points: number;
  perSecond: number;
  open: boolean;
  onToggle: () => void;
  /** Якорь: сюда прокручивает ссылка на технологию. */
  id?: string;
  highlighted?: boolean;
  /** Главная кнопка списка — одна, у первой строки. */
  main?: boolean;
  /** Сразу написать, что откроет, не дожидаясь нажатия. */
  showOpens?: boolean;
}) {
  const technologies = useGameStore((s) => s.research.technologies);
  const researchTechnology = useGameStore((s) => s.researchTechnology);
  const unlocked = Boolean(technologies[tech.id]);
  const blueprint = blueprintForTechnology(tech.id);
  const noBlueprint = !unlocked && blueprint !== undefined && !isBlueprintOwned(blueprint, useGameStore.getState());
  const blocked = !unlocked && (noBlueprint || tech.prerequisites.some((need) => !technologies[need]));
  const ready = !unlocked && !blocked && points >= tech.cost;
  const saving = !unlocked && !blocked && !ready;
  const opens = showOpens || open ? techOpensText(tech, useGameStore.getState().buildings) : null;

  return (
    <li
      id={id}
      className={`hud-tech rounded-md border transition-colors ${
        unlocked ? 'border-accent/40' : ready ? 'border-info/50' : 'border-edge'
      } ${highlighted ? 'ring-2 ring-inset ring-info' : ''}`}
      data-state={unlocked ? 'done' : ready ? 'ready' : blocked ? 'blocked' : 'saving'}
    >
      <div className="flex items-center gap-2.5 px-2 py-2">
        {/*
          Огонёк состояния — только в стиле «Стальной цех» (hud.css). Цвет = то же состояние, что
          data-state строки: на референсе огни у всех строк одинаковые, а здесь они что-то значат.
        */}
        <span className="hud-led" aria-hidden="true" />
        <span
          className={`hud-tech-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${
            unlocked ? 'border-accent/40 text-accent' : blocked ? 'border-edge text-content-muted' : 'border-edge text-info'
          }`}
        >
          <GameIcon icon={blocked ? 'lock' : techIcon(tech)} size={18} mono />
        </span>

        <button type="button" onClick={onToggle} aria-expanded={open} className="min-w-0 flex-1 text-left">
          <span className={`block text-[0.8125rem] font-semibold leading-snug ${blocked ? 'text-content-secondary' : 'text-content-primary'}`}>
            {tech.name}
          </span>
          {!unlocked && (
            <span className={`block text-[0.75rem] tabular-nums ${blocked ? 'text-content-muted' : 'text-content-secondary'}`}>
              {formatNumber(tech.cost)} ОИ
              {saving && waitText(tech.cost, points, perSecond)}
              {noBlueprint && ' · за чертежом'}
            </span>
          )}
          {/*
            Полоса — честный прогресс: сколько очков уже накоплено от цены. Первый вариант рисовал
            фиксированные 62 % и 18 %, и игрок видел «почти готово» там, где копить ещё полчаса.
          */}
          {saving && (
            <span className="hud-tech-meter mt-1 block h-1 overflow-hidden rounded-full bg-black/30">
              <span className="block h-full rounded-full bg-info" style={{ width: `${Math.round((points / tech.cost) * 100)}%` }} />
            </span>
          )}
        </button>

        {unlocked ? (
          <GameIcon icon="check_circle" size={20} className="shrink-0 text-accent" title="Изучено" />
        ) : ready ? (
          <button type="button" className={`${main ? 'btn-primary' : 'btn'} hud-touch shrink-0`} onClick={() => researchTechnology(tech.id)}>
            Изучить
          </button>
        ) : (
          <GameIcon icon={open ? 'expand_less' : 'chevron_right'} size={18} className="shrink-0 text-content-muted" />
        )}
      </div>

      {opens && !open && (
        // Отступ — на обёртке: на самом абзаце в нём показалась бы половина третьей строки.
        <div className="px-2 pb-2">
          <p className="line-clamp-2 text-[0.75rem] leading-snug text-content-muted">{opens}</p>
        </div>
      )}
      {open && (
        <div className="space-y-1.5 border-t border-edge px-2.5 py-2 text-[0.75rem] leading-snug">
          <p className="text-content-secondary">
            <IconText>{tech.description}</IconText>
          </p>
          {opens && <p className="text-content-secondary">{opens}</p>}
          {blocked && <Path id={tech.id} points={points} perSecond={perSecond} />}
        </div>
      )}
    </li>
  );
}

/** Вся дорога к закрытой технологии: что изучить по порядку, сколько это стоит и сколько ждать. */
function Path({ id, points, perSecond }: { id: TechnologyId; points: number; perSecond: number }) {
  const { steps, cost, blueprints } = techPath(id, useGameStore.getState());
  const before = steps.slice(0, -1);
  const shown = before.slice(0, PATH_SHOWN);
  const hidden = before.length - shown.length;
  return (
    <>
      {before.length > 0 && (
        <p className="text-content-primary">
          Сначала:{' '}
          {shown.map((step, i) => (
            <span key={step}>
              {i > 0 && ' → '}
              <PlaceLink target={{ to: 'technology', technologyId: step }}>{technologyLabel(step)}</PlaceLink>{' '}
              <span className="text-content-muted">{formatNumber(TECHNOLOGIES[step].cost)}</span>
            </span>
          ))}
          {hidden > 0 && ` → ещё ${hidden}`} → эта {formatNumber(TECHNOLOGIES[id].cost)}
          <span className="block text-content-secondary">
            Всего {formatNumber(cost)} ОИ{waitText(cost, points, perSecond) || ' — уже хватает'}
          </span>
        </p>
      )}
      {blueprints.length > 0 && (
        <p className="text-warning">
          {blueprints.length === 1 ? 'Нужен чертёж' : 'Нужны чертежи'}:{' '}
          {blueprints.map((bp, i) => (
            <span key={bp.id}>
              {i > 0 && ', '}
              <PlaceLink target={{ to: 'prestige', tab: 'blueprints' }}>{bp.name}</PlaceLink> за {bp.cost} QP
            </span>
          ))}
        </p>
      )}
    </>
  );
}
