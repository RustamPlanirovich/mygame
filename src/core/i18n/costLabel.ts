import { resourceIcon, resourceLabel } from './label';

/**
 * Подпись строки цены: в ценах рядом с ресурсами стоят валюты, а их в словаре ресурсов нет —
 * `resourceLabel('credits')` вернул бы «Credits». Каждая панель заводила свой словарик, и в нём
 * не хватало половины ресурсов: повторяемые исследования печатали «integrated_circuit» и
 * «dark_matter» (аудит 12.2026, п. 188).
 */
const CURRENCY: Record<string, { label: string; icon: string }> = {
  credits: { label: 'Кредиты', icon: '💰' },
  researchPoints: { label: 'Очки исследований', icon: '🔬' },
  influence: { label: 'Влияние', icon: '👑' },
  quantumPoints: { label: 'Quantum Points', icon: '✨' },
};

export function costLabel(id: string): string {
  return CURRENCY[id]?.label ?? resourceLabel(id);
}

/** Значок строки цены. У части ресурсов это буквы, а не эмодзи: рисовать через `hasGlyph`. */
export function costIcon(id: string): string {
  return CURRENCY[id]?.icon ?? resourceIcon(id);
}
