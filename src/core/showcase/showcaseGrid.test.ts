import { describe, expect, it } from 'vitest';
import type { DepositType } from '../gameTypes';
import {
  buildShowcaseGrid,
  showcaseCombatInput,
  SHOWCASE_DEPOSIT_RATIOS,
  SHOWCASE_LEVELS,
  type ShowcaseBuildingInput,
  type ShowcaseGrid,
  type ShowcaseStatus,
} from './showcaseGrid';
import { depositRatio, isDepositExhausted, isTileRuined, requiredDepositForBuilding } from '../systems/deposits';
import { jobProgress } from '../systems/construction';
import { isInputStarved } from '../systems/flowMap';
import { tileEfficiency } from '../systems/tileEfficiency';
import { computeBaseDefenseStatus, countBaseDefense } from '../systems/baseDefenseStatus';

/*
 * Проверяем не поля сетки, а то, что из них НАРИСУЕТ карта: те же предикаты, по которым
 * FactoryGrid решает, серая ли иконка, есть ли дуга стройки и какого цвета полоса. Витрина,
 * у которой поле выставлено, а предикат его не видит, показала бы «обычное» здание вместо
 * руины — и заметить это можно только глазами.
 */

const DEPOSITS: DepositType[] = ['ore', 'ice', 'carbon', 'oil', 'uranium'];

const BUILDINGS: ShowcaseBuildingInput[] = [
  { id: 'generator_mk1', production: { energy: 5 }, powerGridRadius: 4 },
  { id: 'miner_mk1', production: { ore: 1 }, consumption: { energy: 1 } },
  { id: 'warehouse_mk1', production: {}, logisticsRadius: 5 },
  { id: 'steel_smelter_mk1', production: { steel: 1 }, consumption: { ore: 2, carbon: 1, energy: 1 } },
  { id: 'turret_mk1', production: {} },
  { id: 'shield_mk1', production: {} },
  // Хвост каталога, чтобы он переносился на второй ряд.
  ...Array.from({ length: 20 }, (_, i) => ({ id: `filler_${i}`, production: { steel: 1 } })),
];

const byId = new Map(BUILDINGS.map((b) => [b.id, b]));
const NOW = 1_700_000_000_000;

function build(catalogStatus: ShowcaseStatus = 'normal'): ShowcaseGrid {
  return buildShowcaseGrid({ buildings: BUILDINGS, deposits: DEPOSITS, catalogStatus, now: NOW });
}

/** Ключи клеток ряда, идущего сразу под заголовком. */
function rowUnder(grid: ShowcaseGrid, titlePrefix: string, rows = 1): string[] {
  const t = grid.titles.find((x) => x.text.startsWith(titlePrefix));
  if (!t) throw new Error(`нет заголовка «${titlePrefix}»`);
  const keys: string[] = [];
  for (let y = t.y + 1; y <= t.y + rows; y++) {
    for (let x = 0; x < grid.width; x++) if (grid.cells[`${x},${y}`]) keys.push(`${x},${y}`);
  }
  return keys;
}

/** Цвет полосы эффективности — тем же расчётом, что в FactoryGrid с подменами витрины. */
function toneAt(grid: ShowcaseGrid, key: string) {
  const b = byId.get(grid.tiles[key])!;
  const produced = Object.keys(b.production ?? {});
  const starved = Object.entries(b.consumption ?? {}).some(
    ([res, need]) => res !== 'energy' && isInputStarved(Number(grid.buffers[key]?.[res] ?? 0), Number(need)),
  );
  return tileEfficiency({
    powered: Boolean(grid.powered[key]) || (b.powerGridRadius ?? 0) > 0,
    energyOnly: produced.length > 0 && produced.every((r) => r === 'energy'),
    energyEfficiency: 1,
    pollutionEfficiency: 1,
    hull: 1,
    logisticsEfficiency: grid.logistics[key] ?? 1,
    starved,
  }).tone;
}

describe('витрина: раскладка', () => {
  it('каждое здание каталога стоит в блоке «Все здания» ровно один раз', () => {
    const grid = build();
    const rows = Math.ceil(BUILDINGS.length / grid.width);
    const catalog = rowUnder(grid, 'Все здания', rows).map((k) => grid.tiles[k]);
    expect(catalog.sort()).toEqual(BUILDINGS.map((b) => b.id).sort());
  });

  it('все клетки внутри поля, а база — не под зданием', () => {
    const grid = build();
    for (const key of Object.keys(grid.cells)) {
      const [x, y] = key.split(',').map(Number);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(grid.width);
      expect(y).toBeLessThan(grid.height);
    }
    const baseKey = `${grid.basePos.x},${grid.basePos.y}`;
    expect(grid.cells[baseKey]?.kind).toBe('base');
    expect(grid.tiles[baseKey]).toBeUndefined();
  });

  it('заголовки стоят на пустых строках: текст не ложится на иконки', () => {
    const grid = build();
    for (const { y } of grid.titles) {
      for (let x = 0; x < grid.width; x++) expect(grid.cells[`${x},${y}`]).toBeUndefined();
    }
  });
});

describe('витрина: месторождения', () => {
  it('каждый тип показан во всех остатках, и карта видит именно этот остаток', () => {
    const grid = build();
    const keys = rowUnder(grid, 'Месторождения', SHOWCASE_DEPOSIT_RATIOS.length);
    expect(keys).toHaveLength(DEPOSITS.length * SHOWCASE_DEPOSIT_RATIOS.length);

    SHOWCASE_DEPOSIT_RATIOS.forEach((ratio, row) => {
      DEPOSITS.forEach((dep, x) => {
        const k = keys[row * DEPOSITS.length + x];
        expect(grid.deposits[k]).toBe(dep);
        expect(depositRatio(grid.depositReserves, k)).toBeCloseTo(ratio);
        expect(isDepositExhausted(grid.depositReserves, k)).toBe(ratio === 0);
      });
    });
  });
});

describe('витрина: состояния здания', () => {
  const grid = build();
  const [normal, disabled, building, upgrading, unpowered, starved, logistics, highlighted, selected, minerOk, minerRuined] =
    rowUnder(grid, 'Состояния здания');

  it('обычное здание сыто, запитано и с зелёной полосой', () => {
    expect(toneAt(grid, normal)).toBe('ok');
    expect(grid.tileDisabled[normal]).toBeUndefined();
    expect(grid.tileJobs[normal]).toBeUndefined();
  });

  it('отключённое, строящееся и улучшаемое — через те же поля, что читает карта', () => {
    expect(grid.tileDisabled[disabled]).toBe(true);
    expect(grid.tileJobs[building]?.kind).toBe('build');
    expect(grid.tileJobs[upgrading]?.kind).toBe('upgrade');
  });

  it('дуга стройки стоит на месте, пока админ разглядывает витрину', () => {
    const job = grid.tileJobs[building];
    const hourLater = NOW + 3_600_000;
    expect(jobProgress(job, NOW)).toBeCloseTo(0.35, 5);
    expect(jobProgress(job, hourLater)).toBeCloseTo(0.35, 5);
  });

  it('без питания, пусто на входе и штраф логистики дают красную и жёлтую полосу', () => {
    expect(grid.powered[unpowered]).toBeUndefined();
    expect(toneAt(grid, unpowered)).toBe('bad');
    expect(toneAt(grid, starved)).toBe('bad');
    expect(grid.powered[starved]).toBe(true);
    expect(toneAt(grid, logistics)).toBe('warn');
  });

  it('подсветка и выделение — только у своих клеток', () => {
    expect(Object.keys(grid.highlighted)).toEqual([highlighted]);
    expect(grid.massSelected).toEqual([selected]);
  });

  it('руина — добытчик на выработанной жиле; рядом тот же добытчик целый', () => {
    const dep = requiredDepositForBuilding(grid.tiles[minerRuined]);
    expect(dep).toBe('ore');
    expect(isTileRuined(dep, grid.depositReserves, minerRuined)).toBe(true);
    expect(isTileRuined(dep, grid.depositReserves, minerOk)).toBe(false);
    expect(grid.deposits[minerRuined]).toBe('ore');
  });

  it('строка уровней покрывает бейдж на одну, две и три цифры', () => {
    const levels = rowUnder(grid, 'Уровни').map((k) => grid.tileLevels[k]).filter(Boolean);
    expect(levels).toEqual([...SHOWCASE_LEVELS]);
  });
});

describe('витрина: весь каталог в выбранном состоянии', () => {
  it('«разрушено» ломает только добытчиков, остальным объясняет почему', () => {
    const grid = build('ruined');
    const rows = Math.ceil(BUILDINGS.length / grid.width);
    for (const k of rowUnder(grid, 'Все здания', rows)) {
      const dep = requiredDepositForBuilding(grid.tiles[k]);
      expect(isTileRuined(dep, grid.depositReserves, k)).toBe(dep !== null);
      expect(Boolean(grid.cells[k].unsupported)).toBe(dep === null);
    }
  });

  it('«штраф логистики» не достаётся складу и добытчику — как в игре', () => {
    const grid = build('logistics');
    const rows = Math.ceil(BUILDINGS.length / grid.width);
    const penalized = rowUnder(grid, 'Все здания', rows).filter((k) => grid.logistics[k] !== undefined);
    const ids = penalized.map((k) => grid.tiles[k]);
    expect(ids).not.toContain('warehouse_mk1');
    expect(ids).not.toContain('miner_mk1');
    expect(ids).toContain('steel_smelter_mk1');
  });

  it('заголовок каталога называет выбранное состояние', () => {
    expect(build('disabled').titles.at(-1)?.text).toMatch(/отключено/);
  });
});

describe('витрина: оборона', () => {
  const grid = build();
  const counts = countBaseDefense(grid.tiles, grid.tileDisabled, grid.tileJobs);
  const status = (mode: Parameters<typeof showcaseCombatInput>[0]) =>
    computeBaseDefenseStatus(showcaseCombatInput(mode), counts, NOW + 3_600_000);

  it('в тишине подсветки нет', () => {
    expect(status('calm').alarm).toBe(false);
  });

  it('«оборона держит» — турели стреляют, щит заряжен', () => {
    const s = status('defended');
    expect(s.alarm).toBe(true);
    expect(s.firing).toBe(true);
    expect(s.shieldDown).toBe(false);
    expect(s.shieldRatio).toBeGreaterThan(0);
  });

  it('«не справляется» — турели без энергии, щит пробит, база под уроном', () => {
    const s = status('strained');
    expect(s.turretsStarved).toBe(true);
    expect(s.shieldDown).toBe(true);
    expect(s.takingDamage).toBe(true);
  });
});
