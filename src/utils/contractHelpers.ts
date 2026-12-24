import Decimal from 'break_eternity.js';
import type {
  Contract,
  ContractAnalysis,
  ContractResourceAnalysis,
  ResourceType,
  GameState,
} from '../core/gameTypes';
import { resourceLabel } from '../core/i18n/label';
import { formatNumber } from '../core/math/format';

/**
 * Вычисляет детальный анализ контракта
 * Показывает игроку, успеет ли он выполнить контракт в срок
 */
export function analyzeContract(
  contract: Contract,
  state: GameState
): ContractAnalysis {
  const now = Date.now();
  const timeLeft = (contract.expiresAt - now) / 1000; // секунд до истечения
  const totalTime = (contract.expiresAt - contract.acceptedAt) / 1000;

  const perResource: ContractResourceAnalysis[] = [];
  let longestEta = 0;
  let criticalResource: ResourceType | null = null;
  let noRoom: { resource: ResourceType; needed: Decimal; capacity: Decimal } | null = null;

  // Анализ каждого ресурса
  for (const [resType, required] of Object.entries(contract.requirements)) {
    const resource = resType as ResourceType;
    const currentRaw = state.grid.buffers.base?.[resource];
    // Чистый приход ресурса. Раньше читали `buffers.production`, которого нет, и карточка писала
    // «не производится» про сталь и про продукцию заводов, на которую пришёл заказ (п. 107).
    const production = state.resources[resource]?.production ?? new Decimal(0);
    
    // Конвертируем в Decimal если не Decimal уже
    const current = typeof currentRaw === 'string' || typeof currentRaw === 'number' 
      ? new Decimal(currentRaw || 0) 
      : currentRaw || new Decimal(0);

    const needed = required instanceof Decimal ? required : new Decimal(required);
    const remaining = Decimal.max(0, needed.minus(current));
    // Больше склада не накопить, сколько ни жди. Лежащее сверх лимита уже лежит — оно в `current`.
    const capacity = state.resources[resource]?.max ?? null;
    if (remaining.gt(0) && capacity && needed.gt(capacity)) noRoom ??= { resource, needed, capacity };
    
    // Рассчитываем ETA (время до готовности)
    let etaSeconds = 0;
    if (remaining.gt(0)) {
      if (production.lte(0)) {
        etaSeconds = Infinity; // Производство нулевое - никогда не выполним
      } else {
        etaSeconds = remaining.div(production).toNumber();
      }
    }

    const willComplete = etaSeconds < timeLeft;
    const isBottleneck = etaSeconds > longestEta && !willComplete;

    if (isBottleneck) {
      longestEta = etaSeconds;
      criticalResource = resource;
    }

    perResource.push({
      resource,
      needed,
      current,
      remaining,
      production,
      etaSeconds,
      willComplete,
      isBottleneck,
    });
  }

  // Время до полного выполнения всех требований
  const timeToComplete = Math.max(...perResource.map(r => r.etaSeconds));

  // Определяем общий статус
  let overallStatus: ContractAnalysis['overallStatus'];
  if (noRoom) {
    overallStatus = 'no_room';
  } else if (timeToComplete === 0) {
    overallStatus = 'ready'; // Можно сдавать прямо сейчас
  } else if (timeToComplete < timeLeft * 0.5) {
    overallStatus = 'on_track'; // Уверенно успеваем
  } else if (timeToComplete < timeLeft) {
    overallStatus = 'at_risk'; // Впритык, но успеем
  } else {
    overallStatus = 'will_fail'; // Не успеем
  }

  // Успеет ли заказ в первую половину срока: считаем от выдачи, а не от открытия панели.
  const speedBonus = totalTime - timeLeft + timeToComplete < totalTime * 0.5;

  // Генерируем подсказку
  const suggestion = noRoom
    ? `📦 ${resourceLabel(noRoom.resource)} не поместится: склад вмещает ${formatNumber(noRoom.capacity)}, а нужно ${formatNumber(noRoom.needed)}. Расширьте склад или дождитесь другого заказа.`
    : generateSuggestion(perResource, overallStatus, criticalResource, timeLeft);

  return {
    perResource,
    overallStatus,
    criticalResource,
    suggestion,
    timeToComplete,
    speedBonus,
  };
}

/**
 * Генерирует подсказку для игрока на основе анализа
 */
function generateSuggestion(
  perResource: ContractResourceAnalysis[],
  status: ContractAnalysis['overallStatus'],
  criticalResource: ResourceType | null,
  timeLeft: number
): string {
  if (status === 'ready') {
    return '✅ Все ресурсы готовы! Можете сдать контракт прямо сейчас.';
  }

  if (status === 'on_track') {
    return '🟢 Всё идёт по плану. Контракт будет выполнен вовремя.';
  }

  if (status === 'at_risk') {
    const critical = perResource.find(r => r.resource === criticalResource);
    if (!critical) return '⚠️ Время поджимает! Следите за производством.';
    
    const productionNeeded = critical.remaining.div(timeLeft);
    const currentProduction = critical.production;
    const deficit = productionNeeded.minus(currentProduction);

    if (deficit.lte(0)) {
      return '⚠️ Впритык, но успеете. Не останавливайте производство!';
    }

    return `⚠️ Узкое место: ${resourceLabel(critical.resource)}. Нужно увеличить производство на ${deficit.toFixed(1)}/сек.`;
  }

  // will_fail
  const critical = perResource.find(r => r.resource === criticalResource);
  if (!critical) return '❌ Контракт не будет выполнен вовремя.';

  const productionNeeded = critical.remaining.div(timeLeft);
  const currentProduction = critical.production;
  const deficitPercent = productionNeeded.div(currentProduction.gt(0) ? currentProduction : new Decimal(1)).minus(1).times(100);

  if (currentProduction.lte(0)) {
    return `❌ ${resourceLabel(critical.resource)} не производится! Постройте производящие здания.`;
  }

  return `❌ Не успеете! ${resourceLabel(critical.resource)}: нужно увеличить производство на ${deficitPercent.toFixed(0)}%.`;
}

/**
 * Форматирует время в читаемый вид
 */
export function formatTimeRemaining(seconds: number): string {
  if (seconds === Infinity) return '∞';
  if (seconds <= 0) return '0с';

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  if (hours > 0) {
    return `${hours}ч ${minutes}м`;
  }
  if (minutes > 0) {
    return `${minutes}м ${secs}с`;
  }
  return `${secs}с`;
}

/**
 * Получить иконку статуса
 */
export function getStatusIcon(status: ContractAnalysis['overallStatus']): string {
  switch (status) {
    case 'ready': return '✅';
    case 'on_track': return '🟢';
    case 'at_risk': return '⚠️';
    case 'will_fail': return '❌';
    case 'no_room': return '📦';
    default: return '❓';
  }
}

/**
 * Получить цвет статуса для UI
 */
export function getStatusColor(status: ContractAnalysis['overallStatus']): string {
  switch (status) {
    case 'ready': return 'text-green-400';
    case 'on_track': return 'text-green-400';
    case 'at_risk': return 'text-yellow-400';
    case 'will_fail':
    case 'no_room': return 'text-red-400';
    default: return 'text-gray-400';
  }
}
