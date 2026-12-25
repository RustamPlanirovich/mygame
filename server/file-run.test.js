import { describe, expect, it } from 'vitest';
import { continueFileRun, fileRunOfImport, readFileRun, refuseFileRunDeposit } from './file-run.js';
import { restartReason, runKeyOf } from './save-history.js';

const run = (prestigeCount, ascensionCount = 0) => ({ prestige: { prestigeCount }, ascension: { ascensionCount } });

describe('отметка партии из файла (bigplan 77)', () => {
  it('чужой файл и файл без отметки получают замок со счётчиками, свой — нет', () => {
    const counters = { prestiges: 3, ascensions: 1 };
    expect(fileRunOfImport(run(3, 1), { slotId: 7, seq: 12 }, 9)).toEqual(counters);
    expect(fileRunOfImport(run(3, 1), null, 9)).toEqual(counters);
    expect(fileRunOfImport({}, null, 9)).toEqual({ prestiges: 0, ascensions: 0 });
    expect(fileRunOfImport(run(3, 1), { slotId: 9, seq: 12 }, 9)).toBeNull();
  });

  it('свой файл, сохранённый из запертой партии, остаётся запертым', () => {
    const mark = { slotId: 9, seq: 12, fileRun: { prestiges: 2, ascensions: 0 } };
    expect(fileRunOfImport(run(2), mark, 9)).toEqual(mark.fileRun);
  });

  it('замок снимают престиж и вознесение, а не время и не откат счётчика', () => {
    const mark = { prestiges: 3, ascensions: 1 };
    expect(continueFileRun(mark, run(3, 1))).toBe(mark);
    expect(continueFileRun(mark, run(0, 0))).toBe(mark);
    expect(continueFileRun(mark, run(4, 0))).toBe(mark);
    expect(continueFileRun(mark, run(4, 1))).toBeNull();
    expect(continueFileRun(mark, run(0, 2))).toBeNull();
    expect(continueFileRun(null, run(9))).toBeNull();
  });

  it('мусор вместо отметки — это «отметки нет», а кривые счётчики — нули', () => {
    for (const raw of [undefined, null, 'да', 5, []]) expect(readFileRun(raw)).toBeNull();
    expect(readFileRun({ prestiges: -4, ascensions: 'x' })).toEqual({ prestiges: 0, ascensions: 0 });
  });

  it('закрыт только взнос', () => {
    expect(() => refuseFileRunDeposit({ prestiges: 0, ascensions: 0 }, { kind: 'deposit' })).toThrow('FILE_RUN_DEPOSIT');
    expect(() => refuseFileRunDeposit({ prestiges: 0, ascensions: 0 }, { kind: 'withdraw' })).not.toThrow();
    expect(() => refuseFileRunDeposit(null, { kind: 'deposit' })).not.toThrow();
  });
});

describe('начался ли новый забег (bigplan 77)', () => {
  const save = (prestigeCount, ascensionCount, sandboxAt) => ({
    ...run(prestigeCount, ascensionCount),
    maps: { currentMapId: sandboxAt ? 'map_creative' : 'map_mars', activeMapData: { startedAt: sandboxAt ?? 555 } },
  });
  const reason = (a, b) => restartReason(runKeyOf(save(...a)), runKeyOf(save(...b)));

  it('узнаёт престиж, вознесение, вход в песочницу и выход из неё', () => {
    expect(reason([1, 0], [2, 0])).toBe('prestige');
    expect(reason([5, 0], [0, 1])).toBe('ascension');
    expect(reason([1, 0], [2, 0, 100])).toBe('sandbox');
    expect(reason([2, 0, 100], [2, 0])).toBe('sandbox_exit');
    expect(reason([2, 0, 100], [2, 0, 200])).toBe('sandbox_exit');
  });

  it('та же партия и первая запись после обновления сервера версии не требуют', () => {
    expect(reason([1, 0], [1, 0])).toBeNull();
    expect(reason([1, 0, 100], [1, 0, 100])).toBeNull();
    expect(restartReason(null, runKeyOf(save(1, 0)))).toBeNull();
  });
});
