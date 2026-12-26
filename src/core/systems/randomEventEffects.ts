/**
 * СЛУЧАЙНОЕ СОБЫТИЕ: может ли прийти, чем кончится, что о нём написано.
 *
 * Вынесено из `gameStore.ts` (аудит 12.2026, п. 112). Когда приходит следующее — `randomEventSchedule.ts`,
 * список событий — `constants/randomEvents.ts`.
 */

import type Decimal from 'break_eternity.js';
import type { GameState, RandomEvent, ResourceType } from '../gameTypes';
import { getBuf, grantResourceReward, setBuf, syncResourcesFromBase } from './baseStock';
import { describeOverflow, energyWithinRoom } from './rewardGrant';
import { checkStorageRoom } from './storageRoom';
import { addBoost } from './activeBoosts';
import { formatRemaining } from './jobs';
import { D } from '../math/format';
import { platformTitle, resourceLabel } from '../i18n/label';
import { plural } from '../i18n/plural';
import { wholeNumber } from '../i18n/rewardLabel';
import { pickFreeTechnology } from './freeTechnology';
import { TECHNOLOGIES } from '../constants/technologies';
import { chapterPrestigeOf, isSectionOpen } from '../constants/chapters';
import { EVENT_CONFIGS, EVENT_EFFECTS, EVENT_GIFT_MINUTES } from '../constants/randomEvents';
import { fleetRoster } from './fleetBattle';

/**
 * Применить событие. `note` — что произошло на самом деле, если это видно только после применения:
 * какая технология открылась и что не поместилось на склад.
 */
export function applyEventEffects(state: GameState, event: RandomEvent): { state: GameState; note: string } {
  if (!event.effects) return { state, note: '' };
  const notes: string[] = [];
  
  let newState = { ...state };
  const effects = event.effects;
  
  // Бонус к ресурсам
  if (effects.resourceGain) {
    // Излишек сверх склада — кредитами, как у остальных наград, а не молча в никуда (п. 64).
    const { grid, settled } = grantResourceReward(newState, effects.resourceGain);
    newState = {
      ...newState,
      grid,
      resources: syncResourcesFromBase({ ...newState.resources }, grid.buffers),
      currency: { ...newState.currency, credits: newState.currency.credits.add(settled.overflowCredits) },
    };
    const overflow = describeOverflow(settled);
    if (overflow) notes.push(overflow);
  }
  
  // Временный множитель производства (аномалия) — тем же списком, что и бусты сигналов.
  if (effects.productionMultiplier) {
    const { multiplier, duration } = effects.productionMultiplier;
    const now = Date.now();
    newState = {
      ...newState,
      signalInterception: {
        ...newState.signalInterception,
        activeBoosts: addBoost(
          newState.signalInterception.activeBoosts,
          { id: `boost_${event.id}`, type: event.title, startedAt: now, expiresAt: now + duration, multiplier },
          now,
        ),
      },
    };
    notes.push(`Производство базы ×${multiplier} на ${formatRemaining(duration)}.`);
  }
  
  // Потеря ресурсов
  if (effects.resourceLoss) {
    for (const [resType, amount] of Object.entries(effects.resourceLoss)) {
      const type = resType as ResourceType;
      const res = newState.resources[type];
      const cur = getBuf(newState.grid.buffers, 'base', type);
      const newAmount = cur.sub(amount).max(D(0));
      const nextBuffers = setBuf(newState.grid.buffers, 'base', type, newAmount);
      
      newState = {
        ...newState,
        grid: { ...newState.grid, buffers: nextBuffers },
        resources: {
          ...newState.resources,
          [type]: { ...res, amount: newAmount },
        },
      };
    }
  }
  
  // Бонус к очкам исследований
  if (effects.researchPointsGain) {
    const newRp = newState.currency.researchPoints.add(effects.researchPointsGain);
    newState = {
      ...newState,
      currency: {
        ...newState.currency,
        researchPoints: newRp,
      },
    };
  }
  
  // Потеря энергии
  if (effects.energyLoss) {
    const cur = getBuf(newState.grid.buffers, 'base', 'energy');
    const newAmount = cur.sub(effects.energyLoss).max(D(0));
    const nextBuffers = setBuf(newState.grid.buffers, 'base', 'energy', newAmount);
    
    newState = {
      ...newState,
      grid: { ...newState.grid, buffers: nextBuffers },
      resources: {
        ...newState.resources,
        energy: { ...newState.resources.energy, amount: newAmount },
      },
    };
  }
  
  // Разблокировка случайной технологии
  if (effects.unlockRandomTechnology) {
    const technology = pickFreeTechnology(newState);
    if (technology) {
      newState = {
        ...newState,
        research: {
          ...newState.research,
          technologies: { ...newState.research.technologies, [technology]: true },
        },
      };
      notes.push(`Это «${TECHNOLOGIES[technology].name}».`);
    }
  }
  
  return { state: newState, note: notes.join(' ') };
}

/** Что случилось — одним текстом: его показывает уведомление и хранит «Журнал». */
export const eventText = (event: RandomEvent, note: string): string =>
  note ? `${event.description} ${note}` : event.description;

/** «Скачок энергии» приносит от стольких единиц: меньше места в накопителе — событию нечего дать. */
const POWER_SURGE_MIN = 200;

/** Накопитель базы: сколько лежит и сколько вмещает. */
const energyStock = (state: GameState) => ({
  held: getBuf(state.grid.buffers, 'base', 'energy'),
  cap: state.resources.energy.max,
});

// Счетчик для уникальности ID событий
let eventIdCounter = 0;

// Проверка условий для события
function canGenerateEvent(eventType: import('../gameTypes').RandomEventType, state: GameState): boolean {
  // «Не чаще, чем раз в» стояло в редакторе и не читалось нигде: две «Цепные реакции» за четверть часа (bigplan 77).
  const now = Date.now();
  const since = now - EVENT_CONFIGS[eventType].minInterval;
  // Запись «из будущего» — от убегавших часов: она закрыла бы событие на дни.
  const recent = ({ type, timestamp }: { type: string; timestamp: number }) => type === eventType && timestamp > since && timestamp <= now;
  if (state.randomEvents.eventHistory.some(recent)) return false;
  switch (eventType) {
    case 'pirate_raid':
      // Пиратский рейд только если есть платформы
      return state.galaxies.platforms.length > 0;
    case 'synergy_discovery': {
      // Синергетическое открытие — только если есть что открыть: условия хоть одной выполнены.
      return pickFreeTechnology(state) !== null;
    }
    case 'power_surge': {
      // Скачок энергии — только когда её есть куда принять: лишняя пропадает, цены у неё нет (bigplan 71).
      const { held, cap } = energyStock(state);
      return checkStorageRoom(POWER_SURGE_MIN, held, cap).overflow.lte(0);
    }
    case 'power_outage': {
      // Перегрузка сети только если есть энергия
      const currentEnergy = getBuf(state.grid.buffers, 'base', 'energy');
      return currentEnergy.gte(1);
    }
    case 'solar_flare': {
      // Солнечная вспышка только если есть электроника
      const hasSemiconductors = getBuf(state.grid.buffers, 'base', 'semiconductors').gt(0);
      const hasComputers = getBuf(state.grid.buffers, 'base', 'computer').gt(0);
      const hasDisplays = getBuf(state.grid.buffers, 'base', 'display').gt(0);
      return hasSemiconductors || hasComputers || hasDisplays;
    }
    default:
      return true;
  }
}

/** Что база выпускает в секунду без действующих бустов: по этому растут подарки (EVENT_GIFT_MINUTES). */
export interface EventIncome {
  resources: Partial<Record<ResourceType, number>>;
  research: number;
}
const NO_INCOME: EventIncome = { resources: {}, research: 0 };

/** Подарок: выпавшее число или минуты выпуска — что больше. */
const gift = (rolled: number, perSecond: number | undefined): Decimal =>
  D(rolled).max(D(perSecond ?? 0).mul(EVENT_GIFT_MINUTES.get() * 60).floor());

/** Платформа, у которой на посту стоит боевой корабль: груз он не отдаст. Корабль в доке — не на посту. */
function guardedPlatform(state: GameState): string | null {
  const { posts } = fleetRoster(state.fleet?.ships ?? []);
  return state.galaxies.platforms.find((p) => (posts.get(p.id)?.dps ?? 0) > 0)?.name ?? null;
}

// Генератор случайных событий
export function generateRandomEvent(state: GameState, income: EventIncome = NO_INCOME): RandomEvent | null {
  const now = Date.now();
  
  // Фильтруем события по условиям
  const availableEvents = Object.values(EVENT_CONFIGS).filter(cfg => canGenerateEvent(cfg.type, state));
  
  if (availableEvents.length === 0) {
    return null;
  }
  
  // Выбираем тип события на основе весов
  const totalWeight = availableEvents.reduce((sum, cfg) => sum + cfg.weight, 0);
  let random = Math.random() * totalWeight;
  let selectedConfig = availableEvents[0];
  
  for (const config of availableEvents) {
    random -= config.weight;
    if (random <= 0) {
      selectedConfig = config;
      break;
    }
  }
  
  // Используем счетчик для гарантии уникальности
  const eventId = `event_${now}_${(eventIdCounter++).toString(36)}_${Math.random().toString(36).substr(2, 6)}`;
  
  // Генерируем эффекты на основе типа события и текущего состояния
  const effects = generateEventEffects(selectedConfig.type, state, income);
  
  // Генерируем описание
  const description = formatEventDescription(selectedConfig, effects, state);
  
  return {
    id: eventId,
    type: selectedConfig.type,
    title: effects?.repelledAt ? `${selectedConfig.title} отбит` : selectedConfig.title,
    description,
    icon: selectedConfig.icon,
    timestamp: now,
    effects,
    status: 'pending',
  };
}

// Генерация эффектов для события
function generateEventEffects(eventType: import('../gameTypes').RandomEventType, state: GameState, income: EventIncome): RandomEvent['effects'] {
  const made = income.resources;
  const config = EVENT_EFFECTS[eventType] as any;
  
  switch (eventType) {
    case 'meteor_shower': {
      const oreGain = gift(Math.floor(Math.random() * (config.oreGain.max - config.oreGain.min + 1) + config.oreGain.min), made.ore);
      const carbonGain = gift(Math.floor(Math.random() * (config.carbonGain.max - config.carbonGain.min + 1) + config.carbonGain.min), made.carbon);
      return {
        resourceGain: {
          ore: oreGain,
          carbon: carbonGain,
        },
      };
    }
    
    case 'scientific_breakthrough': {
      const baseGain = Math.floor(Math.random() * (config.baserpGain.max - config.baserpGain.min + 1) + config.baserpGain.min);
      return {
        researchPointsGain: gift(baseGain, income.research),
      };
    }
    
    case 'pirate_raid': {
      // Пиратский рейд наносит урон ресурсам на случайной платформе
      if (state.galaxies.platforms.length === 0) {
        return {};
      }
      const repelledAt = guardedPlatform(state);
      if (repelledAt !== null) return { repelledAt };
      /*
       * ВНИМАНИЕ: событие заявлено как «налёт на случайную платформу», но потери снимаются
       * с буфера БАЗЫ — resourceLoss применяется только к нему, адресации по платформе в
       * applyEventEffects нет. Выбор случайной платформы здесь раньше вычислялся и тут же
       * выбрасывался. Оставляю поведение как есть (это баланс, а не тип), но условие
       * «есть хотя бы одна платформа» сохраняю: без платформ налёта быть не должно.
       */
      // Пираты крадут 5-15% руды и меди
      const lossPercent = (Math.random() * 10 + 5) / 100;
      const oreCurrent = getBuf(state.grid.buffers, 'base', 'ore');
      const copperCurrent = getBuf(state.grid.buffers, 'base', 'copper');
      return {
        resourceLoss: {
          ore: oreCurrent.mul(lossPercent).floor(),
          copper: copperCurrent.mul(lossPercent).floor(),
        },
      };
    }
    
    case 'cosmic_anomaly': {
      // Случайный эффект
      const totalWeight = config.effects.reduce((sum: number, e: { weight: number }) => sum + e.weight, 0);
      let random = Math.random() * totalWeight;
      let selectedEffect = config.effects[0].type;
      
      for (const effect of config.effects) {
        random -= effect.weight;
        if (random <= 0) {
          selectedEffect = effect.type;
          break;
        }
      }
      
      switch (selectedEffect) {
        case 'resource_bonus':
          return {
            resourceGain: {
              ore: gift(100, made.ore),
              copper: gift(80, made.copper),
              steel: gift(60, made.steel),
            },
          };
        case 'resource_loss':
          // Не больше, чем лежит: «Журнал» хранит эти числа, и отнятое с пустого склада было бы неправдой.
          return {
            resourceLoss: {
              ore: getBuf(state.grid.buffers, 'base', 'ore').floor().min(50),
              copper: getBuf(state.grid.buffers, 'base', 'copper').floor().min(40),
            },
          };
        case 'production_boost':
          return {
            productionMultiplier: {
              duration: 60000,
              multiplier: 1.5,
            },
          };
        case 'rp_bonus':
          return {
            researchPointsGain: gift(200, income.research),
          };
        default:
          return {};
      }
    }
    
    case 'chain_reaction': {
      // Цепная реакция наносит урон производству энергии (теряется 10-20%)
      const energyCurrent = getBuf(state.grid.buffers, 'base', 'energy');
      const lossPercent = (Math.random() * 10 + 10) / 100;
      return {
        energyLoss: energyCurrent.mul(lossPercent).floor(),
      };
    }
    
    case 'synergy_discovery': {
      return {
        unlockRandomTechnology: true,
      };
    }
    
    case 'power_surge': {
      // Скачок энергии — добавляем бонус энергии вместо множителя
      const energyBonus = gift(Math.floor(Math.random() * 500 + POWER_SURGE_MIN), made.energy); // от 200–700 энергии
      return { resourceGain: energyWithinRoom({ energy: energyBonus }, energyStock(state)) };
    }
    
    case 'power_outage': {
      const energyCurrent = getBuf(state.grid.buffers, 'base', 'energy');
      // 30 %, но не меньше ста — и не больше, чем есть: иначе написали бы «потеряно 100» при запасе в 20.
      const energyLoss = energyCurrent.mul(0.3).floor().max(D(100)).min(energyCurrent.floor());
      return {
        energyLoss,
      };
    }
    
    case 'resource_cache': {
      const resources: Partial<Record<ResourceType, Decimal>> = {};
      const randomCount = Math.floor(Math.random() * 3) + 2; // 2-4 ресурса
      const shuffled = [...config.resourceTypes].sort(() => Math.random() - 0.5);
      
      for (let i = 0; i < randomCount && i < shuffled.length; i++) {
        const resType = shuffled[i] as ResourceType;
        const amount = Math.floor(Math.random() * (config.amountMultiplier.max - config.amountMultiplier.min + 1) + config.amountMultiplier.min);
        resources[resType] = gift(amount, made[resType]);
      }
      
      return {
        resourceGain: resources,
      };
    }
    
    case 'solar_flare': {
      // Солнечная вспышка — теряем электронику (процент от текущих запасов)
      const lossPercent = (Math.random() * 10 + 5) / 100; // 5-15%
      const resourceLoss: Partial<Record<ResourceType, Decimal>> = {};
      
      const semiconductorsCurrent = getBuf(state.grid.buffers, 'base', 'semiconductors');
      const computerCurrent = getBuf(state.grid.buffers, 'base', 'computer');
      const displayCurrent = getBuf(state.grid.buffers, 'base', 'display');
      
      if (semiconductorsCurrent.gt(0)) {
        resourceLoss.semiconductors = semiconductorsCurrent.mul(lossPercent).floor();
      }
      if (computerCurrent.gt(0)) {
        resourceLoss.computer = computerCurrent.mul(lossPercent).floor();
      }
      if (displayCurrent.gt(0)) {
        resourceLoss.display = displayCurrent.mul(lossPercent).floor();
      }
      
      return { resourceLoss };
    }
    
    default:
      return {};
  }
}

// Названия ресурсов на русском
const RESOURCE_NAMES_RU: Record<string, string> = {
  ore: 'руды',
  copper: 'меди',
  steel: 'стали',
  carbon: 'углерода',
  titanium: 'титана',
  uranium: 'урана',
  energy: 'энергии',
  semiconductors: 'полупроводников',
  computer: 'компьютеров',
  display: 'дисплеев',
  silicon: 'кремния',
  glass: 'стекла',
  plastic: 'пластика',
  fuel: 'топлива',
  alloy: 'сплава',
};

/** Что с рейдом делать дальше. О кораблях — только тому, кому открыт «Флот»: закрытый раздел не обещаем. */
const raidDefense = (state: GameState): string =>
  isSectionOpen('fleet', chapterPrestigeOf(state), state.scenario)
    ? 'Боевой корабль на посту у платформы отбил бы налёт.'
    : 'Турели от таких налётов не защищают.';

// Форматирование описания события
function formatEventDescription(config: import('../constants/randomEvents').EventConfig, effects: RandomEvent['effects'], state: GameState): string {
  if (effects?.repelledAt) {
    return `${platformTitle(effects.repelledAt)} под охраной: корабли на посту отбили налёт пиратов на груз. Потерь нет.`;
  }
  // Чем кончилась аномалия, известно только по выпавшему эффекту: шаблон у неё один на все четыре.
  const outcome = effects?.resourceGain ? 'Получено: {resources}.'
    : effects?.resourceLoss ? 'Потеряно: {resourcesLost}.'
    : effects?.researchPointsGain ? 'Получено {rpGain}.'
    : '';
  let description = config.descriptionTemplate.replace('{outcome}', outcome).trim();
  
  // Заменяем плейсхолдеры на реальные значения
  if (effects?.resourceGain) {
    const resources = Object.entries(effects.resourceGain)
      .map(([type, amount]) => `${wholeNumber(amount)} ${RESOURCE_NAMES_RU[type] || resourceLabel(type)}`)
      .join(', ');
    description = description.replace('{resources}', resources);
    description = description.replace('{oreGain}', wholeNumber((effects.resourceGain as any).ore));
    description = description.replace('{carbonGain}', wholeNumber((effects.resourceGain as any).carbon));
  }
  
  if (effects?.resourceLoss) {
    const resources = Object.entries(effects.resourceLoss)
      .filter(([_, amount]) => amount && amount.gt(0))
      .map(([type, amount]) => `${wholeNumber(amount)} ${RESOURCE_NAMES_RU[type] || resourceLabel(type)}`)
      .join(', ');
    description = description.replace('{resourcesLost}', resources || 'ничего');
    if (description.includes('{defense}')) description = description.replace('{defense}', raidDefense(state));
  }
  
  if (effects?.researchPointsGain) {
    const points = effects.researchPointsGain.toNumber();
    description = description.replace('{rpGain}', `${wholeNumber(points)} ${plural(points, 'очко', 'очка', 'очков')} исследований`);
  }
  
  if (effects?.energyLoss) {
    description = description.replace('{energyLoss}', wholeNumber(effects.energyLoss));
  }
  
  if (effects?.productionMultiplier) {
    const multiplierPercent = Math.round((effects.productionMultiplier.multiplier - 1) * 100);
    description = description.replace('{multiplier}', multiplierPercent.toString());
    description = description.replace('{duration}', (effects.productionMultiplier.duration / 1000).toString());
  }
  
  return description;
}
