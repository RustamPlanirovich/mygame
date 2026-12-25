/**
 * Тесты чистого слоя справки.
 *
 * ЧТО ИМЕННО ЗДЕСЬ ЛОВИТСЯ. Прошлая справка сломалась не «сложной логикой», а двумя тихими
 * дефектами: вкладка «Здания и Ресурсы» фильтровала статьи по категории, которой у них не
 * было (пустой экран), и текст с цифрами разошёлся с балансом. Оба класса проверяются:
 * структура оглавления (каждая запись живёт в существующем разделе, id уникальны) и
 * согласованность справочника с каталогом зданий.
 *
 * Компоненты сюда не тянутся: окружение тестов — node, без jsdom.
 */

import { describe, expect, it } from 'vitest';
import Decimal from 'break_eternity.js';
import { D } from '../../../core/math/format';
import type { Building, DemonId, RandomEventType, ResourceType } from '../../../core/gameTypes';
import { HELP_ENTRIES, HELP_ARTICLES, HELP_REFERENCES } from './articles';
import { HELP_SECTIONS, isReference } from './helpTypes';
import { searchHelp } from './helpSearch';
import { parseHelpMarkup } from './HelpArticle';
import { buildBuildingReference, buildingFacts, groupBuildings } from './buildingReference';
import { buildResourceReference, groupResources } from './resourceReference';
import { BUILDINGS_WITH_PROXIMITY } from '../../../core/constants/buildings';
import { evolutionSteps } from '../../../core/constants/buildingEvolutions';
import { galaxyBonusLimits } from '../../../core/systems/galaxyBonuses';
import { INITIAL_RESOURCES } from '../../../core/constants/initialState';
import { CULTURE_BUILDINGS } from '../../../core/constants/cultureBuildings';
import { POLICIES } from '../../../core/constants/policies';
import { tradeTerms } from '../../../core/systems/marketPrice';
import { INFLUENCE_PER_SECOND } from '../../../core/production/currencyRates';
import { REPEATABLE_RESEARCHES } from '../../../core/constants/repeatableResearch';
import { MARKET_EVENTS } from '../../../core/systems/baseMarket';
import { DIVIDEND_YIELD_CAP, dividendHourlyRate } from '../../../core/systems/investmentIncome';
import { FINANCE_CONFIG } from '../../../core/gameTypes.finance';
import { FUND_DEFINITIONS, LOAN_PRODUCTS, calculateInterestRate } from '../../../core/constants/funds';
import { DIVIDEND_PRINCIPAL_CAP, FUND_PRINCIPAL_CAP, INCOME_PAYOUT_MINUTES } from '../../../core/constants/financeParams';
import { loanOverpaymentPercent } from '../../../utils/loanCalculator';
import { stepLengthMs } from '../../../core/systems/stepClock';
import { DEMON_MASTERY } from '../../../core/systems/demonMastery';
import { DEMON_DEFS } from '../../../core/constants/progression';
import { GALAXIES } from '../../../core/constants/galaxies';
import { TECHNOLOGIES } from '../../../core/constants/technologies';
import { EVENT_CONFIGS, isRareEvent, type EventConfig } from '../../../core/constants/randomEvents';

// ─────────────────────────────────────────────────────────── оглавление

describe('оглавление справки', () => {
  it('id уникальны: иначе выбор темы открывал бы не ту статью', () => {
    const ids = HELP_ENTRIES.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('каждая запись лежит в существующем разделе', () => {
    const sections = new Set(HELP_SECTIONS.map((s) => s.id));
    for (const entry of HELP_ENTRIES) {
      expect(sections.has(entry.section), `${entry.id}: раздел "${entry.section}"`).toBe(true);
    }
  });

  it('в каждом разделе есть хотя бы одна запись — пустой раздел выглядит как поломка', () => {
    for (const section of HELP_SECTIONS) {
      const count = HELP_ENTRIES.filter((entry) => entry.section === section.id).length;
      expect(count, `раздел "${section.id}" пуст`).toBeGreaterThan(0);
    }
  });

  it('у статей непустой текст, у справочников — свой вид', () => {
    for (const entry of HELP_ENTRIES) {
      expect(entry.title.length).toBeGreaterThan(0);
      expect(entry.summary.length).toBeGreaterThan(0);
      if (isReference(entry)) {
        expect(['buildings', 'resources', 'technologies', 'policies']).toContain(entry.kind);
      } else {
        expect(entry.body.trim().length).toBeGreaterThan(200);
      }
    }
  });

  it('справочники объявлены только в разделе reference', () => {
    for (const reference of HELP_REFERENCES) {
      expect(reference.section).toBe('reference');
    }
  });

  it('поиск находит статью по слову из её текста, а не только из заголовка', () => {
    // «Гринвич» стоит только в тексте статей о том, когда начинается новый день.
    const { entries } = searchHelp({ query: 'полночь по Гринвичу', entries: HELP_ENTRIES, catalog: [], places: [], prestige: 0 });
    expect(entries.map((entry) => entry.id)).toContain('rewards');
  });
});

// ─────────────────────────────────────────────────────── разбор разметки

describe('разметка статей', () => {
  it('разбирает заголовки, списки, таблицы, врезки и формулы', () => {
    const blocks = parseHelpMarkup(
      [
        '## Заголовок',
        '',
        'Абзац из двух',
        'строк.',
        '',
        '### Подзаголовок',
        '- пункт один',
        '- пункт два',
        '',
        '1. первый',
        '2. второй',
        '',
        '| a | b |',
        '|---|---|',
        '| 1 | 2 |',
        '',
        '> важно',
        '',
        '! осторожно',
        '',
        '+ совет',
        '= x = y',
      ].join('\n'),
    );

    expect(blocks.map((b) => b.kind)).toEqual([
      'h2',
      'p',
      'h3',
      'ul',
      'ol',
      'table',
      'note',
      'note',
      'note',
      'formula',
    ]);

    const paragraph = blocks[1];
    if (paragraph.kind !== 'p') throw new Error('ожидался абзац');
    expect(paragraph.lines).toEqual(['Абзац из двух', 'строк.']);

    const table = blocks[5];
    if (table.kind !== 'table') throw new Error('ожидалась таблица');
    // Строка-разделитель `|---|---|` в вывод не попадает.
    expect(table.rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('не падает на пустом тексте', () => {
    expect(parseHelpMarkup('')).toEqual([]);
    expect(parseHelpMarkup('\n\n\n')).toEqual([]);
  });

  /*
   * Статьи набраны с мягким переносом, поэтому пункт списка почти всегда занимает несколько
   * строк исходника. Раньше сборщик пунктов останавливался на первой строке-продолжении, и
   * длинный пункт разваливался на список из одного элемента плюс абзац.
   */
  it('склеивает перенесённые строки пунктов списка', () => {
    const blocks = parseHelpMarkup(
      ['- первый пункт, который', 'перенесён на вторую строку;', '- второй пункт.'].join('\n'),
    );
    expect(blocks).toHaveLength(1);
    const list = blocks[0];
    if (list.kind !== 'ul') throw new Error('ожидался список');
    expect(list.items).toEqual([
      'первый пункт, который перенесён на вторую строку;',
      'второй пункт.',
    ]);
  });

  it('склеивает перенесённые строки нумерованного пункта', () => {
    const blocks = parseHelpMarkup(
      ['1. поставьте генератор:', 'без него ничего не работает.', '2. поставьте майнер.'].join('\n'),
    );
    expect(blocks).toHaveLength(1);
    const list = blocks[0];
    if (list.kind !== 'ol') throw new Error('ожидался нумерованный список');
    expect(list.items).toEqual([
      'поставьте генератор: без него ничего не работает.',
      'поставьте майнер.',
    ]);
  });

  it('врезка не съедает следующий блок', () => {
    const blocks = parseHelpMarkup(['> важно и', 'с переносом', '', '## Дальше'].join('\n'));
    expect(blocks.map((b) => b.kind)).toEqual(['note', 'h2']);
    const note = blocks[0];
    if (note.kind !== 'note') throw new Error('ожидалась врезка');
    expect(note.text).toBe('важно и с переносом');
  });

  it('каждая статья разбирается без потери текста', () => {
    for (const article of HELP_ARTICLES) {
      const blocks = parseHelpMarkup(article.body);
      expect(blocks.length, `${article.id}: пустой разбор`).toBeGreaterThan(0);
    }
  });
});

// ─────────────────────────────────────────────── числа статей и каталог (bigplan 71)

describe('числа в статьях сходятся с игрой', () => {
  const body = (id: string) => HELP_ARTICLES.find((a) => a.id === id)!.body;
  const building = (id: string) => BUILDINGS_WITH_PROXIMITY.find((b) => b.id === id)!;

  it.each(['turret_mk1', 'shield_mk1'])('цена обороны %s — из каталога', (id) => {
    const { name, baseCost, creditCost } = building(id);
    const price = `${baseCost.energy} ⚡ + ${baseCost.steel} стали + ${creditCost} ₡`;
    expect(body('combat-defense').split('\n').find((line) => line.includes(`${name} |`))).toContain(price);
  });

  it('щит не советуют раньше накопителя, в который влезет его цена', () => {
    const start = INITIAL_RESOURCES.energy.max;
    expect(building('turret_mk1').baseCost.energy!.lte(start)).toBe(true);
    const missing = building('shield_mk1').baseCost.energy!.sub(start);
    const batteries = missing.div(building('battery_mk1').productionMultipliers!.energy!).ceil().toNumber();
    expect(batteries).toBe(3);
    for (const id of ['quickstart', 'combat-defense']) {
      const text = body(id).replace(/\s+/g, ' ');
      expect(text, id).toMatch(/тр(и|ёх) «Малых Конденсатор/);
    }
    // В порядке приоритетов турель идёт первой: на неё стартового накопителя хватает.
    expect(body('combat-defense')).toMatch(/\n1\. [^\n]*турел/i);
  });

  it('«Свободный рынок» не обещает дешёвую покупку, раз её нет', () => {
    const plain = tradeTerms({ policyTradePrice: 1, sellCredits: 1, tradeMargin: 1 });
    const policy = tradeTerms({
      policyTradePrice: POLICIES.free_market.effects.tradePriceMultiplier!, sellCredits: 1, tradeMargin: 1,
    });
    expect(policy.buy).toBeGreaterThanOrEqual(plain.buy);
    expect(body('market')).not.toMatch(/÷ множитель_политик|покупку дешевле/);
    expect(body('market')).toMatch(/покупку не удешевля/);
  });

  it('таблица «сколько центров держит политику» верна для каждой политики (bigplan 72)', () => {
    const body = HELP_ARTICLES.find((e) => e.id === 'politics')!.body!;
    const span = (cell: string) => {
      const n = (cell.match(/\d[\d.]*/g) ?? []).map(Number);
      return [n[0], n[n.length - 1]] as const;
    };
    const rows = body.split('\n')
      .filter((line) => /^\| \d+(–\d+)? \| [\d.–]+\/с \| /.test(line))
      .map((line) => line.split('|').slice(1, 4).map(span));
    expect(rows.length).toBeGreaterThan(3);
    const perLevel = INFLUENCE_PER_SECOND.political_center_mk1;
    for (const p of Object.values(POLICIES)) {
      const row = rows.find(([cost]) => p.influenceCost >= cost[0] && p.influenceCost <= cost[1]);
      expect(row, p.name).toBeDefined();
      const [, upkeep, levels] = row!;
      const need = Math.ceil(p.influenceUpkeep / perLevel - 1e-9);
      expect(p.influenceUpkeep >= upkeep[0] && p.influenceUpkeep <= upkeep[1], `${p.name}: содержание`).toBe(true);
      expect(need >= levels[0] && need <= levels[1], `${p.name}: центров ${need}`).toBe(true);
    }
  });

  it('таблица повторяемых исследований — из каталога: прибавка и цена первого уровня (bigplan 72)', () => {
    const rows = body('repeatable-research').split('\n').filter((line) => line.startsWith('| '));
    for (const research of Object.values(REPEATABLE_RESEARCHES)) {
      const row = rows.find((line) => line.startsWith(`| ${research.name} |`));
      expect(row, research.name).toBeDefined();
      const [, , gain, price] = row!.split('|');
      expect(gain).toContain(`${research.effect.less ? '−' : '+'}${Math.round(research.valuePerLevel * 1000) / 10}%`);
      const amounts = (price.match(/\d[\d ]*/g) ?? []).map((n) => Number(n.replace(/ /g, '')));
      expect(amounts.sort((x, y) => x - y), research.name).toEqual(Object.values(research.baseCost).sort((x, y) => x - y));
    }
  });

  it('события рынка и наценка — те же, что в игре (bigplan 72)', () => {
    const rows = [...body('market').matchAll(/^\| ([^|]+) \| ×([\d.]+) \|$/gm)].map((m) => [m[1], Number(m[2])]);
    expect(new Map(rows as [string, number][])).toEqual(new Map(MARKET_EVENTS.map((e) => [e.name, e.multiplier])));
    const { sell, buy } = tradeTerms({ policyTradePrice: 1.25, sellCredits: 1.3, tradeMargin: 1.5 });
    expect(buy / sell).toBeCloseTo(1.3, 9);
    expect(body('market')).toContain('цена продажи × 1.3');
  });

  it('доход фондов, дивидендов и вклада — те же числа, что в расчёте; «годовых» и «в неделю» нет (bigplan 72)', () => {
    const text = body('finance');
    const rows = [...text.matchAll(/^\| ([^|]+) \| ([\d.]+)% \| (\d) \| ([\d ]+) \|$/gm)]
      .map((m) => [m[1], Number(m[2]), Number(m[3]), Number(m[4].replace(/ /g, ''))]);
    const real = FUND_DEFINITIONS.map((f) => [f.name, Math.round(f.hourlyIncome * 1000) / 10, f.riskLevel, f.minInvestment]);
    expect(new Set(rows.map(String))).toEqual(new Set(real.map(String)));

    const perHour = (percent: number) => `${Math.round(percent * 1000) / 10}%`;
    expect(text).toContain(`до ${perHour(dividendHourlyRate(DIVIDEND_YIELD_CAP))} стоимости бумаг в час`);
    expect(text).toContain(`${perHour((FINANCE_CONFIG.SAVINGS_INTEREST_RATE * 3_600_000) / FINANCE_CONFIG.INTEREST_INTERVAL_MS)} в час`);
    expect(INCOME_PAYOUT_MINUTES.get()).toBe(30);
    expect(text.match(/раз в 30 минут/g)).toHaveLength(2);
    expect(DIVIDEND_PRINCIPAL_CAP.get()).toBe(200_000);
    expect(FUND_PRINCIPAL_CAP.get()).toBe(200_000);
    expect(text.match(/первых 200 000 ₡/g)).toHaveLength(2);
    expect(text).not.toMatch(/годовых|в неделю/);
  });

  it('переплата по кредитам в таблице — от лучшего рейтинга до худшего допустимого (bigplan 72)', () => {
    const rows = [...body('finance').matchAll(/ \| ([\d.]+)–([\d.]+)% \| (\d+) дней/g)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]);
    const cost = (p: (typeof LOAN_PRODUCTS)[number], score: number) =>
      Math.round(loanOverpaymentPercent(calculateInterestRate(p.baseInterestRate, score), p.termDays) * 10) / 10;
    expect(rows).toEqual(LOAN_PRODUCTS.map((p) => [cost(p, 850), cost(p, p.minCreditScore), p.termDays]));
  });

  it('слова программиста и второе имя той же вещи в статьи не попадают (bigplan 77)', () => {
    const banned = /(?<![A-Za-zА-Яа-яё])(?:HP|DPS|dt|tick|SSE|Decimal|Quantum Points?|Ascension Points?|сейв[а-я]*|тик[аеиу]?|демон[а-я]*|прогон[а-я]*|квест[а-я]*|апгрейд[а-я]*|интерференц[а-я]*|оверкилл[а-я]*|оффлайн|десериализ[а-я]*)(?![A-Za-zА-Яа-яё])/gi;
    for (const { id, title, summary, body: text } of HELP_ARTICLES) {
      expect([...`${title}\n${summary}\n${text}`.matchAll(banned)].map((m) => m[0]), id).toEqual([]);
    }
  });

  it('сколько раз в секунду считается база, сказано верно', () => {
    expect(body('settings')).toContain(`${1000 / stepLengthMs(false)} раз в секунду, а в бою — ${1000 / stepLengthMs(true)}`);
  });

  it('событие названо каждое, и редкое — редким', () => {
    const text = body('events');
    for (const [type, event] of Object.entries(EVENT_CONFIGS) as [RandomEventType, EventConfig][]) {
      const row = text.split('\n').find((line) => line.includes(`${event.title} |`));
      expect(row, event.title).toBeDefined();
      expect(row!.includes('| редко |'), event.title).toBe(isRareEvent(type));
    }
  });

  it('цена открытия галактик в статье — та же, что спишут', () => {
    const rows = body('galaxies').split('\n');
    for (const galaxy of Object.values(GALAXIES)) {
      const name = galaxy.name.replace(/^\S+ /, '');
      const row = rows.find((line) => line.startsWith('| ') && line.includes(`${name} |`))!;
      expect(row, name).toBeDefined();
      if (!galaxy.unlockRequirement || !galaxy.unlockCost) continue;
      expect(row).toContain(`| ${TECHNOLOGIES[galaxy.unlockRequirement].name} |`);
      const { credits, influence } = galaxy.unlockCost;
      expect(row).toContain(credits >= 1e6 ? `${credits / 1e6} млн ₡` : `${credits / 1000} 000 ₡`);
      expect(row).toContain(influence >= 1000 ? `${Math.floor(influence / 1000)} ${String(influence % 1000).padStart(3, '0')}` : `${influence}`);
    }
  });

  it('подпрограммы: цена и чем открываются — из игры', () => {
    const rows = body('demons').split('\n');
    for (const id of Object.keys(DEMON_DEFS) as DemonId[]) {
      const row = rows.find((line) => line.startsWith(`| ${DEMON_DEFS[id].name} |`))!;
      expect(row, id).toBeDefined();
      expect(row).toContain(`${DEMON_DEFS[id].energyPerSecond.toString()} ⚡/с`);
      if (id !== 'night_shift') expect(row.split('|')[4]).toContain(String(DEMON_MASTERY[id].need));
    }
  });
});

// ────────────────────────────────────────────────── справочник зданий

/** Минимальный каталог: ровно те поля, по которым справочник делает выводы. */
function catalog(): Building[] {
  return [
    {
      id: 'miner_mk1',
      name: 'Авто-Майнер v1',
      description: 'Бур для железной руды.',
      baseCost: { energy: D(100) },
      creditCost: D(250),
      costFactor: 1.15,
      production: { ore: D(0.6) },
      energyConsumption: D(1.8),
      count: 3,
    },
    {
      id: 'solar_panel_mk1',
      name: 'Солнечная Панель v1',
      description: 'Энергия из света.',
      baseCost: { steel: D(20) },
      creditCost: D(400),
      costFactor: 1.15,
      production: { energy: D(3.5) },
      powerGridRadius: 5,
      count: 0,
    },
    {
      id: 'steel_smelter_mk1',
      name: 'Плавильня: Сталь',
      description: 'Руда + углерод → сталь.',
      baseCost: { energy: D(400), ore: D(120), carbon: D(60) },
      creditCost: D(800),
      costFactor: 1.15,
      consumption: { energy: D(1.2), ore: D(0.8), carbon: D(0.4) },
      production: { steel: D(0.4) },
      count: 0,
    },
    {
      id: 'turret_mk1',
      name: 'Турель Mk.I',
      description: 'Стреляет по Глитчам.',
      baseCost: { energy: D(450), steel: D(12) },
      creditCost: D(1200),
      costFactor: 1.18,
      production: {},
      combat: { dps: D(3), energyPerSecond: D(0.9) },
      count: 0,
    },
    {
      id: 'nuclear_power_plant',
      name: 'Атомная Электростанция',
      description: 'Реактор на обогащённом уране.',
      baseCost: { steel: D(400) },
      creditCost: D(25000),
      costFactor: 1.28,
      consumption: { enriched_uranium: D(0.03) },
      production: { energy: D(180) },
      powerGridRadius: 8,
      count: 0,
    },
  ];
}

describe('справка о культуре сходится с замками зданий (bigplan 73)', () => {
  const text = HELP_ARTICLES.map((article) => article.body).find((body) => body.includes('## Уровни культуры'))!;
  const level = (id: keyof typeof CULTURE_BUILDINGS) => CULTURE_BUILDINGS[id].requiredCultureLevel ?? 1;

  it('парк и библиотека — с начала, остальное — на названных уровнях', () => {
    expect([level('park_mk1'), level('library_mk1')]).toEqual([1, 1]);
    for (const id of Object.keys(CULTURE_BUILDINGS) as (keyof typeof CULTURE_BUILDINGS)[]) {
      const row = text.split('\n').find((line) => line.startsWith('| ') && line.includes(`«${CULTURE_BUILDINGS[id].name}»`));
      expect(row?.startsWith(`| ${level(id)} |`), id).toBe(true);
    }
  });
});

describe('справочник зданий', () => {
  it('раскладывает здания по группам по данным, а не по названию', () => {
    const facts = buildBuildingReference(catalog());
    const byId = new Map(facts.map((f) => [f.id, f]));

    // Добытчик определяется требованием месторождения — по названию его не отличить.
    expect(byId.get('miner_mk1')!.group).toBe('mining');
    expect(byId.get('solar_panel_mk1')!.group).toBe('energy');
    expect(byId.get('steel_smelter_mk1')!.group).toBe('production');
    expect(byId.get('turret_mk1')!.group).toBe('defense');
    expect(byId.get('nuclear_power_plant')!.group).toBe('energy');
  });

  it('культура — своей группой, со ставками и со своим замком, а не «с начала партии» (bigplan 77)', () => {
    const real = new Map(buildBuildingReference(BUILDINGS_WITH_PROXIMITY).map((b) => [b.id, b]));
    const library = real.get('library_mk1')!;
    expect(library.group).toBe('culture');
    expect(library.culture).toBe('Культура +2.00/с · ОИ +0.50/с · Счастье +2');
    expect(library.opens).toEqual(['глава 3']);
    expect(real.get('museum_mk1')!.opens).toEqual(['глава 3', '3-й уровень культуры']);
    // Первое здание игры не ждёт ничего.
    expect(real.get('generator_mk1')).toMatchObject({ opens: [], culture: null, unlockTechName: null });
  });

  it('различает пассивный и активный расход энергии', () => {
    const miner = buildingFacts(catalog()[0]);
    expect(miner.passiveEnergy?.eq(D(1.8))).toBe(true);
    expect(miner.activeEnergy).toBeNull();

    const smelter = buildingFacts(catalog()[2]);
    // 1.2 объявлено в consumption.energy — это активная часть, а не пассивная.
    expect(smelter.passiveEnergy).toBeNull();
    expect(smelter.activeEnergy?.eq(D(1.2))).toBe(true);
    // Энергия не попадает в список входного сырья: у неё своя строка.
    expect(smelter.consumption.map((e) => e.resource)).toEqual(['ore', 'carbon']);
  });

  it('месторождение под добытчиком берётся из таблицы игры', () => {
    expect(buildingFacts(catalog()[0]).requiredDeposit).toBe('ore');
    expect(buildingFacts(catalog()[1]).requiredDeposit).toBeNull();
  });

  it('мусор — 1% выпуска, но не у генераторов и панелей', () => {
    // 0.6 руды/с → 0.006 мусора/с.
    expect(buildingFacts(catalog()[0]).wastePerSecond).toBeCloseTo(0.006, 6);
    // Панель производит 3.5 энергии и не мусорит вовсе.
    expect(buildingFacts(catalog()[1]).wastePerSecond).toBe(0);
  });

  it('радиоактивные отходы считаются у ядерных зданий', () => {
    expect(buildingFacts(catalog()[4]).radioactivePerSecond).toBe(0.05);
    expect(buildingFacts(catalog()[0]).radioactivePerSecond).toBe(0);
  });

  it('маржа считается только когда торгуется вся цепочка', () => {
    // Руда 0.6/с × 2 ₡ = 1.2 ₡/с, входов нет.
    expect(buildingFacts(catalog()[0]).marketMarginPerSecond).toBeCloseTo(1.2, 6);
    // Сталь 0.4 × 15 − (руда 0.8 × 2 + углерод 0.4 × 4) = 6 − 3.2 = 2.8 ₡/с.
    expect(buildingFacts(catalog()[2]).marketMarginPerSecond).toBeCloseTo(2.8, 6);
    // Турель ничего не производит и не потребляет — сравнивать нечего.
    expect(buildingFacts(catalog()[3]).marketMarginPerSecond).toBeNull();
  });

  it('в поиск попадают id и ресурсы, а не только название', () => {
    const smelter = buildingFacts(catalog()[2]);
    expect(smelter.search).toContain('steel_smelter_mk1');
    expect(smelter.search).toContain('carbon');
  });

  it('группировка не теряет и не дублирует записи', () => {
    const facts = buildBuildingReference(catalog());
    const grouped = groupBuildings(facts);
    const total = grouped.reduce((sum, entry) => sum + entry.items.length, 0);
    expect(total).toBe(facts.length);
    for (const entry of grouped) expect(entry.items.length).toBeGreaterThan(0);
  });
});

// ────────────────────────────────────────────────── справочник ресурсов

describe('справочник ресурсов', () => {
  const baseCaps: Partial<Record<ResourceType, Decimal>> = {
    energy: D(500),
    ore: D(1000),
    carbon: D(800),
    steel: D(300),
    enriched_uranium: D(80),
  };

  it('связывает ресурс с производителями и потребителями', () => {
    const facts = buildResourceReference({ buildings: catalog(), baseCaps });
    const ore = facts.find((f) => f.id === 'ore');
    expect(ore).toBeDefined();
    expect(ore!.producedBy.map((l) => l.buildingId)).toEqual(['miner_mk1']);
    expect(ore!.consumedBy.map((l) => l.buildingId)).toEqual(['steel_smelter_mk1']);
    // Руда входит в стоимость плавильни — это третья, отдельная связь.
    expect(ore!.usedInCostOf.map((l) => l.buildingId)).toEqual(['steel_smelter_mk1']);
  });

  it('пассивный расход энергии учитывается как потребление', () => {
    const facts = buildResourceReference({ buildings: catalog(), baseCaps });
    const energy = facts.find((f) => f.id === 'energy')!;
    // Майнер объявляет расход только через energyConsumption; без его учёта энергия выглядела
    // бы почти никому не нужной.
    expect(energy.consumedBy.map((l) => l.buildingId)).toContain('miner_mk1');
    expect(energy.consumedBy.map((l) => l.buildingId)).toContain('steel_smelter_mk1');
  });

  it('ресурс без производителей всё равно попадает в справочник', () => {
    const facts = buildResourceReference({ buildings: catalog(), baseCaps });
    const uranium = facts.find((f) => f.id === 'enriched_uranium');
    expect(uranium).toBeDefined();
    expect(uranium!.producedBy).toHaveLength(0);
    // «Его негде взять» — это тоже ответ, и он полезнее отсутствующей строки.
    expect(uranium!.consumedBy.map((l) => l.buildingId)).toEqual(['nuclear_power_plant']);
  });

  it('списки отсортированы по убыванию ставки', () => {
    const facts = buildResourceReference({ buildings: catalog(), baseCaps });
    const energy = facts.find((f) => f.id === 'energy')!;
    for (let i = 1; i < energy.consumedBy.length; i++) {
      expect(energy.consumedBy[i - 1].amount.gte(energy.consumedBy[i].amount)).toBe(true);
    }
  });

  it('цена и торгуемость берутся из рыночных констант', () => {
    const facts = buildResourceReference({ buildings: catalog(), baseCaps });
    const steel = facts.find((f) => f.id === 'steel')!;
    expect(steel.tradeable).toBe(true);
    expect(steel.price?.eq(D(15))).toBe(true);

    const energy = facts.find((f) => f.id === 'energy')!;
    expect(energy.tradeable).toBe(false);
  });

  it('группировка не теряет записи', () => {
    const facts = buildResourceReference({ buildings: catalog(), baseCaps });
    const total = groupResources(facts).reduce((sum, entry) => sum + entry.items.length, 0);
    expect(total).toBe(facts.length);
  });
});

describe('числа справки — из каталогов (bigplan 73)', () => {
  const article = (id: string) => HELP_ARTICLES.find((a) => a.id === id)!;

  it('ступени эволюции: справка обещала 100/250/500, а здания развиваются с двадцатого уровня', () => {
    const evolution = article('evolution');
    for (const { level, multiplier } of evolutionSteps()) {
      expect(evolution.body).toContain(`| ${level} | ×${multiplier} |`);
      expect(evolution.summary).toContain(String(level));
    }
    const everywhere = HELP_ARTICLES.map((a) => `${a.summary}\n${a.body}`).join('\n');
    expect(everywhere).not.toMatch(/100\s*\/\s*250\s*\/\s*500/);
  });

  it('бонусы процедурных галактик названы все, с пределами', () => {
    const text = article('galaxies').body;
    for (const { label, cap } of galaxyBonusLimits()) {
      expect(text, label).toMatch(new RegExp(`\\| ${label.replace(/[()]/g, '.')} \\| [^|]+ \\| ${cap} \\|`));
    }
  });
});
