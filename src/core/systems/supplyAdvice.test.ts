import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { QUANTUM_BLUEPRINTS, blueprintForTechnology } from '../constants/blueprints';
import { GALAXIES } from '../constants/galaxies';
import { TECHNOLOGIES } from '../constants/technologies';
import type { DepositType, TechnologyId } from '../gameTypes';
import { galaxyPlainName } from './galaxyTexts';
import { supplyAdvice, supplyHint, type SupplyState } from './supplyAdvice';

// До эры главы и без закрытых чертежом: технология из будущей эры сама открыла бы главу (chapterEvidencePrestige).
const known = (maxEra: number) =>
  Object.fromEntries(
    Object.values(TECHNOLOGIES).map((t) => [t.id, t.era <= maxEra && !blueprintForTechnology(t.id as TechnologyId)]),
  );

function state(over: {
  deposits?: DepositType[]; busy?: boolean; tech?: Record<string, boolean>; prestige?: number; met?: boolean; blueprints?: string[];
} = {}): SupplyState {
  const deposits = Object.fromEntries((over.deposits ?? ['ore', 'ice']).map((d, i) => [`${i},0`, d]));
  return {
    grid: { tiles: over.busy ? Object.fromEntries(Object.keys(deposits).map((k) => [k, 'storage_mk1'])) : {}, deposits, basePos: { x: 9, y: 9 } },
    buildings: BUILDINGS_WITH_PROXIMITY,
    research: { technologies: over.tech ?? known(over.prestige === 0 ? 3 : 6) },
    prestige: { prestigeCount: over.prestige ?? 4, blueprints: over.blueprints ?? QUANTUM_BLUEPRINTS.map((b) => b.id) },
    scenario: { completedIds: [], unlockedAll: true, waveNear: false },
    culture: { currentLevel: 1 },
    npcTrader: { met: over.met ?? true },
    galaxies: { platforms: [], unlockedGalaxies: [] },
  } as unknown as SupplyState;
}

describe('где взять ресурс, который база не делает (bigplan 71)', () => {
  it('титана на планете нет — шахту не советуют, называют настоящие источники', () => {
    const hint = supplyHint('titanium', state());
    expect(hint).toContain('на этой планете нет');
    expect(hint).toContain('Торговца');
    // Не «на платформе вообще», а в какой галактике: иначе титан искали перебором (bigplan 77).
    const named = Object.values(GALAXIES).find((g) => hint.includes(`«${galaxyPlainName(g.name)}»`))!;
    expect(named.availableDeposits).toContain('titanium');
    expect(hint).not.toContain('Постройте');
  });

  // «Рынок» здесь называли, даже когда он ресурсом не торговал, — и не называли бы теперь, когда торгует (bigplan 73).
  it('на «Рынок» посылает, только когда он этим торгует', () => {
    expect(supplyHint('titanium', state())).toContain('Купите на «Рынке» во вкладке «Торговля»');
    const locked = supplyHint('titanium', state({ tech: {} }));
    expect(locked).not.toContain('Торговля');
    expect(locked).toContain('«Игроки»');
    // Завод открыт — его товар продаёт и рынок, но пока раздел закрыт, о нём ни слова.
    expect(supplyHint('titanium', state({ deposits: ['titanium'] }))).toContain('или купите партию на «Рынке»');
    expect(supplyHint('steel', state({ prestige: 0 }))).not.toContain('Рынке');
  });

  it('кнопка ведёт туда, куда зовёт текст, а не к шахте без жилы (bigplan 73)', () => {
    const place = (over: Parameters<typeof state>[0]) => supplyAdvice('chrome', state(over)).place;
    expect(place({ deposits: ['chrome'] })).toEqual({ kind: 'build', category: 'mining' });
    for (const met of [true, false]) {
      const { text, place: to } = supplyAdvice('chrome', state({ met }));
      expect(text).toContain('на этой планете нет');
      expect(to).not.toBeNull();
      expect(to!.kind).not.toBe('build');
      if (!met) expect(to!.kind).not.toBe('trader');
    }
    // Первый забег: рынка, Торговца и платформ ещё нет — вести некуда, и кнопки нет.
    expect(place({ prestige: 0, met: false, tech: {} })).toBeNull();
  });

  it('здание уже стоит, но занято работой или выключено — второе такое же не советуют (bigplan 73)', () => {
    const placed = (grid: object) => {
      const base = state({ deposits: ['titanium', 'titanium'] });
      return supplyHint('titanium', { ...base, grid: { ...base.grid, tiles: { '0,0': 'titanium_mine_mk1' }, ...grid } } as SupplyState);
    };
    expect(placed({ tileJobs: { '0,0': { kind: 'upgrade' } } })).toContain('идёт улучшение');
    expect(placed({ tileDisabled: { '0,0': true } })).toContain('остановлен');
    expect(placed({})).toMatch(/^Постройте/);
  });

  it('жила свободна — строить можно, жила занята — так и сказано', () => {
    expect(supplyHint('titanium', state({ deposits: ['titanium'] }))).toMatch(/^Постройте «Титановая Шахта/);
    expect(supplyHint('titanium', state({ deposits: ['titanium'], busy: true }))).toContain('Свободных жил');
  });

  it('не хватает технологии — назвать её, а чертёж отправить искать в «Престиже»', () => {
    expect(supplyHint('titanium_alloy', state({ tech: {} }))).toMatch(/^Изучите «/);
    const radar = supplyHint('radar', state({ blueprints: [] }));
    expect(radar).toContain('чертежом');
    expect(radar).not.toContain('Изучите');
  });

  it('первая глава без торговца: не обещает ни биржи, ни платформ', () => {
    const hint = supplyHint('titanium', state({ prestige: 0, met: false }));
    expect(hint).toContain('Пока его взять негде');
    expect(hint).not.toMatch(/бирж|платформ|Торговц/);
  });
});
