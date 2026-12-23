import { describe, expect, it } from 'vitest';
import Decimal from 'break_eternity.js';
import { RESOURCE_LABEL } from '../core/constants/labels';
import type { Building, ResourceState, ResourceType } from '../core/gameTypes';
import { generateRecommendation, predictBottlenecks } from './bottleneckDetector';

const D = (n: number) => new Decimal(n);

/** Потребитель ресурса без единого производителя: запас тает и советчик обязан его назвать. */
const drain = (resource: ResourceType) => {
  const buildings = [
    { id: 'x', name: 'Потребитель', count: 1, production: {}, consumption: { [resource]: D(1) } },
  ] as unknown as Building[];
  const resources = { [resource]: { amount: D(100), max: D(1000) } } as unknown as Record<ResourceType, ResourceState>;
  return { buildings, resources };
};

describe('советы аналитики называют ресурс по-русски', () => {
  it.each(Object.keys(RESOURCE_LABEL).filter((id) => id !== 'energy') as ResourceType[])('%s', (resource) => {
    const { buildings, resources } = drain(resource);
    const found = predictBottlenecks(buildings, resources, 1);
    expect(found).toHaveLength(1);
    expect(found[0].recommendation).toContain(RESOURCE_LABEL[resource]);
  });

  // Второй текст собирает другая функция, и сырой id жил именно в ней.
  it.each(['critical', 'high', 'medium', 'low'] as const)('совет при дефиците «%s»', (severity) => {
    for (const resource of Object.keys(RESOURCE_LABEL) as ResourceType[]) {
      for (const producers of [[], ['x']]) {
        const text = generateRecommendation(resource, severity, D(producers.length), D(3), producers);
        expect(text).toContain(`«${RESOURCE_LABEL[resource]}»`);
      }
    }
  });
});
