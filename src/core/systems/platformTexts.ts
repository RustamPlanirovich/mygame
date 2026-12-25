/**
 * ЧТО СКАЗАТЬ ПРО ПЛАТФОРМУ ДО ОПЛАТЫ И ПОСЛЕ ГИБЕЛИ (bigplan 71, А8).
 *
 * Платформа — самая дорогая покупка главы 5, а первая волна приходит через две минуты. Раньше об этом
 * узнавали, когда платформы уже не было: кнопка покупала молча, а о гибели говорила одна плашка на
 * пять секунд. Чистый модуль — чтобы срок и цену в вопросе держал тест, а не глаз.
 */

import type Decimal from 'break_eternity.js';
import type { LostPlatform, ResourceType } from '../gameTypes';
import { GALAXIES } from '../constants/galaxies';
import { platformTitle, resourceLabel } from '../i18n/label';
import { formatNumber, formatPercent, formatPrice } from '../math/format';
import { formatRemaining } from './jobs';
import { pieces } from './spotDeal';

export interface NewPlatformFacts {
  credits: number;
  influence: number;
  firstWaveSeconds: number;
  waveIntervalSeconds: number;
  /** Первая турель платформы: сколько стоит и чего не останется после оплаты самой платформы. */
  turret: {
    missing: Partial<Record<ResourceType, Decimal>>;
    missingCredits: Decimal;
    buildSeconds: number;
  };
  /** Сколько турелей держат здесь любую волну; null — одних турелей мало (platformSafety.ts). */
  turretsNeeded: number | null;
  /** Свободные корабли и прилетят ли они сами («Автозащита»). */
  reserve?: { ships: number; autoDefend: boolean };
}

/** Хватит ли на первую турель сразу после покупки платформы. */
export const canAffordTurret = ({ turret }: NewPlatformFacts): boolean =>
  turret.missingCredits.lte(0) && Object.values(turret.missing).every((lack) => !lack || lack.lte(0));

/** Чего не хватает на первую турель: «Оружие 20, Компьютер 4, 3.00K ₡» — штуки целыми. */
const turretLack = ({ turret }: NewPlatformFacts): string =>
  [
    ...Object.entries(turret.missing).flatMap(([res, lack]) => (lack?.gt(0) ? [`${resourceLabel(res)} ${pieces(lack.ceil())}`] : [])),
    ...(turret.missingCredits.gt(0) ? [`${formatPrice(turret.missingCredits)} ₡`] : []),
  ].join(', ');

const howMany = (needed: number | null): string => {
  if (needed === null) return 'Одними турелями сильные волны здесь не отбить: понадобятся щиты и бронепластины.';
  return needed <= 1 ? 'Одной турели с энергией здесь хватает.' : `Против сильных волн здесь нужно турелей: ${needed}.`;
};

/**
 * Вопрос перед постройкой: цена, срок первой волны и чем от неё отбиться. Три строки: на двенадцати главного не
 * было видно, а где взять недостающее, написано на самой панели кнопками (bigplan 77).
 */
export function newPlatformMessage(facts: NewPlatformFacts): string {
  const { turret, reserve } = facts;
  return [
    `Цена: ${formatPrice(facts.credits)} ₡ и ${formatPrice(facts.influence)} влияния.`,
    `Первая волна — через ${formatRemaining(facts.firstWaveSeconds * 1000)}, дальше — каждые ${formatRemaining(facts.waveIntervalSeconds * 1000)}. Сразу поставьте электростанцию и «Защитную Турель» (строится ${formatRemaining(turret.buildSeconds * 1000)}), иначе платформа погибнет. ${howMany(facts.turretsNeeded)}`,
    canAffordTurret(facts) ? 'На турель сейчас хватает.' : `На турель не хватит: ${turretLack(facts)}. Лучше сначала накопить.`,
    ...(reserve && reserve.ships > 0
      ? [
          reserve.autoDefend
            ? `В резерве флота кораблей: ${reserve.ships} — к первой волне они вылетят сами.`
            : `В резерве флота кораблей: ${reserve.ships}. «Автозащита» выключена: пришлите их на платформу сами.`,
        ]
      : []),
  ].join('\n');
}

/**
 * Имя новой платформы — следующее за самым большим номером, вместе с погибшими. Номер по числу стоящих после
 * первой же потери давал две «Платформы 2», и в «Караванах» их было не различить (bigplan 73).
 */
export function nextPlatformName(platforms: ReadonlyArray<{ name: string }>, lost: ReadonlyArray<{ name: string }>): string {
  const numbers = [...platforms, ...lost].map(({ name }) => Number(/^Платформа (\d+)$/.exec(name)?.[1] ?? 0));
  return `Платформа ${Math.max(0, ...numbers) + 1}`;
}

/** Удаление платформы: возврата нет, поэтому называем всё, что пропадёт. */
export function removePlatformMessage(buildings: number): string {
  return buildings > 0
    ? `Пропадут без возврата: зданий — ${buildings}, весь склад и улучшения платформы.`
    : 'Платформа и её улучшения пропадут без возврата.';
}

/** Почему погибла — чтобы следующую платформу не постигло то же самое. */
export function platformLossReason(loss: Pick<LostPlatform, 'turrets' | 'powered'>): string {
  if (loss.turrets === 0) return 'Турелей на ней не было.';
  if (!loss.powered) return `Турелей: ${loss.turrets}, но без энергии они не стреляли.`;
  return `Турелей: ${loss.turrets} — против волны не хватило.`;
}

export function platformLossMessage(loss: LostPlatform): string {
  const galaxy = GALAXIES[loss.galaxyId]?.name;
  return `Враги уничтожили «${loss.name}»${galaxy ? ` (${galaxy})` : ''}. ${platformLossReason(loss)}`;
}

/**
 * Трофеи с убитых врагов. «Добыча с платформ: Сталь 29» читалась как выпуск платформы, которая делает газ, а что
 * волна отбита, не говорилось (bigplan 77).
 */
export function platformTrophyText(platforms: ReadonlyArray<{ name: string; cleared: boolean }>, reward: string): { title: string; message: string } {
  const [first] = platforms;
  const title =
    platforms.length !== 1 ? 'Платформы сбили врагов' : `${platformTitle(first.name)}: ${first.cleared ? 'волна отбита' : 'враг сбит'}`;
  return { title: `🎁 ${title}`, message: `Трофеи. ${reward}` };
}

/** Сколько последних потерь помнит панель: больше — уже не предупреждение, а архив. */
const LOST_PLATFORMS_KEPT = 5;

export const rememberLostPlatforms = (
  known: readonly LostPlatform[],
  fresh: readonly LostPlatform[],
): LostPlatform[] => [...fresh, ...known].slice(0, LOST_PLATFORMS_KEPT);

/** Что вывозит авто-транспортировка: правило живёт в platformExport.ts, здесь — его пересказ. */
export const autoTransportRule = (fuelPerSecond: number, keepShare: number): string =>
  `На базу уезжает только то, что производит сама платформа; сырьё для её же заводов — лишь сверх ${formatPercent(keepShare, 0)} склада. Груз караванов, топливо станций и энергия остаются. Рейс стоит ${formatNumber(fuelPerSecond)} ед. топлива в секунду на платформу и оплачивается, только когда есть что везти.`;
