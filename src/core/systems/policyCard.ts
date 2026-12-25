/**
 * ЧТО НАПИСАНО НА КАРТОЧКЕ ПОЛИТИКИ (bigplan 71).
 *
 * Цена включения и содержание прятались за значком «i» без подписи, а кнопка «Включить» брала
 * 200 влияния за политику, которой хватало на секунду: обещание «Влияния хватит на 13с» стояло
 * рядом мелкой строкой, и никто не переспрашивал. Тексты собраны здесь, а не в разметке, чтобы
 * карточка и справочник в «Справке» говорили одно и то же и это проверял тест.
 */

import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import type { Policy } from '../gameTypes';
import { formatNumber } from '../math/format';
import { SPECIAL_EFFECT_LABELS_RU } from '../production/policyEffects';
import { balanceNumber } from '../tuning/balance';
import { formatTimeRemaining } from '../../utils/contractHelpers';

export const POLICY_CONFIRM_SECONDS = balanceNumber({
  key: 'policy.confirm_below_seconds',
  group: 'Политики',
  section: 'Влияние',
  label: 'Переспрашивать перед включением, если влияния хватит меньше чем на столько секунд',
  hint: '0 — не переспрашивать никогда',
  unit: 'с',
  default: 60,
  min: 0,
  max: 3600,
  step: 10,
});

export interface PolicyLine {
  text: string;
  good: boolean;
}

/** Спецэффекты, которые сами по себе — плата за политику, а не её польза. */
const HARMFUL_SPECIALS: ReadonlySet<string> = new Set(['quality_penalty_10']);

/** Множитель → «+30 %» / «−20 %». Знак важнее числа: голое «30 %» читается как «осталось тридцать». */
function pct(multiplier: number): string {
  const delta = Math.round((multiplier - 1) * 100);
  return `${delta > 0 ? '+' : delta < 0 ? '−' : ''}${Math.abs(delta)} %`;
}

/**
 * Разбор эффектов в строки.
 *
 * Цвет считается отдельно для каждого поля, а не по знаку множителя: у расхода энергии и
 * стоимости строительства «меньше» — это хорошо, и общее правило «>1 зелёное» врало бы.
 */
export function policyEffectLines(policy: Policy): PolicyLine[] {
  const out: PolicyLine[] = [];
  const e = policy.effects;
  const add = (multiplier: number | undefined, name: string, lessIsBetter = false, note = '') => {
    if (multiplier === undefined || multiplier === 1) return;
    out.push({ text: `${name}: ${pct(multiplier)}${note}`, good: lessIsBetter ? multiplier < 1 : multiplier > 1 });
  };

  // Станции ускоряются и замедляются вместе с заводами. У политики со своей прибавкой к выработке
  // она названа отдельной строкой, и приписка назвала бы ту же энергию дважды.
  add(e.productionMultiplier, 'Производство', false, e.energyProductionMultiplier === undefined ? ', электростанций тоже' : '');
  add(e.energyConsumptionMultiplier, 'Расход энергии', true);
  add(e.energyProductionMultiplier, 'Выработка энергии');
  add(e.buildingCostMultiplier, 'Стоимость строительства', true);
  add(e.researchMultiplier, 'Исследования');
  add(e.tradePriceMultiplier, 'Цена продажи на рынке базы');
  if (e.creditsPerSecond) out.push({ text: `+${formatNumber(e.creditsPerSecond)} ₡/с`, good: true });
  for (const [id, multiplier] of Object.entries(e.buildingTypeMultipliers ?? {})) {
    const name = BUILDINGS_WITH_PROXIMITY.find((b) => b.id === id)?.name;
    if (name) add(multiplier, `«${name}»`);
  }
  if (e.specialEffect) {
    const label = SPECIAL_EFFECT_LABELS_RU[e.specialEffect];
    if (label) out.push({ text: label, good: !HARMFUL_SPECIALS.has(e.specialEffect) });
  }
  return out;
}

/** «100 влияния сразу и 2/с, пока работает» — на карточке, до нажатия. */
export const policyPriceText = (policy: Pick<Policy, 'influenceCost' | 'influenceUpkeep'>): string =>
  `${formatWhole(policy.influenceCost)} влияния сразу и ${formatWhole(policy.influenceUpkeep)}/с, пока работает`;

/** Вопрос «Отключить?» и подробности карточки: отключение бесплатно, но дорога назад — нет. */
export const policyOffHint = (policy: Pick<Policy, 'influenceCost'>): string =>
  `Влияние за включение не вернётся. Включить снова — ещё раз ${formatWhole(policy.influenceCost)}.`;

/** «100», «1.5», «2 000»: сотые у целой цены только мешают, и «2.00K» читалось как две тысячи с дробью. */
const formatWhole = (value: number): string =>
  value < 1000 ? String(Math.round(value * 100) / 100) : value < 1e6 ? Math.round(value).toLocaleString('ru-RU') : formatNumber(value);

/** Вопрос «заменить одну на другую»: что уйдёт, что спишется и надолго ли хватит (bigplan 77). */
export function policySwapQuestion(
  out: Pick<Policy, 'name'>,
  into: Pick<Policy, 'name' | 'influenceCost'>,
  secondsLeft: number | null,
): { title: string; message: string; confirmText: string } {
  const lasts = secondsLeft === null ? '' : ` Влияния после этого хватит на ${secondsLeft < 1 ? 'меньше секунды' : formatTimeRemaining(secondsLeft)}.`;
  return {
    title: `Включить «${into.name}» вместо «${out.name}»?`,
    message:
      `«${out.name}» отключится, влияние за неё не вернётся. Включение «${into.name}» заберёт ${formatWhole(into.influenceCost)} влияния.${lasts}`,
    confirmText: 'Заменить',
  };
}

export interface PolicyStart {
  policy: Pick<Policy, 'name' | 'influenceCost' | 'influenceUpkeep'>;
  influence: number;
  /** На сколько секунд хватит влияния после включения; `null` — приход покрывает содержание. */
  secondsLeft: number | null;
  /** Сколько политик уже работает: на нуле отключатся и они. */
  activeCount: number;
}

/** Вопрос перед включением, если политика почти сразу погаснет. `null` — спрашивать не о чем. */
export function policyStartQuestion(input: PolicyStart): { title: string; message: string; confirmText: string } | null {
  const { policy, secondsLeft } = input;
  if (secondsLeft === null || secondsLeft >= POLICY_CONFIRM_SECONDS.get()) return null;
  const lasts = secondsLeft < 1 ? 'меньше секунды' : formatTimeRemaining(secondsLeft);
  return {
    title: `Включить «${policy.name}»?`,
    message:
      `Проработает: ${lasts}. Включение заберёт ${formatWhole(policy.influenceCost)} влияния из ${formatWhole(input.influence)}, ` +
      `дальше — ${formatWhole(policy.influenceUpkeep)}/с. Когда влияние кончится, ` +
      `${input.activeCount > 0 ? 'отключатся все политики, и эта, и уже работающие' : 'она отключится'}, а потраченное не вернётся.`,
    confirmText: 'Всё равно включить',
  };
}
