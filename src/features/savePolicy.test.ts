/**
 * Правила записи сейва (аудит 12.2026, п. 10–24, 116–120). Каждое правило проверено с двух сторон:
 * сторож, который отказывает всегда, бережёт базу не лучше отсутствующего.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { serializeGame, SAVE_VERSION } from './gameSave';
import { useGameStore } from './gameStore';
import {
  agoText,
  asFileRun,
  autosaveDelayMs,
  classifySaveFailure,
  compareWorking,
  createSerialWriter,
  isReadableSave,
  parseSaveFile,
  parseSnapshot,
  pickWriterId,
  refuseWrite,
  saveProblemText,
  snapshotContinues,
  toSaveReason,
  vaultSeqOfFile,
  wallGapMs,
  type LocalSnapshot,
  type SaveReason,
} from './savePolicy';

const ME = 'tab-1';

describe('refuseWrite: можно ли писать', () => {
  const ready = { loaded: true, loading: false, verifying: false, halted: false, authenticated: true, hidden: false };

  it('загруженная видимая вкладка пишет по любой причине', () => {
    for (const reason of ['timer', 'hide', 'action', 'leave'] as SaveReason[]) {
      expect(refuseWrite(reason, ready)).toBeNull();
    }
  });

  it('незагруженная не пишет НИ ПО КАКОЙ: в памяти стартовая база', () => {
    for (const reason of ['timer', 'hide', 'action', 'leave'] as SaveReason[]) {
      expect(refuseWrite(reason, { ...ready, loaded: false })).toBe('NOT_LOADED');
    }
  });

  it('во время загрузки, после чужой записи и без входа — тоже нет', () => {
    expect(refuseWrite('action', { ...ready, loading: true })).toBe('LOADING');
    expect(refuseWrite('action', { ...ready, halted: true })).toBe('SAVE_HALTED');
    expect(refuseWrite('action', { ...ready, authenticated: false })).toBe('NOT_AUTHENTICATED');
  });

  it('скрытая вкладка молчит только по таймеру — запись при скрытии проходит', () => {
    expect(refuseWrite('timer', { ...ready, hidden: true })).toBe('HIDDEN');
    expect(refuseWrite('hide', { ...ready, hidden: true })).toBeNull();
    expect(refuseWrite('action', { ...ready, hidden: true })).toBeNull();
  });

  it('пока сверяем версию после фона, ждёт таймер, но не игрок', () => {
    expect(refuseWrite('timer', { ...ready, verifying: true })).toBe('VERIFYING');
    expect(refuseWrite('action', { ...ready, verifying: true })).toBeNull();
  });

  it('событие мыши из onClick — обычное «записать сейчас»', () => {
    expect(toSaveReason({ type: 'click' })).toBe('action');
    expect(toSaveReason(undefined)).toBe('action');
    expect(toSaveReason('leave')).toBe('leave');
  });
});

describe('classifySaveFailure: что значит отказ', () => {
  const outdated = (writerId: string | null) => ({ error: 'SAVE_OUTDATED', saveId: 4, revision: 61, writerId });

  it('409 от собственной записи — потерянный ответ, от чужой — остановка', () => {
    expect(classifySaveFailure(409, outdated(ME), ME)).toEqual({ kind: 'own', saveId: 4, revision: 61, vaultSeq: null });
    expect(classifySaveFailure(409, outdated('tab-2'), ME)).toMatchObject({ kind: 'foreign', saveId: 4, revision: 61 });
  });

  it('правка админа (writerId = null) — чужая: поверх неё молча не пишем', () => {
    expect(classifySaveFailure(409, outdated(null), ME).kind).toBe('foreign');
  });

  it('409 без номера версии — версию надо спросить, а не угадать', () => {
    expect(classifySaveFailure(409, { error: 'SAVE_OUTDATED' }, ME).kind).toBe('unknown-revision');
    expect(classifySaveFailure(409, { error: 'REVISION_REQUIRED' }, ME).kind).toBe('unknown-revision');
  });

  it('удалённый слот, старая сборка и истёкший вход различаются', () => {
    expect(classifySaveFailure(404, { error: 'SLOT_NOT_FOUND' }, ME).kind).toBe('slot-gone');
    expect(classifySaveFailure(409, { error: 'NO_CURRENT_SLOT' }, ME).kind).toBe('slot-gone');
    expect(classifySaveFailure(409, { error: 'SAVE_VERSION_OLDER' }, ME).kind).toBe('old-client');
    expect(classifySaveFailure(401, { error: 'INVALID_TOKEN' }, ME).kind).toBe('auth');
  });

  it('временное — повторяем, постоянное — говорим игроку', () => {
    expect(classifySaveFailure(503, null, ME).kind).toBe('retry');
    expect(classifySaveFailure(429, { error: 'RATE_LIMITED' }, ME).kind).toBe('retry');
    // 404 без кода — страница прокси во время выкатки, а не «сейва нет».
    expect(classifySaveFailure(404, null, ME).kind).toBe('retry');
    expect(classifySaveFailure(413, { error: 'PAYLOAD_TOO_LARGE' }, ME)).toEqual({ kind: 'rejected', error: 'PAYLOAD_TOO_LARGE' });
  });
});

describe('compareWorking: на сервере всё ещё наша версия?', () => {
  const mine = { saveId: 4, revision: 10 };
  const server = (revision: number, writerId: string | null, saveId = 4) => ({ saveId, revision, writerId });

  it('та же или более ранняя версия — наша, даже если подпись чужая', () => {
    expect(compareWorking(mine, server(10, 'tab-2'), ME)).toBe('same');
    // Сверка прочитала строку раньше, чем дошла наша запись при скрытии.
    expect(compareWorking(mine, server(9, 'tab-2'), ME)).toBe('same');
    expect(compareWorking(mine, null, ME)).toBe('same');
  });

  it('более новая — своя по подписи или чужая', () => {
    expect(compareWorking(mine, server(11, ME), ME)).toBe('own');
    expect(compareWorking(mine, server(11, 'tab-2'), ME)).toBe('foreign');
    expect(compareWorking(mine, server(1, 'tab-2', 5), ME)).toBe('foreign');
  });
});

describe('локальный снимок', () => {
  const snapshot: LocalSnapshot = {
    v: 1, userId: 1, slotId: 2, saveId: 4, revision: 10, writerId: ME, takenAt: 5000, data: { a: 1 },
  };
  const server = {
    userId: 1, slotId: 2, writtenAt: 4000,
    working: { saveId: 4, revision: 10, writerId: 'tab-0' as string | null },
  };

  it('применяется поверх той же версии', () => {
    expect(snapshotContinues(snapshot, server)).toBe(true);
  });

  it('не применяется, если партию продолжили в другом месте', () => {
    expect(snapshotContinues(snapshot, { ...server, working: { saveId: 4, revision: 11, writerId: 'phone' } })).toBe(false);
    expect(snapshotContinues(snapshot, { ...server, working: { saveId: 4, revision: 11, writerId: null } })).toBe(false);
  });

  it('применяется, если версию подняла запись самого автора, ответ на которую он не увидел', () => {
    const later = { ...server, working: { saveId: 4, revision: 11, writerId: ME } };
    expect(snapshotContinues(snapshot, later)).toBe(true);
    // …но не когда на сервере уже лежит более позднее состояние той же вкладки.
    expect(snapshotContinues(snapshot, { ...later, writtenAt: 6000 })).toBe(false);
  });

  it('номер записи совпал — снимок новее, даже если часы перевели назад (bigplan 77)', () => {
    expect(snapshotContinues(snapshot, { ...server, writtenAt: 9_000_000 })).toBe(true);
  });

  it('запись самого автора могла нести операцию сейфа: снимок обязан о ней знать (п. 25)', () => {
    const vaultOp = { id: 'x', kind: 'deposit', resource: '__credits__', amount: '5' } as const;
    const after = (vaultSeq: number) => ({ ...server, working: { saveId: 4, revision: 11, writerId: ME, vaultSeq } });
    expect(snapshotContinues({ ...snapshot, vaultSeq: 2 }, after(2))).toBe(true);
    // Снимок сделан до операции: открыть его — вернуть внесённое на склад.
    expect(snapshotContinues({ ...snapshot, vaultSeq: 2 }, after(3))).toBe(false);
    expect(snapshotContinues({ ...snapshot, vaultSeq: 2, vaultOp }, after(3))).toBe(true);
    expect(snapshotContinues({ ...snapshot, vaultSeq: 2, vaultOp }, after(4))).toBe(false);
    // Снимок прежней сборки номера не знает: пока операций не было, он годится.
    expect(snapshotContinues(snapshot, after(0))).toBe(true);
    expect(snapshotContinues(snapshot, after(1))).toBe(false);
  });

  it('чужой аккаунт и чужой слот не получают ничего', () => {
    expect(snapshotContinues(snapshot, { ...server, userId: 9 })).toBe(false);
    expect(snapshotContinues(snapshot, { ...server, slotId: 3 })).toBe(false);
    expect(snapshotContinues(snapshot, { ...server, userId: null })).toBe(false);
  });

  it('пустой слот: только снимок партии, которой на сервере ещё не было', () => {
    expect(snapshotContinues({ ...snapshot, saveId: null, revision: null }, { ...server, working: null, writtenAt: 0 })).toBe(true);
    expect(snapshotContinues(snapshot, { ...server, working: null, writtenAt: 0 })).toBe(false);
  });

  it('мусор в хранилище — это «снимка нет», а не исключение', () => {
    expect(parseSnapshot(null)).toBeNull();
    expect(parseSnapshot('{обрыв')).toBeNull();
    expect(parseSnapshot(JSON.stringify({ ...snapshot, v: 2 }))).toBeNull();
    expect(parseSnapshot(JSON.stringify({ ...snapshot, userId: null }))).toBeNull();
    expect(parseSnapshot(JSON.stringify(snapshot))).toEqual(snapshot);
  });
});

describe('файл сохранения', () => {
  it('настоящий сейв проходит, посторонний JSON — нет', () => {
    const save = JSON.stringify(serializeGame(useGameStore.getState()));
    expect(parseSaveFile(save, SAVE_VERSION).ok).toBe(true);
    for (const text of ['', '[]', 'null', '{"resources":{}}', '{"name":"package"}']) {
      expect(parseSaveFile(text, SAVE_VERSION)).toEqual({ ok: false, error: 'NOT_A_SAVE' });
    }
  });

  it('файл из более новой сборки не открываем: лишние поля пропали бы', () => {
    const save = JSON.stringify({ ...serializeGame(useGameStore.getState()), saveVersion: SAVE_VERSION + 1 });
    expect(parseSaveFile(save, SAVE_VERSION)).toEqual({ ok: false, error: 'CLIENT_OUTDATED' });
  });

  it('отметка сейфа читается и в саму партию не попадает; чужая и испорченная не значат ничего (п. 205)', () => {
    const file = (vaultMark: unknown) => {
      const parsed = parseSaveFile(JSON.stringify({ resources: {}, buildings: [], grid: {}, saveVersion: 1, vaultMark }), SAVE_VERSION);
      if (!parsed.ok) throw new Error(parsed.error);
      expect(parsed.data).not.toHaveProperty('vaultMark');
      return vaultSeqOfFile(parsed.vault, 7);
    };
    expect(file({ slotId: 7, seq: 3 })).toBe(3);
    for (const mark of [{ slotId: 8, seq: 3 }, { slotId: 7, seq: -1 }, 'x', undefined]) expect(file(mark)).toBe(0);
  });

  it('файл из партии, открытой из чужого файла, несёт замок дальше (bigplan 77)', () => {
    const mark = (vaultMark: unknown) => {
      const parsed = parseSaveFile(JSON.stringify({ resources: {}, buildings: [], grid: {}, saveVersion: 1, vaultMark }), SAVE_VERSION);
      return parsed.ok ? parsed.vault : null;
    };
    expect(mark({ slotId: 7, seq: 3, fileRun: { prestiges: 2, ascensions: 0 } })).toEqual({ slotId: 7, seq: 3, fileRun: { prestiges: 2, ascensions: 0 } });
    expect(mark({ slotId: 7, seq: 3 })).toEqual({ slotId: 7, seq: 3 });
    // Испорченные счётчики замка не снимают: ноль — самое раннее, и снимет его первый же престиж.
    expect(asFileRun({ prestiges: 'x', ascensions: -4 })).toEqual({ prestiges: 0, ascensions: 0 });
    for (const none of [null, undefined, 5, []]) expect(asFileRun(none)).toBeNull();
  });
});

describe('читается ли сейв (bigplan 77)', () => {
  it('испорченная главная секция — отказ и в файле, и в копии: вместо базы открывалась пустая площадка', () => {
    const whole = { resources: {}, buildings: [], grid: { tiles: {} }, saveVersion: 1 };
    expect(isReadableSave(whole)).toBe(true);
    for (const broken of [{ grid: { tiles: [] } }, { grid: 'x' }, { grid: [] }, { buildings: {} }, { resources: [] }]) {
      expect(isReadableSave({ ...whole, ...broken }), JSON.stringify(broken)).toBe(false);
      expect(parseSaveFile(JSON.stringify({ ...whole, ...broken }), SAVE_VERSION)).toEqual({ ok: false, error: 'NOT_A_SAVE' });
    }
  });

  it('старая партия без одной из секций открывается, а не-сейв — нет', () => {
    expect(isReadableSave({ resources: {}, buildings: [] })).toBe(true);
    expect(isReadableSave({ grid: {} })).toBe(true);
    for (const alien of [null, 'x', [], {}, { saveVersion: 1 }]) expect(isReadableSave(alien)).toBe(false);
  });
});

describe('текст отказа (bigplan 73)', () => {
  it('код сервера игроку не показываем — ни знакомый, ни новый', () => {
    const server = readFileSync(new URL('../../server/saves.js', import.meta.url), 'utf8');
    const codes = [...server.matchAll(/new Refusal\(\d+, '([A-Z_]+)'/g)].map((m) => m[1]);
    expect(codes.length).toBeGreaterThan(20);
    for (const code of [...codes, 'RATE_LIMITED', 'INTERNAL_ERROR', 'HTTP 502', 'SAVE_ON_SCREEN', 'SOMETHING_NEW']) {
      expect(saveProblemText(code), code).not.toMatch(/[A-Z]{3,}|_|\d{3}/);
    }
  });

  it('то, что пройдёт само, отличается от того, что повтором не лечится', () => {
    for (const code of ['RATE_LIMITED', 'HTTP 502', 'HTTP 429']) expect(saveProblemText(code)).toContain('через минуту');
    expect(saveProblemText('INVALID_SAVE_DATA')).toContain('напишите в «Связь»');
  });
});

describe('мелкие правила', () => {
  it('подпись вкладки переживает F5, но не «Дублировать вкладку»', () => {
    expect(pickWriterId('old', 'reload')).toBe('old');
    expect(pickWriterId('old', 'navigate')).not.toBe('old');
    expect(pickWriterId('old', 'back_forward')).not.toBe('old');
    expect(pickWriterId(null, 'reload')).toBeTruthy();
  });

  it('после сбоя повтор через 5, 10, 20 секунд, дальше обычные 30', () => {
    expect([0, 1, 2, 3, 4, 50].map((n) => autosaveDelayMs(n, 30))).toEqual([30_000, 5000, 10_000, 20_000, 30_000, 30_000]);
  });

  it('сон ноутбука — разрыв часов у видимой вкладки, который шаги уже не догонят', () => {
    expect(wallGapMs(1000, 79_000, false)).toBe(78_000);
    expect(wallGapMs(1000, 31_000, false)).toBe(30_000);
    expect(wallGapMs(1000, 3_500, false)).toBe(0);
    // Часы перевели назад: это тоже разрыв, со знаком.
    expect(wallGapMs(79_000, 1000, false)).toBe(-78_000);
    // Скрытую оплачивает возвращение из фона: здесь было бы второй раз.
    expect(wallGapMs(1000, 79_000, true)).toBe(0);
    expect(wallGapMs(null, 79_000, false)).toBe(0);
  });

  it('давность записи словами', () => {
    expect(agoText(1000)).toBe('только что');
    expect(agoText(40_000)).toBe('40 с назад');
    expect(agoText(185_000)).toBe('3 мин назад');
  });
});

describe('createSerialWriter: одна запись в работе, одна в очереди', () => {
  const setup = () => {
    const calls: Array<{ reason: SaveReason; finish: (value: string) => void; fail: () => void }> = [];
    const write = vi.fn(
      (reason: SaveReason) =>
        new Promise<string>((resolve, reject) => calls.push({ reason, finish: resolve, fail: () => reject(new Error('сеть')) })),
    );
    return { calls, queue: createSerialWriter(write) };
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('второй вызов ждёт СВОЮ запись, а не получает отказ', async () => {
    const { calls, queue } = setup();
    const first = queue.flush('timer');
    const second = queue.flush('leave');
    expect(calls).toHaveLength(1);
    calls[0].finish('первая');
    expect(await first).toBe('первая');
    await settle();
    expect(calls.map((c) => c.reason)).toEqual(['timer', 'leave']);
    calls[1].finish('вторая');
    expect(await second).toBe('вторая');
  });

  it('операция сейфа ждёт и начатую запись, и ту, что в очереди, а следующая — её', async () => {
    const { calls, queue } = setup();
    void queue.flush('timer');
    void queue.flush('action');
    const order: string[] = [];
    const operation = queue.exclusive(async () => {
      order.push('операция');
      await settle();
      order.push('готово');
      return 'операция';
    });
    calls[0].finish('первая');
    await settle();
    expect([calls.length, order]).toEqual([2, []]);
    calls[1].finish('вторая');
    await settle();
    const next = queue.flush('action');
    expect(await operation).toBe('операция');
    await settle();
    expect([order, calls.length]).toEqual([['операция', 'готово'], 3]);
    calls[2].finish('третья');
    expect(await next).toBe('третья');
  });

  it('сколько ни звать — в очереди одна', async () => {
    const { calls, queue } = setup();
    void queue.flush('action');
    void queue.flush('action');
    void queue.flush('leave');
    void queue.flush('action');
    calls[0].finish('');
    await settle();
    expect(calls).toHaveLength(2);
  });

  it('таймеру своя запись не нужна', async () => {
    const { calls, queue } = setup();
    void queue.flush('action');
    void queue.flush('timer');
    calls[0].finish('');
    await settle();
    expect(calls).toHaveLength(1);
  });

  it('сорвавшаяся запись не запирает следующую', async () => {
    const { calls, queue } = setup();
    const first = queue.flush('action');
    const second = queue.flush('action');
    calls[0].fail();
    await expect(first).rejects.toThrow();
    await settle();
    calls[1].finish('прошла');
    expect(await second).toBe('прошла');
    await queue.idle();
  });

  it('idle ждёт и идущую, и стоящую в очереди', async () => {
    const { calls, queue } = setup();
    void queue.flush('action');
    void queue.flush('action');
    let idle = false;
    void queue.idle().then(() => (idle = true));
    calls[0].finish('');
    await settle();
    expect(idle).toBe(false);
    calls[1].finish('');
    await settle();
    expect(idle).toBe(true);
  });
});
