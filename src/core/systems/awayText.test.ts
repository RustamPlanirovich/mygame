/** Рассказ об отлучке (bigplan 77): первая строка отвечает, работала ли база, а каждая беда ведёт на место. */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { computeOfflineMining, type OfflineMiningReport } from './offlineProgress';
import { emptyBaseAway } from './offlineProgress.fixture';
import { awayNotice, tellAway } from './awayText';
import { forecastText, type AwayForecast } from './awayForecast';

const HOUR = 3600;
const NAMES: Record<string, string> = { gas_well_mk1: 'Газовая скважина', oil_rig_mk1: 'Нефтяная скважина', titanium_smelter: 'Титановый завод' };
const nameOf = (id: string) => NAMES[id] ?? id;
const report = (patch: Partial<OfflineMiningReport>): OfflineMiningReport => ({
  ...computeOfflineMining(emptyBaseAway(patch.elapsedSeconds ?? 8 * HOUR))!.report,
  goods: 14,
  ...patch,
});
const tell = (patch: Partial<OfflineMiningReport>) => tellAway(report(patch), nameOf);
const TEN = ['natural_gas', 'steel', 'sand', 'ore', 'ice', 'carbon', 'oil', 'glass', 'plastic', 'copper'] as const;

describe('первая строка', () => {
  it('работала всё время', () => {
    expect(tell({ work: { kind: 'all' } })).toMatchObject({ title: 'Вас не было 8 ч', headline: 'База работала всё время.', stopped: [], storesFull: false });
  });

  it('встала — сколько проработала и почему', () => {
    const story = tell({ work: { kind: 'stopped', seconds: 2400 }, full: [...TEN, 'energy'] });
    expect(story.headline).toBe('База работала 40 мин, потом встала: полны 10 складов из 14.');
    expect(story.stopped).toEqual([{ text: 'Склады полны: природный газ, сталь, песок и ещё 7', target: { to: 'warehouse' } }]);
    expect(story.storesFull).toBe(true);
  });

  it('полный накопитель энергии — не беда и склад расширять не просит', () => {
    const story = tell({ work: { kind: 'all' }, full: ['energy'] });
    expect(story.stopped).toEqual([]);
    expect(story.storesFull).toBe(false);
  });

  it('стояла, замедлилась, строить ещё нечего', () => {
    const starving = [{ resource: 'titanium' as const, building: 'titanium_smelter', tiles: ['3,1'] }];
    expect(tell({ work: { kind: 'none' }, starving }).headline).toBe('База стояла всё время: кончилось сырьё — титан.');
    expect(tell({ work: { kind: 'slowed', share: 0.42 }, starving: [{ ...starving[0], resource: 'energy' }] }).headline).toBe(
      'База сбавила ход до 42 %: кончилась энергия.',
    );
    expect(tell({ goods: 0 }).headline).toContain('некому');
  });
});

describe('что стоит и что случилось', () => {
  it('сырьё, энергия и жилы ведут на место', () => {
    const { stopped } = tell({
      starving: [
        { resource: 'titanium', building: 'titanium_smelter', tiles: ['3,1'] },
        { resource: 'energy', building: 'gas_well_mk1', tiles: ['5,5', '6,5'] },
      ],
      ruined: [{ tile: '0,2', building: 'gas_well_mk1' }],
    });
    expect(stopped).toEqual([
      { text: 'Не хватает энергии — 2 здания', target: { to: 'section', section: 'power' } },
      { text: 'Нет сырья: титан — 1 завод', target: { to: 'tile', key: '3,1' } },
      { text: 'Жила кончилась: Газовая скважина (0, 2)', target: { to: 'tile', key: '0,2' } },
    ]);
  });

  it('стройка, контракты, экспедиция, серия', () => {
    const { happened } = tell({
      done: [{ tile: '1,1', building: 'oil_rig_mk1', kind: 'upgrade', level: 14 }, { tile: '2,1', building: 'gas_well_mk1', kind: 'build' }],
      contractsLost: 4,
      expeditionDone: true,
      streakLost: 4,
    });
    expect(happened.map((r) => r.text)).toEqual([
      'Улучшено: Нефтяная скважина, ур. 14',
      'Построено: Газовая скважина',
      'Истекли контракты: 4',
      'Экспедиция вернулась',
      'Серия наград за вход прервалась (было 4 дня)',
    ]);
    expect(happened[0].target).toEqual({ to: 'tile', key: '1,1' });
  });

  it('двадцать достроек — не двадцать строк', () => {
    const done = Array.from({ length: 20 }, (_, i) => ({ tile: `${i},0`, building: 'oil_rig_mk1', kind: 'build' as const }));
    const { happened } = tell({ done });
    expect(happened).toHaveLength(4);
    expect(happened[3].text).toBe('Достроено ещё 17 зданий');
  });
});

describe('пришло и потрачено', () => {
  it('у полного склада — за сколько наполнился, у сырья — на сколько хватило, крохи не показываем', () => {
    const story = tell({
      gains: [
        { resource: 'steel', amount: D(120), capped: true, fullAfter: 19 * 60 },
        { resource: 'ore', amount: D(40), capped: false },
        { resource: 'energy', amount: D(0.27), capped: false },
      ],
      spent: [{ resource: 'titanium', amount: D(31), lastedSeconds: 60 }],
      policies: { ids: ['overtime'], spent: D(2160), offAfter: null },
    });
    expect(story.came.map((r) => [r.resource, r.amount, r.note])).toEqual([['steel', '+120', 'полон за 19 мин'], ['ore', '+40', undefined]]);
    expect(story.spent[0]).toMatchObject({ amount: '−31', note: 'хватило на 1 мин' });
    expect(story.spent[1].label).toBe('«Сверхурочная работа»');
    expect(story.spent[1].amount).toMatch(/^−2.*влияния$/);
  });

  it('в «Журнал» уходит то же самое одним абзацем', () => {
    const { title, message } = awayNotice(tell({
      work: { kind: 'stopped', seconds: 2400 }, full: ['steel'], goods: 2,
      gains: [{ resource: 'steel', amount: D(120), capped: true, fullAfter: 1140 }],
    }));
    expect(title).toBe('Вас не было 8 ч');
    expect(message).toBe('База работала 40 мин, потом встала: полон 1 склад из 2. Склад полон: сталь. Пришло: сталь +120 (полон за 19 мин).');
  });
});

describe('мелкая строка', () => {
  const night = (paidShare: number, efficiency: number) => ({ nightShift: { paidShare, efficiency, energyFee: D(1) }, efficiency });

  it('без «Ночной смены» — 75 % и как поднять; с ней — 95 %', () => {
    const plain = tell({});
    expect(plain.foot).toMatch(/^Без вас база идёт на 75 % и не дольше 12 ч\. /);
    expect(plain.night).toEqual({ text: 'Поднять до 95 % — «Ночная смена»', target: { to: 'icarus', tab: 'automation' } });
    const full = tell(night(1, 0.95));
    expect(full.foot).toContain('на 95 %');
    expect(full.night).toBeUndefined();
  });

  it('энергии на смену не хватило — сказано, на сколько времени', () => {
    expect(tell(night(0.4, 0.83)).night?.text).toBe('«Ночная смена» работала 40 % времени: избытка энергии на неё не хватило');
  });

  it('ушёл на сутки — видно, что засчитано двенадцать часов', () => {
    expect(tell({ elapsedSeconds: 24 * HOUR, creditedSeconds: 12 * HOUR }).foot).toContain('не дольше 12 ч — столько и засчитано');
  });
});

describe('если уйти сейчас', () => {
  const forecast = (patch: Partial<AwayForecast>): AwayForecast => ({ stops: [], goods: 5, fullNow: 0, efficiency: 0.75, ...patch });

  it('два ближайших события словами', () => {
    expect(forecastText(forecast({
      stops: [{ resource: 'natural_gas', kind: 'full', after: 1200 }, { resource: 'steel', kind: 'full', after: 3600 }, { resource: 'ore', kind: 'full', after: 7200 }],
    }))).toBe('Если уйти сейчас: через 20 мин встанет природный газ, через 1 ч — сталь.');
    expect(forecastText(forecast({
      stops: [{ resource: 'titanium', kind: 'dry', after: 70 }, { resource: 'steel', kind: 'full', after: 3600 }],
    }))).toBe('Если уйти сейчас: через 1 мин кончится титан, через 1 ч встанет сталь.');
    // «Через 1 с» на экране мигало бы.
    expect(forecastText(forecast({ stops: [{ resource: 'sand', kind: 'full', after: 2 }] }))).toBe('Если уйти сейчас: меньше чем через минуту встанет песок.');
  });

  it('всё спокойно, всё уже стоит, базы ещё нет', () => {
    expect(forecastText(forecast({}))).toBe('Если уйти сейчас, база не встанет.');
    // Уже полные склады стоят и без того — молчать о них нельзя.
    expect(forecastText(forecast({ goods: 14, fullNow: 13 }))).toBe('Если уйти сейчас: 13 складов из 14 уже полны, остальное не встанет.');
    expect(forecastText(forecast({ fullNow: 5 }))).toContain('полны все склады');
    expect(forecastText(forecast({ goods: 0 }))).toBe('');
  });
});
