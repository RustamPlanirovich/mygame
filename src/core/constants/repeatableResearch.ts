/**
 * ПОВТОРЯЕМЫЕ («БЕСКОНЕЧНЫЕ») ИССЛЕДОВАНИЯ — главная награда первого вознесения.
 *
 * ЦЕНЫ (bigplan 72). Стояло 10 млн руды при складе в тысячи, 50 млн энергии при накопителе в сотни и
 * 500 000 Quantum Points, когда весь магазин престижа стоит 835. К тому же кнопка искала кредиты и QP среди
 * ресурсов склада, не находила и отвечала «не хватает» при любом запасе: три исследования из шести не
 * покупались вовсе. Теперь платят взносами (`systems/repeatableFunding.ts`), а первый уровень стоит до трёх
 * часов работы базы, которая эти ресурсы уже делает. Каждый следующий — в полтора раза дороже, поэтому
 * уровни не кончаются, но и множители не печатают: двадцатый стоит как две тысячи первых.
 *
 * Все числа — параметры редактора.
 */
import type { RepeatableFundKey, RepeatableResearch, RepeatableResearchId } from '../gameTypes';
import { costLabel } from '../i18n/costLabel';
import { tuneFields } from '../tuning/balance';

export const REPEATABLE_RESEARCHES: Record<RepeatableResearchId, RepeatableResearch> = {
  automation_efficiency: {
    id: 'automation_efficiency',
    name: 'Эффективность Автоматизации',
    description: 'Автоторговля зданий и Брокер пропускают больше товара в секунду',
    icon: '⚡',
    baseCost: { credits: 200_000 },
    costScaling: 1.5,
    valuePerLevel: 0.02,
    effect: { label: 'Линия автоторговли' },
  },

  quantum_computing: {
    id: 'quantum_computing',
    name: 'Квантовые Вычисления',
    description: 'Увеличивает Quantum Points за каждый престиж',
    icon: '💎',
    /*
     * До мегаструктур забег даёт 15–135 QP, с ними — десятки тысяч. Двести набираются за несколько первых
     * забегов круга, а возвращаются с 6 700 заработанных — то есть в забеге с мегаструктурами.
     */
    baseCost: { quantumPoints: 200 },
    costScaling: 1.5,
    valuePerLevel: 0.03,
    effect: { label: 'Quantum Points за престиж' },
  },

  matter_compression: {
    id: 'matter_compression',
    name: 'Сжатие Материи',
    description: 'Ускоряет все здания базы: растёт и выпуск, и расход сырья',
    icon: '🗜️',
    baseCost: { ore: 100_000, copper: 50_000, semiconductors: 10_000 },
    costScaling: 1.5,
    valuePerLevel: 0.01,
    effect: { label: 'Скорость зданий базы' },
  },

  energy_optimization: {
    id: 'energy_optimization',
    name: 'Оптимизация Энергии',
    description: 'Снижает расход энергии всеми зданиями',
    icon: '⚙️',
    // Дешевле остальных: энергию вносят порциями не больше накопителя, и каждая — отдельное нажатие.
    baseCost: { energy: 100_000 },
    costScaling: 1.5,
    valuePerLevel: 0.01,
    effect: { label: 'Расход энергии', less: true },
  },

  neural_networks: {
    id: 'neural_networks',
    name: 'Нейронные Сети',
    description: 'Увеличивает приход очков исследований',
    icon: '🧠',
    baseCost: { integrated_circuit: 5_000, computer: 1_000, credits: 250_000 },
    costScaling: 1.5,
    valuePerLevel: 0.02,
    effect: { label: 'Очки исследований' },
  },

  dark_matter_manipulation: {
    id: 'dark_matter_manipulation',
    name: 'Манипуляция Тёмной Материей',
    description: 'Увеличивает выпуск тёмной материи и антиматерии',
    icon: '🌌',
    // Антиматерию реактор делает по одной за четверть часа: миллион просил бы тысячу лет.
    baseCost: { dark_matter: 2_000, antimatter: 20 },
    costScaling: 1.5,
    valuePerLevel: 0.015,
    effect: { label: 'Выпуск тёмной материи и антиматерии' },
  },
};

for (const research of Object.values(REPEATABLE_RESEARCHES)) {
  tuneFields(research, {
    prefix: `repeatable.${research.id}`,
    group: 'Повторяемые исследования',
    section: research.name,
    fields: {
      // Не меньше единицы: дешевеющая цена сделала бы «бесконечное» бесплатным.
      costScaling: { label: 'Во сколько раз дороже следующий уровень', min: 1, max: 100, step: 0.05 },
      valuePerLevel: { label: 'Прибавка за уровень', hint: '0.02 — это 2 %', min: 0, max: 1, step: 0.005 },
    },
  });
  const cost = research.baseCost as Partial<Record<RepeatableFundKey, number>>;
  tuneFields(cost, {
    prefix: `repeatable.${research.id}.cost`,
    group: 'Повторяемые исследования',
    section: research.name,
    fields: Object.fromEntries(
      Object.keys(cost).map((key) => [
        key,
        { label: `Цена первого уровня: ${costLabel(key)}`, hint: 'Платится взносами', min: 1, max: 1e12, step: 1 },
      ]),
    ),
  });
}
