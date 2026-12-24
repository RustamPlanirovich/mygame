/**
 * Экономика каталога зданий: ни одно здание не работает себе в убыток и не печатает деньги
 * (аудит 12.2026, п. 105, 106, 107, 200).
 *
 * Перебирается ВЕСЬ каталог, а не список «проверенных»: 22 убыточных рецепта из 44 никто не
 * заметил именно потому, что смотрели на отдельные здания. Новое здание попадает сюда само; если
 * его выпуск не с чем сравнить, его надо вписать в NOT_PRICED с причиной — молча оно не пройдёт.
 */
import { describe, expect, it } from 'vitest';
import { getTunedBuildingCatalog } from '../core/constants/buildings';
import { MARKET_BASE_PRICES_BY_RESOURCE } from '../core/constants/market';
import { CULTURE_BUILDINGS, scienceToResearchRate } from '../core/constants/cultureBuildings';
import { AUTO_STOP_ENERGY_PRICE } from '../core/systems/autoStop';
import { CONTRACT_CREDIT_SHARE, LATE_GOODS_PRICES } from '../core/systems/contracts';
import { RP_PER_SECOND } from '../core/production/currencyRates';
import type { Building, ResourceType } from '../core/gameTypes';

const catalog = getTunedBuildingCatalog();
const byId = (id: string) => catalog.find((b) => b.id === id)!;
const priceOf = (res: string): number | undefined => MARKET_BASE_PRICES_BY_RESOURCE[res as ResourceType]?.toNumber();
const entries = (amounts: Building['consumption'] | undefined) =>
  Object.entries(amounts ?? {}).map(([res, amount]) => [res, amount!.toNumber()] as const);
const goods = (amounts: Building['consumption'] | undefined) => entries(amounts).filter(([res]) => res !== 'energy');
const worth = (amounts: Building['consumption'] | undefined) =>
  goods(amounts).reduce((sum, [res, amount]) => sum + amount * (priceOf(res) ?? NaN), 0);

/** Энергия в работе: расход в рецепте плюс пассивный — для игрока это одно и то же. */
const energyUse = (b: Building) => (b.consumption?.energy?.toNumber() ?? 0) + (b.energyConsumption?.toNumber() ?? 0);
const energyCost = (b: Building) => energyUse(b) * AUTO_STOP_ENERGY_PRICE.get();

const recipes = catalog.filter((b) => goods(b.consumption).length > 0);

/** Законные исключения: выпуск этих зданий рыночной ценой не измерить. */
const NOT_PRICED: Record<string, string> = {
  gas_power_plant_mk1: 'станция: сравнивается с солнечной панелью ниже',
  fuel_power_plant_mk1: 'станция: сравнивается с солнечной панелью ниже',
  nuclear_power_plant: 'станция: сравнивается с солнечной панелью ниже',
  cooling_system_mk1: 'выпуска нет: охлаждает соседние фермы и серверы',
  quantum_lab_mk1: 'выпуск — очки исследований',
  warp_assembly_mk1: 'варп-ядра не продаются: вход следующих ступеней',
  quantum_lab_mk2: 'квантовые компьютеры не продаются: вход следующих ступеней',
  antimatter_reactor_mk1: 'антиматерия не продаётся: вход следующих ступеней',
  singularity_chamber_mk1: 'ядра сингулярности не продаются: вход следующих ступеней',
  temporal_forge_mk1: 'кристаллы времени не продаются: вход следующих ступеней',
  rift_generator_mk1: 'разрывы не продаются: вход следующих ступеней',
  omega_synthesizer_mk1: 'омега-материя не продаётся: вход следующих ступеней',
  ascension_altar_mk1: 'эссенция вознесения: применения пока нет, решает владелец',
};

const isLate = (b: Building) => goods(b.production).some(([res]) => res in LATE_GOODS_PRICES);
const isPriced = (b: Building) => {
  const out = goods(b.production);
  return out.length > 0 && [...out, ...goods(b.consumption)].every(([res]) => priceOf(res) !== undefined);
};

describe('рецепты выгоднее продажи сырья (п. 105)', () => {
  const priced = recipes.filter(isPriced);

  it.each(priced.map((b) => [b.id, b] as const))('%s: выпуск дороже сырья и энергии', (_id, b) => {
    const raw = worth(b.consumption);
    const out = worth(b.production);
    expect(out / raw).toBeGreaterThanOrEqual(1.25);
    expect((out - raw - energyCost(b)) / raw).toBeGreaterThan(0.1);
  });

  it('проверены все рецепты каталога: у остальных есть причина, и лишних причин нет', () => {
    const rest = recipes.filter((b) => !isPriced(b) && !isLate(b)).map((b) => b.id);
    expect(rest.sort()).toEqual(Object.keys(NOT_PRICED).sort());
    expect(priced.length).toBeGreaterThan(40);
  });
});

describe('продукция поздних заводов (п. 107)', () => {
  it.each(recipes.filter(isLate).map((b) => [b.id, b] as const))(
    '%s: заказ без бонуса за скорость покрывает сырьё и энергию',
    (_id, b) => {
      const spent = worth(b.consumption) + energyCost(b);
      const paid = goods(b.production).reduce(
        (sum, [res, amount]) => sum + amount * LATE_GOODS_PRICES[res as ResourceType]!.toNumber() * CONTRACT_CREDIT_SHARE.get(),
        0,
      );
      expect(paid).toBeGreaterThanOrEqual(spent);
      // И не печатает деньги: с бонусом +50% — не больше чем вдвое.
      expect(paid * 1.5).toBeLessThan(spent * 2);
    },
  );

  it('у каждого товара со справочной ценой есть завод', () => {
    const made = new Set(catalog.flatMap((b) => goods(b.production).map(([res]) => res)));
    for (const res of Object.keys(LATE_GOODS_PRICES)) {
      expect(made.has(res), res).toBe(true);
      expect(priceOf(res), `${res} уже продаётся на рынке`).toBeUndefined();
    }
  });
});

/** За сколько минут здание вернёт свою цену: кредиты и ресурсы по рынку против чистой выручки. */
const paybackMinutes = (b: Building) => {
  const price = (b.creditCost?.toNumber() ?? 0) + worth(b.baseCost);
  return price / (worth(b.production) - worth(b.consumption)) / 60;
};

describe('срок окупаемости (п. 106)', () => {
  it('конденсатор тёмной материи — от четверти часа до двух', () => {
    const minutes = paybackMinutes(byId('dark_matter_condenser_mk1'));
    expect(minutes).toBeGreaterThan(15);
    expect(minutes).toBeLessThan(120);
  });

  it('колония — в одном ряду с соседними поздними зданиями', () => {
    const neighbours = ['spaceship_factory_mk1', 'space_station_factory_mk1', 'robot_factory_mk1', 'satellite_factory_mk1']
      .map((id) => paybackMinutes(byId(id)));
    const minutes = paybackMinutes(byId('space_colony_mk1'));
    expect(minutes).toBeGreaterThan(Math.min(...neighbours) * 0.75);
    expect(minutes).toBeLessThan(Math.max(...neighbours) * 1.5);
  });

  it('построенная колония не требует содержания: старым владельцам она не в убыток', () => {
    const colony = byId('space_colony_mk1');
    expect(goods(colony.consumption)).toEqual([]);
    expect(energyUse(colony)).toBe(0);
    expect(worth(colony.production)).toBeGreaterThan(0);
    expect(colony.production.energy!.toNumber()).toBeGreaterThan(0);
  });

  it('ни одно здание не возвращает цену быстрее трёх минут', () => {
    for (const b of catalog) {
      if (goods(b.production).length === 0 || goods(b.production).some(([res]) => priceOf(res) === undefined)) continue;
      expect(paybackMinutes(b), b.id).toBeGreaterThan(3);
    }
  });
});

/** Клетки и энергия на `rate` единиц ресурса в секунду вместе со всей цепочкой; из производителей — лучший. */
function chain(res: string, rate: number): { cells: number; energy: number } {
  const options = catalog
    .filter((p) => (p.production[res as ResourceType]?.toNumber() ?? 0) > 0)
    .map((p) => {
      const cells = rate / p.production[res as ResourceType]!.toNumber();
      let total = { cells, energy: cells * energyUse(p) };
      for (const [input, amount] of goods(p.consumption)) {
        const part = chain(input, amount * cells);
        total = { cells: total.cells + part.cells, energy: total.energy + part.energy };
      }
      return total;
    });
  expect(options.length, res).toBeGreaterThan(0);
  return options.sort((a, b) => a.cells - b.cells)[0];
}

describe('станции на топливе не хуже солнечной панели (п. 200)', () => {
  const solar = byId('solar_panel_mk1').production.energy!.toNumber();

  it.each(['gas_power_plant_mk1', 'fuel_power_plant_mk1', 'nuclear_power_plant'])('%s: энергия на клетку вместе с добычей топлива', (id) => {
    const plant = byId(id);
    let cells = 1;
    let energy = plant.production.energy!.toNumber() - energyUse(plant);
    for (const [res, amount] of goods(plant.consumption)) {
      const fuel = chain(res, amount);
      cells += fuel.cells;
      energy -= fuel.energy;
    }
    expect(energy / cells).toBeGreaterThan(solar);
  });
});

describe('лаборатория суперкомпьютеров (п. 200)', () => {
  const price = (b: Pick<Building, 'baseCost' | 'creditCost'>) => (b.creditCost?.toNumber() ?? 0) + worth(b.baseCost);
  const lab = byId('supercomputer_lab_mk1');
  const labScience = RP_PER_SECOND.supercomputer_lab_mk1;

  it('даёт науку по цене университета', () => {
    const university = CULTURE_BUILDINGS.university_mk1;
    const science = university.sciencePerSecond.toNumber() * scienceToResearchRate();
    expect(price(lab) / labScience).toBeLessThan((price(university) / science) * 1.1);
  });

  it('дешевле центров исследований на ту же науку, когда четыре центра уже стоят', () => {
    const center = byId('research_center_mk1');
    const need = labScience / RP_PER_SECOND.research_center_mk1;
    let centers = 0;
    for (let i = 0; i < need; i++) centers += price(center) * Math.pow(center.costFactor, 4 + i);
    expect(price(lab)).toBeLessThan(centers);
  });
});
