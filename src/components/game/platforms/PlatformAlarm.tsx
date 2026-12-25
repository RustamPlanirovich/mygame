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

/** Раз в секунду, а не по подписке: платформы пересобирает каждый шаг. */
export function usePlatformAlarm(): Alarm | null {
  const now = useNowTicker(1000);
  return useMemo(() => {
    const { galaxies, buildings, fleet, politics, proceduralGalaxies } = useGameStore.getState();
    if (galaxies.platforms.length === 0) return null;
    return platformAlarm(platformViews(galaxies.platforms, platformBattleContext(buildings, fleet, politics.activePolicies, proceduralGalaxies.galaxies), now));
  }, [now]);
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
