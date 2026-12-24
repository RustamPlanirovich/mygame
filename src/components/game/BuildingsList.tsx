/**
 * «ЗДАНИЯ» БЕЗ ВЫБРАННОЙ КЛЕТКИ: что стоит и что простаивает (bigplan 73).
 *
 * Раздел звался «Инспектор» и без клетки показывал одну строку «Выберите клетку на карте». Теперь это
 * список стоящих зданий по видам: сперва те, что простаивают, с причиной. «Показать» ведёт карту к
 * зданию, «Выделить все» отдаёт их полосе массовых действий — раньше для этого нужны были Shift и Alt,
 * а на телефоне их нет.
 */
import { useEffect, useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { showBuildingTile } from '../../features/mapNavigation';
import { RESOURCE_LABEL } from '../../core/constants/labels';
import { getBuildingEmoji } from '../../core/constants/buildingEmoji';
import { baseRoster, platformRoster, type RosterGroup, type RosterProblem } from '../../core/systems/buildingRoster';
import { GameIcon } from '../ui/icons';

/** Раз в секунду: список обходит все клетки, а меняется он медленнее, чем идёт шаг игры. */
const REFRESH_MS = 1000;

function readRoster(): RosterGroup[] {
  const state = useGameStore.getState();
  const platform = state.galaxies.platforms.find((p) => p.id === state.galaxies.activePlatformId);
  return platform ? platformRoster(platform) : baseRoster(state);
}

function problemText(problem: RosterProblem): string {
  switch (problem.kind) {
    case 'ruined':
      return 'жила выработана';
    case 'unpowered':
      return 'нет энергии';
    case 'no_deposit':
      return 'стоит не на своей жиле';
    case 'off':
      return 'выключено';
    case 'input':
      return problem.resource ? `нет сырья: ${RESOURCE_LABEL[problem.resource]}` : 'нет сырья';
    case 'full':
      return problem.resource ? `склад полон: ${RESOURCE_LABEL[problem.resource]}` : 'склад полон';
  }
}

type Filter = 'all' | 'stuck' | 'busy';

export function BuildingsList() {
  const [groups, setGroups] = useState(readRoster);
  const platformId = useGameStore((s) => s.galaxies.activePlatformId);
  const tiles = useGameStore((s) => s.grid.tiles);
  useEffect(() => {
    setGroups(readRoster());
    const id = window.setInterval(() => setGroups(readRoster()), REFRESH_MS);
    return () => window.clearInterval(id);
  }, [platformId, tiles]);

  const openSection = useUiStore((s) => s.open);
  const setSelectedTiles = useUiStore((s) => s.setSelectedTiles);
  const [filter, setFilter] = useState<Filter>('all');

  const total = groups.reduce((sum, g) => sum + g.keys.length, 0);
  const stuck = groups.reduce((sum, g) => sum + g.stuck, 0);
  const busy = groups.reduce((sum, g) => sum + g.busy, 0);
  const filters: { id: Filter; label: string; count: number }[] = [
    { id: 'all', label: 'Все', count: total },
    { id: 'stuck', label: 'Стоят без дела', count: stuck },
    { id: 'busy', label: 'Строятся', count: busy },
  ];
  const shown = groups.filter((g) => filter === 'all' || (filter === 'stuck' ? g.stuck > 0 : g.busy > 0));

  if (total === 0) {
    return (
      <div className="text-sm text-content-muted">
        <p>Зданий пока нет.</p>
        <button type="button" className="btn btn-primary mt-3" onClick={() => openSection('build')}>
          Открыть «Строительство»
        </button>
      </div>
    );
  }

  return (
    <div>
      <p className="mb-2 text-xs text-content-muted">Нажмите здание на карте — откроются его числа и кнопки.</p>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            disabled={f.id !== 'all' && f.count === 0}
            onClick={() => setFilter(f.id)}
            className={`btn btn-xs hud-touch ${filter === f.id ? 'btn-primary' : ''}`}
          >
            {f.label} · {f.count}
          </button>
        ))}
      </div>

      <ul className="flex flex-col gap-1">
        {shown.map((group) => (
          <li
            key={group.buildingId}
            className="rounded-md border px-2 py-1.5"
            style={{ borderColor: 'var(--edge)', background: 'var(--surface-2)' }}
          >
            <div className="flex items-center gap-2">
              <GameIcon icon={getBuildingEmoji(group.buildingId)} size={16} className="shrink-0 text-content-muted" />
              <span className="min-w-0 flex-1 text-xs font-semibold leading-snug text-content-primary">
                {group.name} <span className="font-mono font-normal text-content-muted">×{group.keys.length}</span>
              </span>
              <button
                type="button"
                className="btn btn-xs hud-touch shrink-0"
                onClick={() => showBuildingTile(group.keys[0])}
              >
                Показать
              </button>
              {group.keys.length > 1 && (
                <button
                  type="button"
                  className="btn btn-xs hud-touch shrink-0"
                  title="Выделить на карте все здания этого вида: их можно выключить или снести разом"
                  onClick={() => {
                    setSelectedTiles(group.keys);
                    showBuildingTile(group.keys[0], { keepPanel: true });
                  }}
                >
                  Выделить все
                </button>
              )}
            </div>
            {(group.problem || group.busy > 0) && (
              <div className="mt-0.5 pl-6 text-2xs leading-snug">
                {group.problem && (
                  <span className={group.problem.kind === 'off' ? 'text-content-muted' : 'text-danger'}>
                    {group.stuck < group.keys.length ? `${group.stuck} из ${group.keys.length}: ` : ''}
                    {problemText(group.problem)}
                  </span>
                )}
                {group.busy > 0 && (
                  <span className="text-content-muted">
                    {group.problem ? ' · ' : ''}строится: {group.busy}
                  </span>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
