/**
 * ЧТО И КОГДА СКАЗАТЬ О ВОЛНЕ (bigplan 73).
 *
 * Красный тост приходил на каждую волну базы и каждую волну платформы — и на те, что отбивались сами.
 * Через час такое перестают читать, и настоящая беда терялась среди них. Тревога теперь — только когда
 * расчёт говорит, что оборона не держит, и она называет цену: сколько потеряет корпус или через сколько
 * погибнет платформа. Спокойную волну показывает строка в шапке (attackLine.ts) и карточка платформы.
 */

import { platformTitle } from '../i18n/label';
import type { Notification } from '../gameTypes';
import { plural } from '../i18n/plural';
import { formatMultiplier } from '../math/format';
import { waveVerdict } from './defenseAdvice';
import type { PlatformThreat } from './platformDefense';
import type { NextWave } from './waveForecast';

export type WaveNotice = Pick<Notification, 'type' | 'title' | 'message' | 'section'>;

/** «2 минуты», «90 секунд» — в предложении, а не на часах. */
export function spokenTime(seconds: number): string {
  const whole = Math.round(seconds);
  if (whole > 0 && whole % 60 === 0) return `${whole / 60} ${plural(whole / 60, 'минуту', 'минуты', 'минут')}`;
  return `${whole} ${plural(whole, 'секунду', 'секунды', 'секунд')}`;
}

/**
 * Первая оборона готова — и волна больше не ждёт конца отсрочки. Отсчёт молча прыгал с семи минут на две,
 * и это читалось как поломка. `share` — какая часть врагов придёт.
 */
export function firstWaveNotice({ turrets, seconds, share }: { turrets: number; seconds: number; share: number }): WaveNotice {
  const times = Math.round(1 / share);
  const when = spokenTime(seconds);
  return {
    type: 'info',
    title: turrets > 0 ? 'Турель готова' : 'Щит готов',
    message:
      times > 1
        ? `Учебная волна через ${when}, врагов в ${times} ${plural(times, 'раз', 'раза', 'раз')} меньше обычного. С обороной отсрочка кончилась: дальше волны пойдут одна за другой.`
        : `Первая волна через ${when}, сразу в полном составе. С обороной отсрочка кончилась: дальше волны пойдут одна за другой.`,
  };
}

/** Волна у базы началась. `null` — оборона держит, и тревожить незачем. */
export function baseWaveNotice(
  forecast: NextWave | null,
  { turrets, shields, fleetLine }: { turrets: number; shields: number; fleetLine: string },
): WaveNotice | null {
  if (!forecast || forecast.verdict === 'holds') return null;
  if (turrets === 0 && shields === 0 && !fleetLine) {
    return {
      type: 'warning',
      title: '☠️ База без обороны',
      message:
        'Началась атака, а на базе нет ни турелей, ни щитов — весь урон идёт прямо по базе. ' +
        'Постройте «Турель Mk.I» (стреляет) или «Щитовой Модуль Mk.I» (принимает урон на себя).',
      section: 'combat',
    };
  }
  return {
    type: 'attack',
    title: '⚔️ База не удержит волну',
    message: `Сила волны ${formatMultiplier(forecast.power)}. ${waveVerdict(forecast)} Сейчас турелей ${turrets}, щитов ${shields}. ${fleetLine}`.trim(),
    section: 'combat',
  };
}

/** Волна у платформы. Босс — редкость с добычей, о нём говорим и спокойно. */
export function platformWaveNotice(
  threat: PlatformThreat,
  { name, count, boss, turrets }: { name: string; count: number; boss: boolean; turrets: number },
): WaveNotice | null {
  const who = boss ? 'Босс' : `${count} ${plural(count, 'враг', 'врага', 'врагов')}`;
  if (threat.level === 'losing' || threat.level === 'undefended') {
    const seconds = Math.ceil(threat.secondsToDestruction ?? 0);
    const advice =
      threat.level === 'losing'
        ? 'Отправьте корабли или добавьте турели.'
        : turrets > 0
          ? 'Турели без энергии: поставьте электростанцию или отправьте корабли.'
          : 'Стрелять нечем: поставьте турели или отправьте корабли.';
    return {
      type: 'attack',
      title: '⚔️ Платформа не удержится',
      message: `${who} у платформы «${name}». До разрушения около ${seconds} с. ${advice}`,
      section: 'platforms',
    };
  }
  return boss
    ? { type: 'info', title: 'Босс у платформы', message: `${platformTitle(name)}: оборона справится.`, section: 'platforms' }
    : null;
}
