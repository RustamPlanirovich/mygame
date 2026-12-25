/**
 * ТРЕВОГА ПЛАТФОРМЫ В ШАПКЕ И В МЕНЮ (bigplan 77).
 *
 * О гибнущей платформе говорила одна плашка на пять секунд, а две минуты до гибели экран молчал: в шапке шёл отсчёт
 * волны у базы. Кнопка висит, пока платформу можно спасти, и ведёт прямо на неё.
 */
import { useMemo } from 'react';
import { platformAlarm, type PlatformAlarm as Alarm } from '../../../core/systems/platformCard';
import { platformBattleContext, platformViews } from '../../../core/systems/platformSafety';
import { useGameStore } from '../../../features/gameStore';
import { goToPlatform } from '../../../features/platformNavigation';
import { useNowTicker } from '../../../hooks/useNowTicker';

/** Одно на шапку, меню и быструю панель: прогноз боя каждой платформы трижды в секунду не считаем. */
let known: { second: number; alarm: Alarm | null } | null = null;

function alarmAt(now: number): Alarm | null {
  const second = Math.floor(now / 1000);
  if (known?.second !== second) {
    const { galaxies, buildings, fleet, politics, proceduralGalaxies } = useGameStore.getState();
    const alarm =
      galaxies.platforms.length === 0
        ? null
        : platformAlarm(platformViews(galaxies.platforms, platformBattleContext(buildings, fleet, politics.activePolicies, proceduralGalaxies.galaxies), now));
    known = { second, alarm };
  }
  return known.alarm;
}

/** Раз в секунду, а не по подписке: платформы пересобирает каждый шаг. */
export function usePlatformAlarm(): Alarm | null {
  const now = useNowTicker(1000);
  return useMemo(() => alarmAt(now), [now]);
}

export function PlatformAlarmButton() {
  const alarm = usePlatformAlarm();
  if (!alarm) return null;
  return (
    <button
      type="button"
      className="hud-alarm flex h-full items-center px-2"
      title="Платформе нужна помощь. Клик: перейти на неё"
      onClick={() => goToPlatform(alarm.id)}
    >
      <span className="badge badge-danger whitespace-nowrap tabular-nums">
        <span className="uppercase">{alarm.name}</span> · {alarm.text}
      </span>
    </button>
  );
}

/** Точка, а не число: числа в меню — «что забрать». */
export function PlatformAlarmDot() {
  return usePlatformAlarm() ? <span role="img" aria-label="Платформе нужна помощь" className="h-2 w-2 shrink-0 rounded-full bg-danger" /> : null;
}
