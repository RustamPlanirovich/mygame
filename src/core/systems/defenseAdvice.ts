/**
 * СОВЕТ ОБОРОНЫ: ВЫДЕРЖИТ ЛИ БАЗА СЛЕДУЮЩУЮ ВОЛНУ И ВЛЕЗАЕТ ЛИ ТУРЕЛЬ В НАКОПИТЕЛЬ.
 *
 * Волны растут вместе с угрозой (waveThreat.ts, bigplan 72), и «турели есть» больше не значит «хватит».
 * Прогон следующей волны — в waveForecast.ts, здесь он превращается в слова: раздел «Бой», шапка и ИКАР
 * говорят одно и то же. Ниже — вторая половина совета (bigplan 71).
 *
 * Энергией платят разом, поэтому цена выше вместимости — это «никогда», а не «подкопите». Первая
 * турель (450 ⚡) в стартовые 500 входит, вторая (531) и щит (650) — уже нет, и игрок, которому ИКАР
 * и экран атаки советовали именно их, видел отказ без объяснения. Кто советует, тот и называет
 * недостающий конденсатор; когда накопитель вырос, подсказка исчезает сама.
 */

import type { GameState } from '../gameTypes';
import { plural } from '../i18n/plural';
import { formatCountdown, formatMultiplier, formatNumber, formatPercent, formatPrice } from '../math/format';
import { BASE_SHIELD_ID, BASE_TURRET_ID, type DefenseWorks } from './baseDefenseStatus';
import { buildingCostMultiplierOf, nextCopyCost } from './buildingPrice';
import { formatPoints } from './confirmTexts';
import type { NextWave, WaveOutlook } from './waveForecast';
import { isCleanWave, type WaveReport } from './waveThreat';

/** Здание, которое поднимает накопитель и доступно с первой минуты. */
export const BATTERY_ID = 'battery_mk1';

export type DefenseAdviceInput = Pick<GameState, 'buildings' | 'politics' | 'prestige' | 'maps' | 'resources'>;

const ADVISED: { id: string; label: string }[] = [
  { id: BASE_TURRET_ID, label: 'турель' },
  { id: BASE_SHIELD_ID, label: 'щит' },
];

/** Чего не хватает накопителю для турели и щита. `null` — всё, что советуют, в него влезает. */
export function defenseStorageHint(state: DefenseAdviceInput): string | null {
  const battery = state.buildings.find((b) => b.id === BATTERY_ID);
  const perBattery = battery?.productionMultipliers?.energy?.toNumber() ?? 0;
  if (!battery || perBattery <= 0) return null;

  const capacity = state.resources.energy.max.toNumber();
  const multiplier = buildingCostMultiplierOf(state);
  const gaps = ADVISED.flatMap(({ id, label }) => {
    const building = state.buildings.find((b) => b.id === id);
    const cost = building ? (nextCopyCost(building, multiplier).energy?.toNumber() ?? 0) : 0;
    return cost > capacity ? [{ label, cost, batteries: Math.ceil((cost - capacity) / perBattery) }] : [];
  });
  if (gaps.length === 0) return null;

  const needs = gaps.map(({ label, cost, batteries }, i) =>
    `на ${label} (${formatPrice(cost)} ⚡) ${
      i === 0
        ? `${plural(batteries, 'нужен', 'нужны', 'нужно')} ещё ${batteries} × «${battery.name}»`
        : `— ${batteries}`
    }`,
  );
  return `Накопитель держит ${formatNumber(capacity)} ⚡: ${needs.join(', ')}.`;
}

/**
 * Чем кончится следующая волна. Расчёт — по средней волне, поэтому «около». Сколько врагов долетит, не
 * говорим: «прорвутся 10 из 10» при потере в один процент пугало впустую (bigplan 73).
 */
export function waveVerdict({ verdict, hullLost, armed }: WaveOutlook): string {
  if (verdict === 'holds') return armed ? 'Обороны хватает: отобьётся без потерь.' : 'Эту волну база переживёт и без обороны.';
  const lost = `корпус потеряет около ${formatPoints(Math.ceil(hullLost))}`;
  if (!armed) return `Обороны нет: ${lost}. Нужны турель или щит.`;
  return verdict === 'leaks'
    ? `Обороны впритык: ${lost}.`
    : `Обороны не хватит: ${lost}. Нужно больше турелей и щитов.`;
}

/**
 * Первая строка «Боя» — ответ одной фразой, крупно (bigplan 73). Причина и чего не хватает — ниже, числами и
 * кнопками: совет «нужно больше турелей» словами рядом с кнопкой «+ Турель» был бы сказан дважды.
 */
export function waveHeadline({ verdict, hullLost, armed }: WaveOutlook): string {
  if (verdict === 'holds') return armed ? 'Выдержит без потерь' : 'Переживёт и без обороны';
  const lost = `корпус потеряет ≈\u00a0${formatPoints(Math.ceil(hullLost))}`;
  return `${armed ? (verdict === 'leaks' ? 'Впритык' : 'Не выдержит') : 'Обороны нет'}: ${lost}`;
}

/**
 * То же о волне, которая идёт сейчас, — в «Бою» и на плашке над картой. У плашки были свои слова, и «ОБОРОНА НЕ ДЕРЖИТ»
 * висело зелёным, пока шапка писала «держим» (bigplan 77).
 */
export function currentWaveHeadline({ verdict, hullLost, armed }: WaveOutlook): string {
  if (verdict === 'holds') return armed ? 'Оборона держит' : 'Корпус выдержит и без обороны';
  const lost = `корпус потеряет ≈\u00a0${formatPoints(Math.ceil(hullLost))}`;
  return `${armed ? (verdict === 'leaks' ? 'Впритык' : 'Оборона не держит') : 'Обороны нет'}: ${lost}`;
}

/**
 * Что строится и успеет ли к волне (bigplan 77). Без этой строки три поставленные турели не были видны в «Бою» вовсе:
 * казалось, что постройка не удалась. `fighting` — волна уже идёт, и стройка поможет только следующей.
 */
export function worksLine({ turrets, shields, readyAt, inTime }: DefenseWorks, now: number, fighting: boolean): string {
  const total = turrets + shields;
  const what = [
    turrets > 0 && `${turrets} ${plural(turrets, 'турель', 'турели', 'турелей')}`,
    shields > 0 && `${shields} ${plural(shields, 'щит', 'щита', 'щитов')}`,
  ].filter(Boolean).join(' и ');
  const verb = total === 1 ? 'Строится' : 'Строятся';
  const left = `через ${formatCountdown(Math.max(0, readyAt - now))}`;
  const ready = total === 1 ? 'будет в строю' : 'все будут в строю';
  if (fighting) return `${verb} ${what}: ${ready} ${left}, к следующей волне.`;
  if (inTime === total) return `${verb} ${what}: ${ready} ${left}, до волны. Ответ выше — уже с ${total === 1 ? 'этим зданием' : 'ними'}.`;
  if (inTime === 0) return `${verb} ${what}: ${ready} ${left}, к этой волне не ${plural(total, 'успеет', 'успеют', 'успеют')}.`;
  return `${verb} ${what}: к волне ${plural(inTime, 'успеет', 'успеют', 'успеют')} ${inTime}, последнее здание — ${left}.`;
}

/** Почему волна такая, а не другая. */
export function threatReason({ chapter, threat, share }: NextWave): string {
  if (share < 1) return `Учебная волна: придёт ${formatPercent(share, 0)} врагов. Дальше — больше, до полной.`;
  if (threat < 0) return `Угроза ${threat}: корпус задевали, и волны слабее обычных. Отобьёте чисто — вернутся к обычным.`;
  if (threat === 0) return 'Угроза 0: обычная волна. Отобьёте без потерь — следующая будет сильнее.';
  return `Глава ${chapter}, угроза ${threat}: +1 за каждую волну без потерь, вниз — если корпус задет.`;
}

/** Чем кончилась прошлая. */
export function lastWaveLine({ power, lostShare, threatBefore, threatAfter, credits }: WaveReport): string {
  const result = isCleanWave(lostShare)
    ? 'отбита без потерь'
    : lostShare >= 1
      ? 'корпус разбит'
      : `корпус потерял ${formatPercent(lostShare, 0)}`;
  const reward = credits.gt(0) ? ` · +${formatNumber(credits)} ₡` : '';
  const threat = threatAfter === threatBefore ? '' : ` · угроза ${threatBefore} → ${threatAfter}`;
  return `Прошлая волна ${formatMultiplier(power)}: ${result}${reward}${threat}`;
}
