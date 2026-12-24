/**
 * «ЗДАНИЯ» БЕЗ ВЫБРАННОЙ КЛЕТКИ: что стоит, что простаивает и что строится (bigplan 73).
 *
 * Раздел звался «Инспектор» и без клетки показывал одну строку «Выберите клетку на карте». Теперь это
 * список стоящих зданий по видам: сперва те, что простаивают, с причиной и ссылкой туда, где её
 * устраняют. «Показать» ведёт карту к зданиям по кругу, «Выделить все» отдаёт их полосе массовых
 * действий — раньше для этого нужны были Shift и Alt, а на телефоне их нет.
 */
import { useEffect, useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { followIcarusLink } from '../../features/icarusLinks';
import { openTile } from '../../features/goalNavigation';
import { selectBuildings, showBuildingTile } from '../../features/mapNavigation';
import { supplyLink } from '../../features/supplyLinks';
import { getBuildingEmoji } from '../../core/constants/buildingEmoji';
import type { ResourceType } from '../../core/gameTypes';
import { resourceLabel } from '../../core/i18n/label';
import { formatTime } from '../../core/math/format';
import {
  baseRoster,
  brokenCount,
  platformRoster,
  rosterJobs,
  type RosterGroup,
  type RosterJob,
  type RosterProblem,
} from '../../core/systems/buildingRoster';
import { supplyAdvice } from '../../core/systems/supplyAdvice';
import { GameIcon } from '../ui/icons';
import { PlaceLink } from './PlaceLink';

/** Раз в секунду: список обходит все клетки, а меняется он медленнее, чем идёт шаг игры. */
const REFRESH_MS = 1000;
/** «Улучшить все» запускает работы сотнями — дальние никто не читает. */
const MAX_JOBS = 50;

interface Roster {
  groups: RosterGroup[];
  jobs: RosterJob[];
  onPlatform: boolean;
  now: number;
}

function readRoster(): Roster {
  const state = useGameStore.getState();
  const platform = state.galaxies.platforms.find((p) => p.id === state.galaxies.activePlatformId);
  return {
    groups: platform ? platformRoster(platform) : baseRoster(state),
    jobs: rosterJobs((platform ?? state).grid, (platform ?? state).buildings),
    onPlatform: platform !== undefined,
    now: Date.now(),
  };
}

/** Чего нет — и куда за этим идти. Идти некуда — совет словами: ссылка в никуда хуже текста. */
function MissingInput({ resource }: { resource: ResourceType }) {
  const advice = supplyAdvice(resource, useGameStore.getState());
  const link = supplyLink(advice.place);
  const name = resourceLabel(resource);
  if (!link) return <>нет сырья: {name}. {advice.text}</>;
  return (
    <>
      нет сырья:{' '}
      <button type="button" className="place-link" title={advice.text} onClick={() => followIcarusLink(link.target)}>
        {name}
        <span aria-hidden="true"> ▸</span>
      </button>
    </>
  );
}

/** Причина простоя. Названное в ней — нажимается. */
function ProblemText({ problem, onPlatform }: { problem: RosterProblem; onPlatform: boolean }) {
  switch (problem.kind) {
    case 'ruined':
      return <>жила выработана — здание можно только снести</>;
    case 'unpowered':
      // У платформы сеть общая: дело не в расстоянии до генератора, а в нехватке.
      if (onPlatform) return <>нет энергии</>;
      return (
        <>
          вне энергосети: <PlaceLink target={{ to: 'building', buildingId: 'generator_mk1' }}>поставить генератор</PlaceLink>
        </>
      );
    case 'no_deposit':
      return <>стоит не на своей жиле</>;
    case 'off':
      return <>выключено</>;
    case 'input':
      return problem.resource ? <MissingInput resource={problem.resource} /> : <>нет сырья</>;
    case 'full':
      if (!problem.resource) return <>склад полон</>;
      return (
        <>
          склад полон: <PlaceLink target={{ to: 'warehouse' }}>{resourceLabel(problem.resource)}</PlaceLink>
        </>
      );
  }
}

type Filter = 'stuck' | 'busy' | 'all';

/**
 * На каком здании вида остановился «Показать». Не в состоянии компонента: на телефоне раздел закрывается
 * после каждого показа, и счёт начинался бы заново — всегда первое здание.
 */
const shownIndex = new Map<string, number>();

function ShowButton({ id, keys }: { id: string; keys: string[] }) {
  const [step, setStep] = useState<number | null>(null);
  return (
    <button
      type="button"
      className="btn hud-touch shrink-0 px-2.5 py-1 text-[12px]"
      title={keys.length > 1 ? 'Нажмите ещё раз — покажет следующее' : undefined}
      onClick={() => {
        const next = ((shownIndex.get(id) ?? -1) + 1) % keys.length;
        shownIndex.set(id, next);
        setStep(next);
        showBuildingTile(keys[next]);
      }}
    >
      Показать
      {step !== null && keys.length > 1 && (
        <span className="ml-1 tabular-nums text-content-muted">
          {Math.min(step, keys.length - 1) + 1}/{keys.length}
        </span>
      )}
    </button>
  );
}

const ROW = 'flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-edge-subtle py-2 last:border-0';

function GroupRow({ group, filter, onPlatform }: { group: RosterGroup; filter: Filter; onPlatform: boolean }) {
  const keys = filter === 'stuck' ? group.stuck : group.keys;
  return (
    <li className={ROW}>
      <div className="flex min-w-[160px] flex-1 items-start gap-2">
        <GameIcon icon={getBuildingEmoji(group.buildingId)} size={18} className="mt-0.5 shrink-0 text-content-muted" />
        <div className="min-w-0 flex-1 text-[12px] leading-snug">
          <button
            type="button"
            className="text-left text-sm font-semibold text-content-primary hover:underline"
            title="Открыть здание"
            onClick={() => openTile(keys[0])}
          >
            {group.name} <span className="font-normal tabular-nums text-content-muted">×{keys.length}</span>
          </button>
          {group.issues.map(({ problem, keys: stuck }) => (
            <p key={`${problem.kind}:${'resource' in problem ? problem.resource : ''}`} className={problem.kind === 'off' ? 'text-content-muted' : 'text-warning'}>
              {stuck.length < keys.length && `${stuck.length} из ${keys.length}: `}
              <ProblemText problem={problem} onPlatform={onPlatform} />
            </p>
          ))}
        </div>
      </div>
      <div className="ml-auto flex shrink-0 gap-1.5">
        <ShowButton id={`${filter}:${group.buildingId}`} keys={keys} />
        {keys.length > 1 && (
          <button
            type="button"
            className="btn hud-touch shrink-0 px-2.5 py-1 text-[12px]"
            title="Выделить на карте: их можно улучшить, выключить или снести разом"
            onClick={() => selectBuildings(keys)}
          >
            Выделить все
          </button>
        )}
      </div>
    </li>
  );
}

function JobRow({ job, now }: { job: RosterJob; now: number }) {
  return (
    <li className={ROW}>
      <GameIcon icon={getBuildingEmoji(job.buildingId)} size={18} className="shrink-0 text-content-muted" />
      <div className="min-w-0 flex-1 text-[12px] leading-snug">
        <button
          type="button"
          className="text-left text-sm font-semibold text-content-primary hover:underline"
          title="Открыть здание"
          onClick={() => openTile(job.key)}
        >
          {job.name}
        </button>
        <p className="tabular-nums text-content-muted">
          {job.toLevel ? `улучшение до ур. ${job.toLevel}` : 'стройка'} ·{' '}
          {job.finishAt > now ? `через ${formatTime(Math.ceil((job.finishAt - now) / 1000))}` : 'готово'}
        </p>
      </div>
      <button
        type="button"
        className="btn hud-touch shrink-0 px-2.5 py-1 text-[12px]"
        onClick={() => showBuildingTile(job.key)}
      >
        Показать
      </button>
    </li>
  );
}

export function BuildingsList() {
  const [{ groups, jobs, onPlatform, now }, setRoster] = useState(readRoster);
  const platformId = useGameStore((s) => s.galaxies.activePlatformId);
  const tiles = useGameStore((s) => s.grid.tiles);
  useEffect(() => {
    setRoster(readRoster());
    const id = window.setInterval(() => setRoster(readRoster()), REFRESH_MS);
    return () => window.clearInterval(id);
  }, [platformId, tiles]);

  const openSection = useUiStore((s) => s.open);
  // Простаивает что-то не по воле игрока — с этого и начинаем: за этим сюда и приходят.
  const [filter, setFilter] = useState<Filter>(() => (groups.some((g) => brokenCount(g) > 0) ? 'stuck' : 'all'));

  const total = groups.reduce((sum, g) => sum + g.keys.length, 0);
  const stuck = groups.reduce((sum, g) => sum + g.stuck.length, 0);
  const filters: { id: Filter; label: string; count: number }[] = [
    { id: 'stuck', label: 'Стоят', count: stuck },
    { id: 'busy', label: 'В работе', count: jobs.length },
    { id: 'all', label: 'Все', count: total },
  ];
  const shown = filter === 'stuck' ? groups.filter((g) => g.stuck.length > 0) : groups;
  const empty = filter === 'busy' ? jobs.length === 0 : shown.length === 0;

  if (total === 0) {
    return (
      <div className="text-sm text-content-muted">
        <p>Зданий пока нет.</p>
        <button type="button" className="btn btn-primary hud-touch mt-3" onClick={() => openSection('build')}>
          Открыть «Строительство»
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-1 grid grid-cols-3 gap-1.5">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`btn hud-touch whitespace-nowrap px-1 py-1.5 text-[12px] ${filter === f.id ? 'btn-primary' : ''}`}
          >
            {f.label} <span className="tabular-nums">{f.count}</span>
          </button>
        ))}
      </div>

      {empty ? (
        <p className="py-4 text-sm text-content-muted">
          {filter === 'busy' ? 'Сейчас ничего не строится и не улучшается.' : 'Все здания работают.'}
        </p>
      ) : (
        <ul>
          {filter === 'busy'
            ? jobs.slice(0, MAX_JOBS).map((job) => <JobRow key={job.key} job={job} now={now} />)
            : shown.map((group) => (
                <GroupRow key={group.buildingId} group={group} filter={filter} onPlatform={onPlatform} />
              ))}
        </ul>
      )}
      {filter === 'busy' && jobs.length > MAX_JOBS && (
        <p className="py-2 text-[12px] text-content-muted">и ещё {jobs.length - MAX_JOBS} — закончатся позже</p>
      )}

      <p className="mt-2 text-[12px] leading-snug text-content-muted">
        или нажмите здание на карте
        <span className="hidden [@media(hover:hover)]:inline">
          . Несколько сразу — Shift + нажатие или рамка с Alt, снять выделение — Esc
        </span>
      </p>
    </div>
  );
}
