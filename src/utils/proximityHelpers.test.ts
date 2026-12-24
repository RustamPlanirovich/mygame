/**
 * Районы и соседство: быстрый пересчёт против прежнего перебора (аудит 12.2026, п. 80).
 *
 * Постройка пересчитывает близость всей базы, и прежний код сравнивал все здания со всеми — на
 * тысяче зданий рывок в 130 мс. Ускорение имеет смысл, только если множители остались теми же:
 * они умножают выпуск, и расхождение в одну клетку игрок увидел бы как «завод стал хуже».
 * Эталон ниже — прежний алгоритм, переписанный дословно; сетки случайные, но с закреплённым сидом.
 */

import { describe, expect, it } from 'vitest';
import type { Building, ProximityRule } from '../core/gameTypes';
import { BUILDINGS_WITH_PROXIMITY } from '../core/constants/buildings';
import { hexDistance } from '../core/math/hexGeometry';
import { createHexCellIndex } from '../core/math/hexCellIndex';
import { getBuildingCategory } from '../core/math/proximity';
import { dbscan, detectDistricts, getDistrictBonusForBuilding } from '../core/math/districts';
import { getBuildingsWithCoordinates, updateAllProximityMultipliers } from './proximityHelpers';

const catalog = BUILDINGS_WITH_PROXIMITY;

/** mulberry32: одинаковые сетки на каждой машине. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Layout {
  name: string;
  tiles: Record<string, string>;
}

/** Поле `width × height`, занятое на долю `fill`; `block` > 1 — здания стоят кварталами одного вида. */
function layout(seed: number, width: number, height: number, fill: number, block = 1): Layout {
  const random = seeded(seed);
  const kinds = new Map<string, string>();
  const tiles: Record<string, string> = {};
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      if (random() >= fill) continue;
      const quarter = `${Math.floor(x / block)}:${Math.floor(y / block)}`;
      if (!kinds.has(quarter)) kinds.set(quarter, catalog[Math.floor(random() * catalog.length)].id);
      tiles[`${x},${y}`] = block === 1 ? catalog[Math.floor(random() * catalog.length)].id : kinds.get(quarter)!;
    }
  }
  return { name: `сид ${seed}, ${width}×${height}, ${Math.round(fill * 100)}%, квартал ${block}`, tiles };
}

const LAYOUTS: Layout[] = [];
for (let seed = 1; seed <= 60; seed++) {
  const random = seeded(seed * 1000);
  const width = 3 + Math.floor(random() * 22);
  const height = 3 + Math.floor(random() * 22);
  LAYOUTS.push(layout(seed, width, height, 0.1 + random() * 0.9, 1 + (seed % 5)));
}
// Края: одна строка, один столбец, пустое поле и сплошная застройка.
LAYOUTS.push(layout(101, 30, 1, 1, 6), layout(102, 1, 30, 1, 6), layout(103, 12, 12, 0), layout(104, 14, 14, 1, 7));

// ─── Эталон: как считалось раньше ────────────────────────────────────────────

const cellOf = (b: Building) => `${b.coord!.x},${b.coord!.y}`;

function referenceDbscan(buildings: Building[], epsilon: number, minPoints: number): Building[][] {
  const visited = new Set<string>();
  const clusters: Building[][] = [];
  for (const building of buildings) {
    if (visited.has(cellOf(building))) continue;
    visited.add(cellOf(building));
    const near = (b: Building, c: Building) =>
      hexDistance(b.coord!.x, b.coord!.y, c.coord!.x, c.coord!.y) <= epsilon;
    const neighbors = buildings.filter((b) => cellOf(b) !== cellOf(building) && near(b, building));
    if (neighbors.length < minPoints - 1) continue;
    const cluster = [building];
    const queue = [...neighbors];
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (visited.has(cellOf(current))) continue;
      visited.add(cellOf(current));
      cluster.push(current);
      const next = buildings.filter(
        (b) => cellOf(b) !== cellOf(current) && !visited.has(cellOf(b)) && near(b, current),
      );
      if (next.length >= minPoints - 1) queue.push(...next);
    }
    clusters.push(cluster);
  }
  return clusters;
}

function referenceRule(rule: ProximityRule, self: Building, all: Building[]): number {
  const types = rule.targetBuildingType === undefined ? null : [rule.targetBuildingType].flat();
  const count = all.filter((b) => {
    const distance = hexDistance(b.coord!.x, b.coord!.y, self.coord!.x, self.coord!.y);
    if (distance === 0 || distance > rule.radius) return false;
    if (types && !(types as string[]).includes(b.id)) return false;
    return !rule.targetCategory || getBuildingCategory(b) === rule.targetCategory;
  }).length;
  if (count < (rule.minCount || 1)) return 1;
  const effective = Math.min(count, rule.maxCount || Infinity);
  if (rule.type === 'bonus') return 1 + (rule.multiplier - 1) * effective;
  if (rule.type === 'penalty') return Math.max(0, 1 - (1 - rule.multiplier) * effective);
  return 1;
}

function referenceMultipliers(tiles: Record<string, string>): Map<string, number> {
  const placed = getBuildingsWithCoordinates(catalog, tiles);
  const districts = detectDistricts(placed);
  const byId = new Map<string, number[]>();
  for (const b of placed) {
    const proximity = (b.proximityRules ?? []).reduce((m, rule) => m * referenceRule(rule, b, placed), 1);
    const list = byId.get(b.id) ?? [];
    list.push(proximity * getDistrictBonusForBuilding(b, districts).bonus);
    byId.set(b.id, list);
  }
  return new Map([...byId].map(([id, list]) => [id, list.reduce((sum, m) => sum + m, 0) / list.length]));
}

// ─── Тот же результат ────────────────────────────────────────────────────────

describe('быстрый пересчёт близости равен прежнему перебору', () => {
  it('районы: те же группы, в том же порядке, на всех сетках', () => {
    let clusters = 0;
    for (const { name, tiles } of LAYOUTS) {
      const placed = getBuildingsWithCoordinates(catalog, tiles);
      const print = (list: Building[][]) => list.map((c) => c.map(cellOf).join(' '));
      for (const [epsilon, minPoints] of [[4, 3], [1, 2], [2, 4]]) {
        const expected = referenceDbscan(placed, epsilon, minPoints);
        expect(print(dbscan(placed, epsilon, minPoints)), `${name}, шаг ${epsilon}`).toEqual(print(expected));
        clusters += expected.length;
      }
    }
    // Иначе «совпало» могло бы значить «ни одного района ни там, ни там».
    expect(clusters).toBeGreaterThan(500);
  });

  it('множители зданий: число в число', () => {
    let changed = 0;
    for (const { name, tiles } of LAYOUTS) {
      const expected = referenceMultipliers(tiles);
      for (const b of updateAllProximityMultipliers(catalog, tiles)) {
        const want = expected.get(b.id) ?? 1;
        expect(b.proximityMultiplier, `${name}: ${b.id}`).toBe(want);
        if (want !== 1) changed++;
      }
    }
    expect(changed).toBeGreaterThan(500);
  });

  it('счёт клеток в радиусе равен гексагональному расстоянию — у края поля и при любой чётности', () => {
    const cells = createHexCellIndex();
    const size = 11;
    for (let x = 0; x < size; x++) for (let y = 0; y < size; y++) cells.set(x, y, (x * 7 + y) % 2);
    for (let x = -2; x < size + 2; x++) {
      for (let y = -2; y < size + 2; y++) {
        for (const radius of [0, 1, 2, 3, 4, 7]) {
          let expected = 0;
          for (let a = 0; a < size; a++) {
            for (let b = 0; b < size; b++) {
              const distance = hexDistance(x, y, a, b);
              if (distance > 0 && distance <= radius && (a * 7 + b) % 2 === 1) expected++;
            }
          }
          expect(cells.countAround(x, y, radius, Uint8Array.of(0, 1)), `${x},${y} r${radius}`).toBe(expected);
        }
      }
    }
  });
});

// ─── Без лишней работы ───────────────────────────────────────────────────────

describe('пересчёт не сравнивает всех со всеми', () => {
  const tiles = layout(7, 20, 20, 1, 4).tiles;
  const count = Object.keys(tiles).length;

  it('районы читают координаты каждого здания считаное число раз', () => {
    let reads = 0;
    const placed = getBuildingsWithCoordinates(catalog, tiles).map((b) => {
      const { coord } = b;
      return Object.defineProperty({ ...b }, 'coord', { get: () => (reads++, coord) });
    });
    dbscan(placed, 4, 3);
    expect(reads).toBeLessThanOrEqual(count * 4);
  });

  it('правило проверяется на здание каталога, а не на каждую пару клеток', () => {
    let checks = 0;
    const rule: ProximityRule = {
      type: 'bonus',
      radius: 3,
      multiplier: 1.1,
      description: '',
      get targetCategory() {
        checks++;
        return 'mining' as const;
      },
    };
    updateAllProximityMultipliers(catalog.map((b) => ({ ...b, proximityRules: [rule] })), tiles);
    expect(checks).toBeLessThanOrEqual(catalog.length * 3);
  });
});
