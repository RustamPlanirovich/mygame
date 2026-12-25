/**
 * УГРОЗА: ПОЧЕМУ СЛЕДУЮЩАЯ ВОЛНА У БАЗЫ СИЛЬНЕЕ ИЛИ СЛАБЕЕ (bigplan 72).
 *
 * ЧТО БЫЛО. Волна не зависела ни от чего: на 979-й атаке прилетали те же 11 врагов по 12–34 HP, что
 * и в первой главе. Три турели закрывали оборону навсегда, а корабли за сотни тысяч у базы были
 * украшением. И обратное: одна турель — всё, что велит построить первая глава, — сбивает троих из
 * десяти, и новичок неделями жил с разбитым корпусом и половиной выпуска.
 *
 * ПРАВИЛО. Угроза — счётчик забега. Волна отбита без потерь — она на единицу выше; корпус задет —
 * ниже, и тем заметнее, чем больше он потерял. Поэтому сила сама находит оборону игрока: потолка нет,
 * а в разбитой базе никто не застревает — даже ночью, когда чинить некому. Ниже нуля угроза значит
 * послабление: волна слабее паспортной. Без обороны послабления нет — иначе не строить её вовсе
 * было бы выгоднее, чем строить.
 *
 * Рост — корень, а не прямая: волны идут каждые две минуты, это тридцать в час, а седьмая глава
 * длится десятки часов. Глава множит РОСТ, а не саму волну: после престижа поле пустое, и первые
 * волны любой главы обязана держать стартовая турель.
 *
 * Волны платформ — другая система: там силу задаёт галактика (`platformWaves.ts`).
 */

import type Decimal from 'break_eternity.js';
import type { GameState } from '../gameTypes';
import type { StoryState } from '../constants/chapters';
import { currentChapter, storyPrestigeOf } from '../constants/chapters';
import { WAVE_INTERVAL_SECONDS, isFirstRun, softWaveShare } from '../constants/combatParams';
import { D } from '../math/format';
import { balanceNumber } from '../tuning/balance';

const GROUP = 'Бой';
const SECTION = 'Рост волн';

export const THREAT_GROWTH = balanceNumber({
  key: 'combat.threat_growth',
  group: GROUP,
  section: SECTION,
  label: 'Рост силы волны с угрозой',
  hint: 'Сила = 1 + это число × номер главы × (√(угроза + сглаживание) − √сглаживание). 0 — волны не растут',
  default: 0.1,
  min: 0,
  max: 10,
  step: 0.01,
});
const THREAT_WARMUP = balanceNumber({
  key: 'combat.threat_warmup',
  group: GROUP,
  section: SECTION,
  label: 'Сглаживание первых волн',
  hint: 'Чем больше, тем ровнее растут первые волны забега. При нуле первая же победа даёт самый большой скачок',
  default: 9,
  min: 0,
  max: 10000,
  step: 1,
});
const WAVE_DAMAGE_EXPONENT = balanceNumber({
  key: 'combat.wave_damage_exponent',
  group: GROUP,
  section: SECTION,
  label: 'Как урон врага растёт с силой волны',
  hint: 'Урон = паспортный × сила в этой степени; прочность растёт прямо с силой. 1 — наравне, 0 — урон не растёт. Прочность базы всегда одна',
  default: 0.5,
  min: 0,
  max: 1,
  step: 0.05,
});
/*
 * Громила, сбитый у самого корпуса, успевает снять единицу-другую прочности. Считать это поражением
 * значило бы снижать угрозу за бой, который игрок назвал бы чистым.
 */
const WAVE_SCRATCH = balanceNumber({
  key: 'combat.wave_scratch',
  group: GROUP,
  section: SECTION,
  label: 'Царапина, которая не считается потерей',
  hint: 'Доля прочности корпуса: волна с меньшим уроном отбита чисто',
  default: 0.03,
  min: 0,
  max: 1,
  step: 0.01,
});
const THREAT_LEAK_DROP = balanceNumber({
  key: 'combat.threat_leak_drop',
  group: GROUP,
  section: SECTION,
  label: 'На сколько падает угроза, если корпус задет',
  hint: 'За волну, отбитую без потерь, она растёт на 1',
  default: 3,
  min: 0,
  max: 1000,
  step: 1,
});
const THREAT_BREACH_DROP = balanceNumber({
  key: 'combat.threat_breach_drop',
  group: GROUP,
  section: SECTION,
  label: 'Какую долю угрозы снимает разбитый корпус',
  hint: '0.5 — вдвое меньше, когда прочность упала до нуля; потеряна половина корпуса — минус четверть',
  default: 0.5,
  min: 0,
  max: 1,
  step: 0.05,
});
const RELIEF_POWER = balanceNumber({
  key: 'combat.relief_power',
  group: GROUP,
  section: SECTION,
  label: 'Самая слабая волна у базы, которая не справляется',
  hint: 'Доля обычной силы. 1 — послабления нет',
  default: 0.3,
  min: 0.05,
  max: 1,
  step: 0.05,
});
const RELIEF_STEPS = balanceNumber({
  key: 'combat.relief_steps',
  group: GROUP,
  section: SECTION,
  label: 'При какой угрозе ниже нуля волна слабее некуда',
  default: 10,
  min: 1,
  max: 1000,
  int: true,
});
const WAVE_REWARD_SHARE = balanceNumber({
  key: 'combat.wave_reward_share',
  group: GROUP,
  section: 'Награда за волну',
  label: 'Награда за каждую единицу силы сверх первой',
  hint: 'Доля стоимости выпуска станции (пик забега, ₡/с) за время между волнами',
  default: 0.02,
  min: 0,
  max: 10,
  step: 0.005,
});
const WAVE_REWARD_CAP = balanceNumber({
  key: 'combat.wave_reward_cap',
  group: GROUP,
  section: 'Награда за волну',
  label: 'Наибольшая награда за волну',
  hint: '0.2 — не больше пятой части того, что станция выпускает между волнами: главным доходом оборона не станет',
  default: 0.2,
  min: 0,
  max: 10,
  step: 0.05,
});

export type ThreatInput = StoryState & Pick<GameState, 'ascension' | 'combat' | 'daily' | 'prestige' | 'stats'>;

/** Волна, которая идёт сейчас. Сила решается в начале: сменившаяся глава на середине её не меняет. */
export interface WaveRun {
  power: number;
  /** Сколько прочности корпус потерял за эту волну. */
  hullLost: number;
  /** Учебная волна первого забега: победа над ней угрозу не поднимает. */
  soft: boolean;
}

/** Чем кончилась прошлая волна — для раздела «Бой». */
export interface WaveReport {
  power: number;
  /** Доля корпуса, потерянная за волну; 1 — корпус разбит. */
  lostShare: number;
  threatBefore: number;
  threatAfter: number;
  /** Награда в ₡. */
  credits: Decimal;
}

/**
 * Глава, по которой растут волны, — та же, что у сценария: после вознесения счёт с первой.
 * «Карта дня» — всегда первая: счёт там общий, и волны не должны зависеть от того, кто играет.
 */
export function threatChapter(state: StoryState & Pick<GameState, 'daily'>): number {
  return state.daily.day !== null ? 1 : currentChapter(storyPrestigeOf(state)).number;
}

/** Во сколько раз враги этой волны прочнее паспортных. */
export function wavePower(chapter: number, threat: number): number {
  if (threat < 0) return 1 - (1 - RELIEF_POWER.get()) * Math.min(1, -threat / RELIEF_STEPS.get());
  const warmup = THREAT_WARMUP.get();
  return 1 + THREAT_GROWTH.get() * chapter * (Math.sqrt(threat + warmup) - Math.sqrt(warmup));
}

/** Во сколько раз враг такой силы бьёт больнее паспортного. */
export const waveDamageFactor = (power: number): number => Math.max(0, power) ** WAVE_DAMAGE_EXPONENT.get();

/** Волна отбита без потерь. */
export const isCleanWave = (lostShare: number): boolean => lostShare <= WAVE_SCRATCH.get();

/** Угроза после волны. `defended` — у базы есть хоть одна турель, щит или корабль. */
export function threatAfterWave(
  threat: number,
  wave: { lostShare: number; soft: boolean; defended: boolean },
): number {
  if (isCleanWave(wave.lostShare)) return wave.soft ? threat : threat + 1;
  const drop = THREAT_LEAK_DROP.get() + THREAT_BREACH_DROP.get() * Math.min(1, wave.lostShare) * Math.max(0, threat);
  const floor = wave.defended ? -RELIEF_STEPS.get() : 0;
  // Снесли последнюю турель при угрозе ниже нуля — послабление не растёт, но и не отбирается скачком.
  return Math.min(threat, Math.max(floor, Math.round(threat - drop)));
}

/**
 * Награда за отбитую волну, ₡. Мера — пик выпуска забега: он не прыгает от минутного буста, а сама
 * награда не обгоняет производство ни в одной главе. Паспортная волна не даёт ничего, как и раньше.
 */
export function waveReward(power: number, peakValuePerSec: Decimal): Decimal {
  const share = Math.min(WAVE_REWARD_CAP.get(), WAVE_REWARD_SHARE.get() * Math.max(0, power - 1));
  return share > 0 ? peakValuePerSec.max(D(0)).mul(WAVE_INTERVAL_SECONDS.get() * share).floor() : D(0);
}

/** Начать волну: сила — от угрозы и главы на эту секунду. */
export function startWave(state: ThreatInput): WaveRun {
  return {
    power: wavePower(threatChapter(state), state.combat.threat),
    hullLost: 0,
    soft: softWaveShare(isFirstRun(state), state.stats.attacksDefended) < 1,
  };
}

/** Подвести итог, когда в небе никого не осталось. */
export function closeWave(
  wave: WaveRun,
  base: { threat: number; hullMax: number; defended: boolean; alive: boolean; peakValuePerSec: Decimal },
): WaveReport {
  const lostShare = base.hullMax > 0 ? Math.min(1, wave.hullLost / base.hullMax) : 1;
  return {
    power: wave.power,
    lostShare,
    threatBefore: base.threat,
    threatAfter: threatAfterWave(base.threat, { lostShare, soft: wave.soft, defended: base.defended }),
    // За разбитый корпус не платят: иначе дешевле было бы не обороняться.
    credits: base.alive ? waveReward(wave.power, base.peakValuePerSec) : D(0),
  };
}
