import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import {
  barView,
  barsSignature,
  depositView,
  depositsSignature,
  describeBuilding,
  type BarCell,
  type LiveMapState,
} from './mapSignature';

const smelter = describeBuilding({ production: { steel: 1 }, consumption: { ore: 2, energy: 5 } });
const generator = describeBuilding({ production: { energy: 10 }, consumption: { carbon: 1 }, powerGridRadius: 3 });

const cell = (patch: Partial<BarCell> = {}): BarCell => ({ key: '1,1', powered: true, logistics: 1, info: smelter, ...patch });
const live = (patch: Partial<LiveMapState> = {}): LiveMapState => ({
  buffers: { '1,1': { ore: '10' } },
  depositReserves: undefined,
  energyEfficiency: 1,
  pollutionEfficiency: 1,
  hull: 1,
  ...patch,
});

describe('каталог глазами карты', () => {
  it('энергия не вход: пустой она быть не может', () => {
    expect(smelter).toEqual({ isSource: false, hasBar: true, energyOnly: false, delivers: true, inputs: [{ resource: 'ore', perSecond: 2 }] });
    expect(generator).toMatchObject({ isSource: true, energyOnly: true });
  });

  it('дальность режет только тот выпуск, который везут: станциям и турелям «−45 %» не пишут (bigplan 73)', () => {
    const delivers = Object.fromEntries(BUILDINGS_WITH_PROXIMITY.map((b) => [b.id, describeBuilding(b).delivers]));
    expect(delivers).toMatchObject({ steel_smelter_mk1: true, solar_panel_mk1: false, turret_mk1: false });
  });

  it('здание без выпуска и потребления полосы не имеет', () => {
    expect(describeBuilding({ production: {} }).hasBar).toBe(false);
  });
});

describe('подпись полос', () => {
  it('шаг подменил буферы, а видно то же — подпись та же', () => {
    const cells = [cell()];
    const before = barsSignature(cells, live());
    expect(barsSignature(cells, live({ buffers: { '1,1': { ore: '9.37' } } }))).toBe(before);
  });

  it('корпус пробит — полосы перерисовываются', () => {
    expect(barsSignature([cell()], live({ hull: 0.7 }))).not.toBe(barsSignature([cell()], live()));
  });

  it('буфер изменили на месте, ссылка прежняя — подпись это видит', () => {
    const buffers = { '1,1': { ore: '10' } };
    const cells = [cell()];
    const before = barsSignature(cells, live({ buffers }));
    buffers['1,1'].ore = '0';
    expect(barsSignature(cells, live({ buffers }))).not.toBe(before);
  });

  it('меняется от всего, что рисуется: вход, энергосеть, загрязнение, склад, питание', () => {
    const base = barsSignature([cell()], live());
    const changed = [
      barsSignature([cell()], live({ buffers: { '1,1': { ore: '1.9' } } })),
      barsSignature([cell()], live({ buffers: {} })),
      barsSignature([cell()], live({ energyEfficiency: 0.8 })),
      barsSignature([cell()], live({ pollutionEfficiency: 0.6 })),
      barsSignature([cell({ logistics: 0.7 })], live()),
      barsSignature([cell({ powered: false })], live()),
    ];
    for (const s of changed) expect(s).not.toBe(base);
  });

  it('дрожание эффективности внутри ступени полосу не перерисовывает', () => {
    const cells = [cell()];
    expect(barsSignature(cells, live({ energyEfficiency: 0.8004 }))).toBe(
      barsSignature(cells, live({ energyEfficiency: 0.8011 })),
    );
  });

  it('цвет считается по точному значению, а не по ступени: 89 % — уже не зелёный', () => {
    expect(barView(cell(), live({ energyEfficiency: 0.89 }))).toEqual({ tone: 'warn', length: 0.9 });
    expect(barView(cell(), live({ energyEfficiency: 0.9 }))).toEqual({ tone: 'ok', length: 0.9 });
  });

  it('пустой вход — полная красная полоса, источник запитан сам от себя', () => {
    expect(barView(cell(), live({ buffers: {} }))).toEqual({ tone: 'bad', length: 1 });
    expect(barView(cell({ info: generator, powered: false }), live({ buffers: { '1,1': { carbon: '5' } } }))).toEqual({
      tone: 'ok',
      length: 1,
    });
  });
});

describe('подпись жил', () => {
  const full = { '2,2': { left: '1000', total: '1000' }, '3,3': { left: '1000', total: '1000' } };
  const mined = { key: '2,2', mined: true };
  const free = { key: '3,3', mined: false };

  it('добыча по чуть-чуть под шахтой не видна, выработка — видна', () => {
    const before = depositsSignature([mined, free], full);
    expect(depositsSignature([mined, free], { ...full, '2,2': { left: '3', total: '1000' } })).toBe(before);
    expect(depositsSignature([mined, free], { ...full, '2,2': { left: '0', total: '1000' } })).not.toBe(before);
  });

  it('свободная жила бледнеет ступенями', () => {
    const sig = (left: string) => depositsSignature([free], { '3,3': { left, total: '1000' } });
    expect(sig('998')).toBe(sig('1000'));
    expect(sig('700')).not.toBe(sig('1000'));
    // Почти пустая и пустая — разное: на пустую шахту уже не поставить.
    expect(sig('1')).not.toBe(sig('0'));
  });

  it('клетка без записи о запасе — полная жила, а не выработанная (старые сейвы)', () => {
    expect(depositView(undefined, '3,3')).toEqual({ exhausted: false, left: 1 });
  });
});
