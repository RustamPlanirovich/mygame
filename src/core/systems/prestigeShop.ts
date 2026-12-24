/**
 * МАГАЗИН УЛУЧШЕНИЙ ЗА QP: что показать первым и чем открыть раздел (bigplan 73).
 *
 * Улучшения стояли по ступеням, и с двенадцатью очками игрок листал два экрана серых кнопок в поисках той,
 * что нажимается. Сначала — то, на что хватает, потом — ближайшее по цене; купленное целиком и награды за
 * концовки, которых ещё нет, — в конце. Можно ли купить, решает та же проверка, что у стора.
 */
import type { EndingId, PrestigeState, PrestigeUpgradeId } from '../gameTypes';
import {
  PRESTIGE_UPGRADES,
  canBuyPrestigeUpgrade,
  prestigeUpgradeCost,
  shownPrestigeUpgrades,
  type PrestigeBonuses,
} from '../constants/prestige';
import { formatMultiplier, formatNumber, formatPercent } from '../math/format';
import { formatPoints } from './confirmTexts';

/** Куда попало улучшение: купить сейчас, копить, сперва другое, нужна концовка, куплено целиком. */
export type ShopGroup = 'affordable' | 'saving' | 'locked' | 'ending' | 'maxed';

export interface ShopItem {
  id: PrestigeUpgradeId;
  group: ShopGroup;
  level: number;
  /** Цена следующего уровня; награда за концовку не стоит ничего. */
  cost: number;
  /** Сколько QP не хватает. */
  missing: number;
  /** Каких улучшений не хватает — названия. */
  needs: string[];
}

const GROUP_ORDER: Record<ShopGroup, number> = { affordable: 0, saving: 1, locked: 2, ending: 3, maxed: 4 };

export function prestigeShop(prestige: PrestigeState, achievedEndings: readonly EndingId[]): ShopItem[] {
  return shownPrestigeUpgrades()
    .map((id): ShopItem => {
      const upgrade = PRESTIGE_UPGRADES[id];
      const level = prestige.upgrades[id] ?? 0;
      const cost = prestigeUpgradeCost(id, level);
      const needs = upgrade.prerequisites.filter((p) => !prestige.upgrades[p]).map((p) => PRESTIGE_UPGRADES[p].name);
      const maxed = upgrade.maxLevel > 0 && level >= upgrade.maxLevel;
      const group: ShopGroup = maxed
        ? 'maxed'
        : canBuyPrestigeUpgrade(id, prestige, achievedEndings).canBuy
          ? 'affordable'
          : upgrade.category === 'ending'
            ? 'ending'
            : needs.length > 0
              ? 'locked'
              : 'saving';
      return { id, group, level, cost, missing: Math.max(0, cost - prestige.availableQuantumPoints), needs };
    })
    // Внутри группы — дешёвое первым: награда концовки бесплатна и встаёт в самый верх.
    .sort((a, b) => GROUP_ORDER[a.group] - GROUP_ORDER[b.group] || a.cost - b.cost);
}

/** «У вас 12 QP — хватает на любое из 3»: именно «любое», все сразу на эти очки не купить. */
export function shopHeadline(points: number, shop: readonly ShopItem[]): string {
  const have = `У вас ${formatPoints(points)} QP`;
  const affordable = shop.filter((item) => item.group === 'affordable');
  if (affordable.length === 1) return `${have} — хватает на «${PRESTIGE_UPGRADES[affordable[0].id].name}»`;
  if (affordable.length > 1) return `${have} — хватает на любое из ${affordable.length}`;
  const nearest = shop.filter((item) => item.group === 'saving').sort((a, b) => a.missing - b.missing)[0];
  if (!nearest) return have;
  return `${have} — до ближайшего улучшения не хватает ${formatPoints(nearest.missing)}`;
}

/**
 * Вкладка, с которой открыть «Престиж», когда её не назвали: вознесение готово — оно (улучшения перед ним
 * покупать поздно: сгорят); есть что купить — улучшения; иначе перезапуск, который и даёт очки.
 */
export function defaultPrestigeTab(
  shop: readonly ShopItem[],
  canAscend: boolean,
): 'ascension' | 'upgrades' | 'prestige' {
  if (canAscend) return 'ascension';
  return shop.some((item) => item.group === 'affordable') ? 'upgrades' : 'prestige';
}

export interface EffectLine {
  icon: string;
  text: string;
}

/** Что дают улучшения — только то, что отличается от нуля: «×1.00» и «−0 %» ничего не сообщают. */
export function prestigeEffectLines(b: PrestigeBonuses): EffectLine[] {
  const percent = (value: number) => formatPercent(value, 0);
  const lines: (EffectLine | false)[] = [
    b.productionMultiplier !== 1 && { icon: '📦', text: `производство: +${percent(b.productionMultiplier - 1)}` },
    b.researchMultiplier !== 1 && { icon: '🔬', text: `скорость исследований: +${percent(b.researchMultiplier - 1)}` },
    b.energyEfficiency > 0 && { icon: '⚡', text: `расход энергии: −${percent(Math.min(100, b.energyEfficiency) / 100)}` },
    b.energyProductionMultiplier !== 1 && { icon: '⚡', text: `выработка энергии: +${percent(b.energyProductionMultiplier - 1)}` },
    b.influenceMultiplier !== 1 && { icon: '👑', text: `приток влияния: ${formatMultiplier(b.influenceMultiplier)}` },
    b.buildingCostReduction > 0 && { icon: '🏗️', text: `цена зданий: −${percent(Math.min(95, b.buildingCostReduction) / 100)}` },
    b.megastructureBuildTimeMultiplier !== 1 && {
      icon: '🏛️',
      text: `время постройки мегаструктур: ${formatMultiplier(b.megastructureBuildTimeMultiplier)}`,
    },
    b.gameSpeedMultiplier !== 1 && { icon: '⏩', text: `производство при включённом ×2: ${formatMultiplier(b.gameSpeedMultiplier)}` },
    b.resourceRetention > 0 && { icon: '💾', text: `склад после престижа: остаётся ${percent(b.resourceRetention / 100)}` },
    b.startingCredits.gt(0) && { icon: '💰', text: `на старте забега: +${formatNumber(b.startingCredits)} ₡` },
    b.startingResearchPoints.gt(0) && { icon: '🔬', text: `на старте забега: +${formatNumber(b.startingResearchPoints)} ОИ` },
    b.startingInfluence.gt(0) && { icon: '👑', text: `на старте забега: +${formatNumber(b.startingInfluence)} влияния` },
  ];
  return lines.filter((line): line is EffectLine => line !== false);
}
