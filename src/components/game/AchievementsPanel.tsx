/**
 * «ДОСТИЖЕНИЯ» (bigplan 73): ближайшие три → невзятые по темам; взятые — отдельной вкладкой, одной строкой.
 * Что куда попадает, решает core/systems/achievementList.ts.
 */
import { useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { ACHIEVEMENTS } from '../../core/constants/achievements';
import { SANDBOX_RULES, isSandboxMap } from '../../core/constants/maps';
import { createAchievementMeter, unmetCondition } from '../../utils/achievementsHelpers';
import type { AchievementCategory } from '../../core/gameTypes';
import { rewardLabel, wholeNumber } from '../../core/i18n/rewardLabel';
import { D, formatNumber } from '../../core/math/format';
import { whenText } from '../../core/i18n/saveTexts';
import {
  achievementRows,
  activeByCategory,
  doneAchievements,
  nearestAchievements,
  shareOf,
  type AchievementRow,
  type AchievementView,
} from '../../core/systems/achievementList';
import { useNowTicker } from '../../hooks/useNowTicker';
import { Fold, Meter, Tabs } from '../ui';
import { GameIcon, IconText } from '../ui/icons';

const CATEGORY_NAMES: Record<AchievementCategory, string> = {
  construction: 'Строительство',
  production: 'Производство',
  research: 'Исследования',
  combat: 'Бой',
  // Было «Исследование» — рядом с «Исследования» их не различали, а внутри одни галактики и платформы.
  exploration: 'Космос',
  economy: 'Экономика',
  special: 'Особые',
};

/** Здания и технологии считают штуками: «3 / 10», а не «3.00 / 10.0»; крупное — как везде. */
const count = (n: number): string => (n < 1000 ? wholeNumber(n) : formatNumber(D(n)));

/** Невзятое: что сделать, сколько осталось и что за это дадут. */
function ActiveRow({ row }: { row: AchievementRow }) {
  const { achievement, progress, unmet } = row;
  const reward = rewardLabel(achievement.reward);
  return (
    <div className="flex items-start gap-2 rounded-md border border-edge bg-surface-3 px-3 py-2">
      <span className="mt-0.5 shrink-0 text-lg text-content-muted">
        <GameIcon icon={achievement.icon} />
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 text-sm font-semibold text-content-primary">{achievement.name}</span>
          {progress && (
            <span className="shrink-0 text-xs tabular-nums text-content-secondary">
              {count(progress.current)} / {count(progress.target)}
            </span>
          )}
        </div>
        <p className="text-xs text-content-secondary">
          <IconText>{achievement.description}</IconText>
        </p>
        {progress && <Meter value={shareOf(row)} />}
        {unmet && <p className="text-xs text-warning">Мешает: {unmet}</p>}
        {reward && <p className="text-xs text-content-muted">Награда: {reward}</p>}
      </div>
    </div>
  );
}

function DoneRow({ row, now }: { row: AchievementRow; now: number }) {
  const { achievement, unlockedAt } = row;
  const reward = rewardLabel(achievement.reward);
  return (
    <div className="flex items-baseline gap-2 border-b border-edge py-1.5 last:border-b-0">
      <span className="shrink-0 self-center text-success">
        <GameIcon icon={achievement.icon} />
      </span>
      <div className="min-w-0 flex-1">
        <span className="text-sm text-content-primary">{achievement.name}</span>
        <p className="text-xs text-content-muted">
          <IconText>{achievement.description}</IconText>
          {reward && ` · ${reward}`}
        </p>
      </div>
      <span className="shrink-0 text-xs tabular-nums text-content-muted">{whenText(unlockedAt, now)}</span>
    </div>
  );
}

export default function AchievementsPanel() {
  const [view, setView] = useState<AchievementView>('active');
  const unlocked = useGameStore((s) => s.achievements.unlocked);
  const inSandbox = useGameStore((s) => isSandboxMap(s.maps.currentMapId));
  // Раз в секунду, а не на каждый шаг игры: измеритель обходит все клетки базы, а полоска столько не проходит.
  const now = useNowTicker(1000);

  /*
   * Полоса прогресса меряется тем же измерителем, что и выдача (аудит 12.2026, п. 195); снимок
   * стора — свежий на каждую перерисовку.
   */
  const state = useGameStore.getState();
  const rows = achievementRows(ACHIEVEMENTS, unlocked, createAchievementMeter(state), (a) => unmetCondition(state, a));
  const nearest = nearestAchievements(rows);
  const done = doneAchievements(rows);
  const { groups, hidden } = activeByCategory(rows);

  const views = [
    { id: 'active' as const, label: 'В работе', badge: rows.length - done.length },
    { id: 'done' as const, label: 'Полученные', badge: done.length },
    { id: 'all' as const, label: 'Все', badge: rows.length },
  ];

  return (
    <div className="space-y-3 p-3">
      <Tabs items={views} value={view} onChange={setView} />
      {inSandbox && <p className="text-xs text-warning">{SANDBOX_RULES}</p>}

      {view === 'active' && nearest.length > 0 && (
        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-content-primary">Ближе всего</h3>
          {nearest.map((row) => (
            <ActiveRow key={row.achievement.id} row={row} />
          ))}
        </section>
      )}

      {view !== 'done' && (
        <div>
          {groups.map(({ category, rows: list }) => (
            <Fold key={category} title={CATEGORY_NAMES[category]} note={list.length} defaultOpen={view === 'all'}>
              <div className="space-y-1.5 pb-2">
                {list.map((row) => (
                  <ActiveRow key={row.achievement.id} row={row} />
                ))}
              </div>
            </Fold>
          ))}
          {hidden > 0 && (
            <p className="border-t border-edge pt-2 text-xs text-content-muted">
              Скрытых — {hidden}: что для них сделать, станет ясно, когда получится.
            </p>
          )}
        </div>
      )}

      {view !== 'active' && (
        <section>
          {view === 'all' && done.length > 0 && <h3 className="text-sm font-semibold text-content-primary">Полученные</h3>}
          {done.length === 0 && view === 'done' && <p className="text-xs text-content-muted">Пока ни одного.</p>}
          {done.map((row) => (
            <DoneRow key={row.achievement.id} row={row} now={now} />
          ))}
        </section>
      )}

      <p className="text-xs text-content-muted">Награда за достижение приходит сама.</p>
    </div>
  );
}
