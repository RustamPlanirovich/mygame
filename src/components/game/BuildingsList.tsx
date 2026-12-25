/**
 * «ЗДАНИЯ» БЕЗ ВЫБРАННОЙ КЛЕТКИ: что стоит, что простаивает и что строится (bigplan 73).
 *
 * Раздел звался «Инспектор» и без клетки показывал одну строку «Выберите клетку на карте». Теперь это
 * список стоящих зданий по видам: сперва те, что простаивают, с причиной и ссылкой туда, где её
 * устраняют. Название ведёт карту к зданиям по кругу, «Выделить все» отдаёт их полосе массовых
 * действий — раньше для этого нужны были Shift и Alt, а на телефоне их нет.
 */
import { useEffect, useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { openTile } from '../../features/goalNavigation';
import { clearRuins, ruinRefundText } from '../../features/ruins';
import { useUiStore, type BuildingsFilter } from '../../features/uiStore';
import { selectBuildings, showBuildingTile } from '../../features/mapNavigation';
import { getBuildingEmoji } from '../../core/constants/buildingEmoji';
import { BUILDING_MODES } from '../../core/gameTypes.buildings';
import type { DepositType, GridState } from '../../core/gameTypes';
import { formatTime } from '../../core/math/format';
import { countModes, modeOf } from '../../core/systems/bulkSettings';
import {
  baseRoster,
  brokenCount,
  platformRoster,
  rosterJobs,
  type RosterGroup,
  type RosterJob,
} from '../../core/systems/buildingRoster';
import { endingDeposits, type EndingDeposit } from '../../core/systems/depositLife';
import { requiredDepositForBuilding } from '../../core/systems/deposits';
import { fieldProduction, liveProductionGraph } from '../../core/systems/liveProduction';
import { baseOutputMeter } from '../../core/systems/outputMeter';
import { modesLine, outputsByBuilding, rosterLine } from '../../core/systems/rosterFacts';
import { isUpgradeUseful } from '../../core/systems/upgradeUse';
import { Fold } from '../ui';
import { GameIcon } from '../ui/icons';
import { ProblemText } from './building/ProblemText';
import { VeinNext } from './building/VeinNext';

/** Раз в секунду: список обходит все клетки, а меняется он медленнее, чем идёт шаг игры. */
const REFRESH_MS = 1000;
/** «Улучшить все» запускает работы сотнями — дальние никто не читает. */
const MAX_JOBS = 50;

interface Roster {
  groups: RosterGroup[];
  jobs: RosterJob[];
  /** Вид → «ур. 2–18 · Руда +12.3/с» и «форсаж ×6». */
  facts: Map<string, { line: string; modes: string }>;
  /** Жилы, от которых осталось меньше десятой части. */
  ending: EndingDeposit[];
  onPlatform: boolean;
  now: number;
}

function readRoster(): Roster {
  const state = useGameStore.getState();
  const platform = state.galaxies.platforms.find((p) => p.id === state.galaxies.activePlatformId);
  const groups = platform ? platformRoster(platform) : baseRoster(state, baseOutputMeter.stopped);
  const grid: GridState = (platform ?? state).grid;
  // Ставки платформы её тик не публикует, режимов у её зданий нет: там — только уровни.
  const outputs = platform ? undefined : outputsByBuilding(liveProductionGraph(state));
  // Кто стоит целиком, тот в живом графе то с полной ставкой, то с нулём: берём мощность и говорим «без простоя».
  const capacity = platform ? undefined : outputsByBuilding(fieldProduction(state));
  const useful = new Set((platform ?? state).buildings.filter(isUpgradeUseful).map((b) => b.id));
  return {
    groups,
    facts: new Map(groups.map(({ buildingId, keys, stuck }) => {
      const idle = stuck.length === keys.length;
      return [buildingId, {
        line: rosterLine(
          useful.has(buildingId) ? keys.map((key) => grid.tileLevels?.[key] ?? 1) : [],
          (idle ? capacity : outputs)?.get(buildingId),
          idle,
        ),
        modes: platform ? '' : modesLine(countModes(grid, keys)),
      }];
    })),
    ending: platform ? [] : endingDeposits(state, baseOutputMeter),
    jobs: rosterJobs((platform ?? state).grid, (platform ?? state).buildings),
    onPlatform: platform !== undefined,
    now: Date.now(),
  };
}

/**
 * На каком здании вида остановился «Показать». Не в состоянии компонента: на телефоне раздел закрывается
 * после каждого показа, и счёт начинался бы заново — всегда первое здание.
 */
const shownIndex = new Map<string, number>();

/**
 * Название — ссылка на место, как все ссылки игры. Отдельной кнопки «Показать» нет: вдвоём с «Выделить все» они
 * занимали половину панели, и причина простоя ломалась на пять строк.
 */
function ShowLink({ id, name, keys }: { id: string; name: string; keys: string[] }) {
  const [step, setStep] = useState<number | null>(null);
  const many = keys.length > 1;
  return (
    <button
      type="button"
      className="hud-touch inline-flex min-w-0 flex-1 items-center gap-1.5 text-left text-sm font-semibold"
      title={many ? 'Показать на карте. Нажмите ещё раз — покажет следующее' : 'Открыть здание'}
      onClick={() => {
        // Одно здание листать не с чем: карта подъезжала, а открывать его приходилось вторым нажатием (bigplan 77).
        if (!many) {
          openTile(keys[0]);
          return;
        }
        const next = ((shownIndex.get(id) ?? -1) + 1) % keys.length;
        shownIndex.set(id, next);
        setStep(next);
        showBuildingTile(keys[next]);
      }}
    >
      <span className="min-w-0">
        <span className="place-link">
          {name}
          <span aria-hidden="true"> ▸</span>
        </span>
        {many && (
          <span className="whitespace-nowrap text-[12px] font-normal tabular-nums text-content-muted">
            {' '}
            {step === null ? `×${keys.length}` : `${Math.min(step, keys.length - 1) + 1} из ${keys.length}`}
          </span>
        )}
      </span>
    </button>
  );
}

const ROW = 'border-b border-edge-subtle py-1.5 text-[12px] leading-snug last:border-0';
const HEAD = 'flex min-h-[30px] items-center gap-2';
/** Под названием, а не под значком: причина — во всю остальную ширину. */
const UNDER = 'pl-[26px]';

/**
 * Причина простоя. Стоят не все здания вида — «2 из 6» само ведёт к этим двум: название листает и работающие.
 */
function IssueLine({ group, issue, total, onPlatform, onCleared }: {
  group: RosterGroup;
  issue: RosterGroup['issues'][number];
  total: number;
  onPlatform: boolean;
  onCleared: (deposit: DepositType, buildingId: string) => void;
}) {
  const { problem, keys } = issue;
  const deposit = requiredDepositForBuilding(group.buildingId);
  const show = () => {
    const id = `${problem.kind}:${group.buildingId}`;
    const next = ((shownIndex.get(id) ?? -1) + 1) % keys.length;
    shownIndex.set(id, next);
    showBuildingTile(keys[next]);
  };
  const ruined = problem.kind === 'ruined';
  // Долю бросает кубик при разборе, поэтому сумма — от и до; считаем, только пока строка на экране.
  const refund = ruined ? ruinRefundText(keys) : '';
  return (
    <div className={`${UNDER} ${problem.kind === 'off' ? 'text-content-muted' : 'text-warning'}`}>
      <p>
        {keys.length < total && (
          <>
            <button type="button" className="place-link" title="Показать на карте" onClick={show}>
              {keys.length} из {total}
              <span aria-hidden="true"> ▸</span>
            </button>{' '}
          </>
        )}
        <ProblemText problem={problem} onPlatform={onPlatform} spot={{ key: keys[0], name: group.name }} />
      </p>
      {ruined && deposit && !onPlatform && (
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            className="btn hud-touch px-2.5 py-1 text-[12px]"
            onClick={() => {
              clearRuins(keys);
              onCleared(deposit, group.buildingId);
            }}
          >
            Разобрать{keys.length > 1 && ` ${keys.length}`}
          </button>
          <span className="min-w-0 text-content-muted">
            {refund && <>вернётся {refund}. </>}
            <VeinNext deposit={deposit} buildingId={group.buildingId} />
          </span>
        </div>
      )}
    </div>
  );
}

function GroupRow({ group, keys, line, modes, onPlatform, withIssues, listId, onCleared }: {
  group: RosterGroup;
  /** Клетки, о которых строка: при отборе — не все здания вида. */
  keys: string[];
  line: string;
  modes: string;
  onPlatform: boolean;
  withIssues: boolean;
  listId: string;
  onCleared: (deposit: DepositType, buildingId: string) => void;
}) {
  return (
    <li className={ROW}>
      <div className={HEAD}>
        <GameIcon icon={getBuildingEmoji(group.buildingId)} size={18} className="shrink-0 text-content-muted" />
        <ShowLink id={`${listId}:${group.buildingId}`} name={group.name} keys={keys} />
        {keys.length > 1 && (
          <button
            type="button"
            className="btn hud-touch shrink-0 px-2.5 py-1 text-[12px]"
            title="Выделить на карте: их можно улучшить, перевести в другой режим, выключить или снести разом"
            onClick={() => selectBuildings(keys)}
          >
            Выделить все
          </button>
        )}
      </div>
      {(line || modes) && (
        <p className={`${UNDER} tabular-nums text-content-muted`}>
          {line}
          {line && modes && ' · '}
          {modes && <span className="text-content-secondary">{modes}</span>}
        </p>
      )}
      {withIssues && group.issues.map((issue) => (
        <IssueLine
          key={`${issue.problem.kind}:${'resource' in issue.problem ? issue.problem.resource : ''}`}
          group={group}
          issue={issue}
          total={keys.length}
          onPlatform={onPlatform}
          onCleared={onCleared}
        />
      ))}
    </li>
  );
}

/** Жилы на исходе — по времени: о конце жилы узнавали, когда добытчик уже встал (bigplan 77). */
function EndingFold({ rows }: { rows: EndingDeposit[] }) {
  if (rows.length === 0) return null;
  return (
    <Fold title={`Жила скоро кончится · ${rows.length}`} note={`через ${formatTime(rows[0].seconds)}`}>
      <ul className="text-[12px] leading-snug">
        {rows.slice(0, MAX_JOBS).map((row) => (
          <li key={row.key} className="flex items-center justify-between gap-2 border-b border-edge-subtle py-1 last:border-0">
            <button type="button" className="place-link hud-touch text-left" onClick={() => openTile(row.key)}>
              {row.name}
              <span aria-hidden="true"> ▸</span>
            </button>
            <span className="shrink-0 tabular-nums text-content-muted">через {formatTime(row.seconds)}</span>
          </li>
        ))}
      </ul>
    </Fold>
  );
}

function JobRow({ job, now }: { job: RosterJob; now: number }) {
  return (
    <li className={ROW}>
      <div className={HEAD}>
        <GameIcon icon={getBuildingEmoji(job.buildingId)} size={18} className="shrink-0 text-content-muted" />
        <ShowLink id={job.key} name={job.name} keys={[job.key]} />
      </div>
      <p className={`${UNDER} tabular-nums text-content-muted`}>
        {job.toLevel ? `улучшение до ур. ${job.toLevel}` : 'стройка'} ·{' '}
        {job.finishAt > now ? `через ${formatTime(Math.ceil((job.finishAt - now) / 1000))}` : 'готово'}
      </p>
    </li>
  );
}

export function BuildingsList() {
  const [{ groups, jobs, facts, ending, onPlatform, now }, setRoster] = useState(readRoster);
  const platformId = useGameStore((s) => s.galaxies.activePlatformId);
  const tiles = useGameStore((s) => s.grid.tiles);
  useEffect(() => {
    setRoster(readRoster());
    const id = window.setInterval(() => setRoster(readRoster()), REFRESH_MS);
    return () => window.clearInterval(id);
  }, [platformId, tiles]);

  const openSection = useUiStore((s) => s.open);
  // Простаивает что-то не по воле игрока — с этого и начинаем: за этим сюда и приходят.
  const [filter, setFilter] = useState<BuildingsFilter>(() => (groups.some((g) => brokenCount(g) > 0) ? 'stuck' : 'all'));
  // Пришли по ссылке «держит: 11 зданий вне энергосети» или «Здания в форсаже» — отбор называет она.
  const focus = useUiStore((s) => s.buildingsFocus);
  useEffect(() => {
    if (!focus) return;
    setFilter(focus.filter);
    useUiStore.setState({ buildingsFocus: null });
  }, [focus]);
  /** Разобранная руина из списка уходит, а вопрос «куда теперь» остаётся. */
  const [cleared, setCleared] = useState<{ deposit: DepositType; buildingId: string } | null>(null);
  const tileSettings = useGameStore((s) => s.grid.tileSettings);

  const total = groups.reduce((sum, g) => sum + g.keys.length, 0);
  const stuck = groups.reduce((sum, g) => sum + g.stuck.length, 0);
  const filters: { id: BuildingsFilter; label: string; count: number }[] = [
    // «Стоят 0» читали как «построено 0» (bigplan 77).
    { id: 'stuck', label: 'Простаивают', count: stuck },
    { id: 'busy', label: 'В работе', count: jobs.length },
    { id: 'all', label: 'Все', count: total },
  ];
  const mode = filter === 'overclock' || filter === 'economy' ? filter : null;
  const keysOf = (group: RosterGroup): string[] => {
    if (mode) return group.keys.filter((key) => modeOf(tileSettings, key) === mode);
    return filter === 'stuck' ? group.stuck : group.keys;
  };
  const shown = groups.map((group) => ({ group, keys: keysOf(group) })).filter(({ keys }) => keys.length > 0);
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
      <div className="mb-1 grid grid-cols-[1.35fr_1.1fr_1fr] gap-1.5">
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

      {mode && (
        <div className="flex items-center justify-between gap-2 py-1 text-sm text-content-primary">
          <span>
            Режим «{BUILDING_MODES[mode].name}» ·{' '}
            <span className="tabular-nums">{shown.reduce((sum, { keys }) => sum + keys.length, 0)}</span>
          </span>
          <button type="button" className="btn hud-touch px-2.5 py-1 text-[12px]" onClick={() => setFilter('all')}>
            Показать все
          </button>
        </div>
      )}
      {cleared && !onPlatform && (
        <p className="py-1.5 text-[12px] leading-snug text-content-secondary">
          Разобрано. <VeinNext deposit={cleared.deposit} buildingId={cleared.buildingId} />
        </p>
      )}

      {empty ? (
        <p className="py-4 text-sm text-content-muted">
          {filter === 'busy' ? 'Сейчас ничего не строится и не улучшается.' : mode ? 'В этом режиме никого нет.' : 'Все здания работают.'}
        </p>
      ) : (
        <ul>
          {filter === 'busy'
            ? jobs.slice(0, MAX_JOBS).map((job) => <JobRow key={job.key} job={job} now={now} />)
            : shown.map(({ group, keys }) => (
                <GroupRow
                  key={group.buildingId}
                  group={group}
                  keys={keys}
                  // Уровни и выпуск — всего вида: рядом с «в форсаже ×2» из пятнадцати они были бы чужими.
                  line={mode && keys.length < group.keys.length ? '' : (facts.get(group.buildingId)?.line ?? '')}
                  modes={mode ? '' : (facts.get(group.buildingId)?.modes ?? '')}
                  onPlatform={onPlatform}
                  withIssues={!mode}
                  listId={filter}
                  onCleared={(deposit, buildingId) => {
                    setCleared({ deposit, buildingId });
                    setRoster(readRoster());
                  }}
                />
              ))}
        </ul>
      )}
      {filter === 'busy' && jobs.length > MAX_JOBS && (
        <p className="py-2 text-[12px] text-content-muted">и ещё {jobs.length - MAX_JOBS} — закончатся позже</p>
      )}

      {filter !== 'busy' && <EndingFold rows={ending} />}

      <p className="mt-2 text-[12px] leading-snug text-content-muted">
        Можно и нажать здание на карте
        <span className="hidden [@media(hover:hover)]:inline">
          . Несколько сразу — Shift + нажатие или рамка с Alt, снять выделение — Esc
        </span>
      </p>
    </div>
  );
}
