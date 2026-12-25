/**
 * О чём предупредить игрока до постройки: вне энергосети, штраф соседства, несовместимые соседи.
 * Спрашивает и ставит `features/placement.ts` — одна дорога для карты и каталога.
 */

import { hexDistance } from '../core/math/hexGeometry';
import type { Building, DepositType } from '../core/gameTypes';
import { getDepositEmoji } from '../core/constants/buildingEmoji';
import { depositLabel } from '../core/i18n/label';
import { plural } from '../core/i18n/plural';
import { ruleText } from '../core/math/proximity';
import { evaluatePlacementQuality, getBuildingsWithCoordinates } from './proximityHelpers';
import { isLocationPowered, getNearestPowerSource } from './powerGridHelpers';
import type { ProximityWarning } from '../components/game/ProximityWarningModal';

const UNPOWERED_ICON = '⚡';

export interface PlacementCheck {
  canPlace: boolean;
  warnings: ProximityWarning[];
  quality: string;
  multiplier: number;
}

/**
 * Проверить размещение здания и создать предупреждения
 * @param skipPowerCheck - пропустить проверку энергопокрытия (для платформ)
 */
export function checkBuildingPlacement(
  x: number,
  y: number,
  building: Building,
  buildings: Building[],
  tiles: Record<string, string>,
  skipPowerCheck: boolean = false
): PlacementCheck {
  const warnings: ProximityWarning[] = [];

  // Получаем здания с координатами
  const buildingsWithCoords = getBuildingsWithCoordinates(buildings, tiles);
  
  // ФАЗА 8.2: Проверка энергопокрытия (пропускается для платформ)
  // Источники энергии не нуждаются в покрытии
  const isPowerSource = building.powerGridRadius && building.powerGridRadius > 0;
  if (!isPowerSource && !skipPowerCheck) {
    const isPowered = isLocationPowered({ x, y }, buildingsWithCoords);
    
    if (!isPowered) {
      const nearest = getNearestPowerSource({ x, y }, buildingsWithCoords);
      // В шагах по клеткам карты: сумма разниц координат на шестиугольниках завышала путь (bigplan 71, Б34).
      const distance = nearest?.coord ? hexDistance(nearest.coord.x, nearest.coord.y, x, y) : -1;

      /*
       * Предупреждение, а не запрет. Эта проверка стояла ПОСЛЕ «нет правил близости — всё
       * хорошо», а правил не находило ни одно здание (proximityRules.ts), поэтому она не
       * срабатывала никогда. С ожившими правилами «критическое» запретило бы ставить майнер
       * до генератора — обычный порядок стройки. Здание вне сети стоит молча (Scens/18, §7),
       * и сказать об этом при постановке — польза, а решать — игроку.
       */
      warnings.push({
        level: 'warning',
        icon: UNPOWERED_ICON,
        // Сколько до источника и сколько можно: по одному «далеко» новую клетку не выбрать (bigplan 73).
        message: nearest
          ? `Энергия сюда не доходит. До здания «${nearest.name}» ${distance} ${plural(distance, 'клетка', 'клетки', 'клеток')}, нужно не больше ${nearest.powerGridRadius}.`
          : 'Энергия сюда не доходит: источников на поле нет. Сначала поставьте генератор.',
      });
    }
  }

  // Правил соседства нет — оценивать больше нечего.
  if (!building.proximityRules || building.proximityRules.length === 0) {
    return {
      canPlace: true,
      warnings,
      quality: warnings.length > 0 ? 'unpowered' : 'neutral',
      multiplier: 1,
    };
  }
  
  // Оцениваем качество размещения
  const evaluation = evaluatePlacementQuality(
    x,
    y,
    building.name,
    buildingsWithCoords,
    building.proximityRules
  );

  // Обрабатываем правила
  for (const rule of building.proximityRules) {
    if (rule.type === 'required') {
      // Проверяем обязательные требования
      const maxRadius = rule.radius;
      const neighbors = buildingsWithCoords.filter(b => {
        if (!b.coord) return false;
        // Геометрия текущей карты (bigplan.md, пункты 21, 31): предупреждение о размещении
        // обязано считать соседей так же, как движок близости.
        const distance = hexDistance(b.coord.x, b.coord.y, x, y);
        return distance <= maxRadius && distance > 0;
      });

      let matches = 0;
      if (rule.targetBuildingType) {
        const types = Array.isArray(rule.targetBuildingType) 
          ? rule.targetBuildingType 
          : [rule.targetBuildingType];
        // По id, как движок близости: имена локализованы (proximityRules.ts).
        matches = neighbors.filter(n => types.includes(n.id)).length;
      }

      if (matches === 0) {
        warnings.push({
          level: 'critical',
          icon: '🚫',
          message: ruleText(rule),
        });
      }
    }

    if (rule.type === 'incompatible') {
      // Проверяем несовместимые здания
      const maxRadius = rule.radius;
      const neighbors = buildingsWithCoords.filter(b => {
        if (!b.coord) return false;
        // Та же геометрия, что и в ветке выше и в движке близости.
        const distance = hexDistance(b.coord.x, b.coord.y, x, y);
        return distance <= maxRadius && distance > 0;
      });

      let matches = 0;
      if (rule.targetBuildingType) {
        const types = Array.isArray(rule.targetBuildingType)
          ? rule.targetBuildingType
          : [rule.targetBuildingType];
        // По id, как движок близости: имена локализованы (proximityRules.ts).
        matches = neighbors.filter(n => types.includes(n.id)).length;
      }

      if (matches > 0) {
        warnings.push({
          level: 'critical',
          icon: '⚠️',
          message: ruleText(rule),
        });
      }
    }

    // Добавляем информационные сообщения о бонусах
    if (rule.type === 'bonus' && evaluation.multiplier > 1.05) {
      warnings.push({
        level: 'info',
        icon: '✨',
        message: ruleText(rule),
      });
    }

    // Предупреждения о штрафах
    if (rule.type === 'penalty' && evaluation.multiplier < 0.95) {
      warnings.push({
        level: 'warning',
        icon: '⚠️',
        message: ruleText(rule),
      });
    }
  }

  // Определяем, можно ли строить
  const hasBlockers = warnings.some(w => w.level === 'critical');

  return {
    canPlace: !hasBlockers,
    warnings,
    // «Обычное размещение» над словами «работать не будет» успокаивало зря.
    quality: warnings.some((w) => w.icon === UNPOWERED_ICON) && !hasBlockers ? 'unpowered' : evaluation.quality,
    multiplier: evaluation.multiplier,
  };
}

/**
 * Здание без жилы на свободную жилу — вопрос (bigplan 77): генератор молча вставал на ближнюю руду, и добывать её
 * становилось негде. Вопрос тот же, что и «здесь работать не будет», чтобы окно было одно.
 */
export function warnAboutVein(check: PlacementCheck, buildingName: string, deposit: DepositType | null): PlacementCheck {
  if (!deposit) return check;
  return {
    ...check,
    // Без тока или с запретом соседей беда важнее жилы — заголовок остаётся за ней.
    quality: check.warnings.some((w) => w.level !== 'info') ? check.quality : 'vein',
    warnings: [
      ...check.warnings,
      {
        level: 'warning',
        icon: getDepositEmoji(deposit),
        message: `«${buildingName}» закроет жилу «${depositLabel(deposit)}»: добывать здесь будет нельзя, пока здание не снесёте.`,
      },
    ],
  };
}
