/**
 * Сервер сохранений в памяти — только для тестов.
 *
 * Повторяет договорённость об API (`PUT /api/saves` с ревизией, подписью вкладки и слотом), чтобы
 * сценарии «две вкладки», «ответ потерялся», «слот удалили» проверялись целиком: клиент против
 * правил сервера, а не против списка заранее заготовленных ответов. Сейф биржи — оттуда же: операция
 * приходит вместе с сейвом и проводится вместе с ним (server/vault-ops.js).
 */
import { gunzipSync } from 'node:zlib';

export interface FakeRow {
  id: number;
  slotId: number;
  type: 'auto' | 'manual';
  name: string;
  revision: number;
  writerId: string | null;
  data: any;
  /** Какие операции сейфа учтены в `data`. */
  vaultSeq?: number;
  /** Партия из файла другой игры: взнос закрыт до престижа (server/file-run.js). */
  fileRun?: { prestiges: number; ascensions: number } | null;
  /** Когда строку записали — по часам сервера. */
  touchedAt?: number;
}

const prestigesOf = (data: any): number => Number(data?.prestige?.prestigeCount) || 0;

/** Что сделать с очередным запросом вместо обычного ответа. */
export type Failure =
  /** Запрос не дошёл. */
  | 'offline'
  /** Сервер выполнил, а ответ потерялся. */
  | 'lost'
  /** Сервер ответил отказом. */
  | { status: number; error?: string };

export function createFakeSaveServer(options: { slots?: number[]; currentSlotId?: number | null; token?: string } = {}) {
  const slots = new Set(options.slots ?? [1]);
  const state = {
    token: options.token ?? 'test-token',
    currentSlotId: options.currentSlotId === undefined ? ([...slots][0] ?? null) : options.currentSlotId,
    rows: [] as FakeRow[],
    /** Версии, сложенные в историю по просьбе `takeover`. */
    history: [] as FakeRow[],
    puts: [] as any[],
    requests: [] as string[],
    /** Сбои: ключ — «МЕТОД путь», значения расходуются по одному. */
    failures: new Map<string, Failure[]>(),
    /** Задержать запрос до вызова `release`. */
    holds: new Map<string, Promise<void>>(),
    grants: [] as any[],
    /** Сейф биржи: свободные остатки, проведённые операции, номер последней по слотам. */
    vault: {} as Record<string, number>,
    vaultOps: new Map<string, any>(),
    vaultSeq: new Map<number, number>(),
    /** Выводы, начатые клиентом до 12.2026. */
    withdrawals: [] as { id: string; resource: string; amount: string }[],
    /** Сервер прежней сборки: про операции и их номера не знает. */
    old: false,
    /** Часы сервера. null — времени он не называет, как прежние сборки. */
    clock: null as (() => number) | null,
  };
  let nextId = 100;
  const timeOf = () => (state.clock ? { serverNow: state.clock() } : {});
  const seqOf = (slotId: number) => (state.old ? {} : { vaultSeq: state.vaultSeq.get(slotId) ?? 0 });

  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const describe = (row: FakeRow) => ({
    saveId: row.id,
    revision: row.revision,
    writerId: row.writerId,
    updatedAt: '2026-12-23T10:00:00.000Z',
    fileRun: row.fileRun ?? null,
    ...seqOf(row.slotId),
  });
  const working = (slotId: number) => state.rows.filter((r) => r.slotId === slotId && r.type === 'auto').at(-1) ?? null;

  const addRow = (row: Partial<FakeRow> & { data: any }): FakeRow => {
    const full: FakeRow = {
      id: nextId++,
      slotId: state.currentSlotId ?? 0,
      type: 'auto',
      name: 'сейв',
      revision: 1,
      writerId: null,
      touchedAt: state.clock?.(),
      ...row,
    };
    state.rows.push(full);
    return full;
  };
  /** Последней по времени становится строка в конце списка. */
  const touch = (row: FakeRow) => {
    row.touchedAt = state.clock?.();
    state.rows = [...state.rows.filter((r) => r !== row), row];
  };

  /** Переложить ресурс между присланным сейвом и сейфом. Строка — код отказа, ничего не тронуто. */
  const moveVault = (data: any, op: any): string | null => {
    const credits = op.resource === '__credits__';
    const holder = credits ? data.currency : data.grid.buffers.base;
    const key = credits ? 'credits' : op.resource;
    const amount = Number(op.amount);
    const inVault = state.vault[op.resource] ?? 0;
    if (op.kind === 'deposit' && Number(holder[key] ?? 0) < amount) return 'NOT_ENOUGH_IN_SAVE';
    if (op.kind === 'withdraw' && inVault < amount) return 'INSUFFICIENT_VAULT_BALANCE';
    if (op.kind === 'claim' && !state.withdrawals.some((w) => w.id === op.id)) return 'WITHDRAWAL_NOT_PENDING';
    holder[key] = String(Number(holder[key] ?? 0) + (op.kind === 'deposit' ? -amount : amount));
    if (!credits) data.resources[key].amount = holder[key];
    if (op.kind !== 'claim') state.vault[op.resource] = inVault + (op.kind === 'deposit' ? amount : -amount);
    state.withdrawals = state.withdrawals.filter((w) => w.id !== op.id);
    return null;
  };

  /**
   * Открыть копию: копия — в рабочую строку, прежняя партия — в историю, сейф — к моменту копии
   * (server/vault-ops.js, planRollback). Правила те же, арифметика — на обычных числах.
   */
  const open = (id: number, b: any): Response => {
    const copy = state.rows.find((r) => r.id === id);
    if (!copy) return reply({ ok: false, error: 'SAVE_NOT_FOUND' }, 404);
    const { slotId } = copy;
    const seq = state.vaultSeq.get(slotId) ?? 0;
    const net: Record<string, number> = {};
    for (const op of state.vaultOps.values()) {
      if (op.slotId !== slotId || op.vaultSeq <= (copy.vaultSeq ?? seq)) continue;
      net[op.resource] = (net[op.resource] ?? 0) + Number(op.amount) * (op.kind === 'deposit' || op.kind === 'undo_take' ? 1 : -1);
    }
    const data = structuredClone(copy.data);
    const changes = Object.entries(net).filter(([, n]) => n !== 0).map(([resource, n]) => {
      if (n < 0) return { resource, toVault: String(-n) };
      const holder = resource === '__credits__' ? data.currency : data.grid.buffers.base;
      const key = resource === '__credits__' ? 'credits' : resource;
      const vault = Math.min(n, state.vault[resource] ?? 0);
      const fromSave = Math.min(n - vault, Number(holder[key] ?? 0));
      const short = n - vault - fromSave;
      holder[key] = String(Number(holder[key] ?? 0) - fromSave);
      return {
        resource,
        ...(vault ? { fromVault: String(vault) } : {}),
        ...(fromSave ? { fromSave: String(fromSave) } : {}),
        ...(short ? { short: String(short) } : {}),
      };
    });
    if (changes.some((c) => 'short' in c)) return reply({ ok: false, error: 'VAULT_ROLLBACK_SHORT', changes }, 409);
    if (changes.length > 0 && JSON.stringify(b.accepted) !== JSON.stringify(changes)) {
      return reply({ ok: false, error: 'VAULT_ROLLBACK_CONFIRM', changes }, 409);
    }
    const vaultSeq = changes.length > 0 ? seq + 1 : seq;
    Object.assign(data, { savedAt: b.now, writtenAt: b.now });
    let row = working(slotId);
    if (row) {
      state.history.push({ ...row });
      Object.assign(row, { data, writerId: b.writerId, revision: row.revision + 1, vaultSeq, fileRun: copy.fileRun });
      touch(row);
    } else row = addRow({ slotId, writerId: b.writerId, data, vaultSeq, fileRun: copy.fileRun });
    for (const change of changes as any[]) {
      const amount = Number(change.toVault ?? -(change.fromVault ?? 0));
      if (!amount) continue;
      state.vault[change.resource] = (state.vault[change.resource] ?? 0) + amount;
      const kind = amount > 0 ? 'undo_take' : 'undo_put';
      state.vaultOps.set(['undo', vaultSeq, change.resource].join('-'), { kind, resource: change.resource, amount: String(Math.abs(amount)), slotId, vaultSeq });
    }
    state.vaultSeq.set(slotId, vaultSeq);
    return reply({ ok: true, save: { id: row.id, revision: row.revision, data, fileRun: row.fileRun ?? null }, slotId, vaultSeq, vaultChanges: changes });
  };

  const put = (b: any): Response => {
    state.puts.push(b);
    const op = state.old ? undefined : b.vaultOp;
    const done = op && state.vaultOps.get(op.id);
    if (done) return reply({ ok: true, save: { id: done.saveId, revision: done.revision }, slotId: done.slotId, vaultSeq: done.vaultSeq, vaultOp: done });
    const slotId = b.slotId ?? state.currentSlotId;
    if (slotId === null) return reply({ ok: false, error: 'NO_CURRENT_SLOT' }, 409);
    if (!slots.has(slotId)) return reply({ ok: false, error: 'SLOT_NOT_FOUND' }, 404);
    const ownFile = b.fileMark?.slotId === slotId;
    const brought = b.fileMark === undefined ? b.fileRun : ownFile ? b.fileMark.fileRun : { prestiges: prestigesOf(b.data), ascensions: 0 };
    const fileRunAfter = (known: FakeRow['fileRun']) => (known && prestigesOf(b.data) <= known.prestiges ? known : null);
    const accept = (row: FakeRow) => {
      if (op) {
        const vaultSeq = (state.vaultSeq.get(slotId) ?? 0) + 1;
        state.vaultSeq.set(slotId, vaultSeq);
        state.vaultOps.set(op.id, { ...op, slotId, saveId: row.id, revision: row.revision, vaultSeq });
      }
      row.vaultSeq = b.saveType === 'manual' ? b.vaultSeq : state.vaultSeq.get(slotId) ?? 0;
      const save = { id: row.id, revision: row.revision, fileRun: row.fileRun ?? null };
      return reply({ ok: true, save, slotId, ...timeOf(), ...seqOf(slotId), ...(op ? { vaultOp: state.vaultOps.get(op.id) } : {}) });
    };
    const named = state.rows.find((r) => r.id === b.saveId && r.slotId === slotId) ?? null;
    const row = b.saveType === 'manual' ? named : named?.type === 'auto' ? named : working(slotId);
    if (!row && b.saveType === 'manual' && state.rows.some((r) => r.slotId === slotId && r.type === 'manual' && r.name === b.name)) {
      return reply({ ok: false, error: 'SAVE_NAME_EXISTS' }, 409);
    }
    if (row) {
      const fileRun = fileRunAfter(b.saveType === 'manual' || b.takeover ? brought : (row.fileRun ?? brought));
      if (op?.kind === 'deposit' && fileRun) return reply({ ok: false, error: 'FILE_RUN_DEPOSIT' }, 400);
      if (b.saveType === 'auto' && b.baseRevision === undefined) return reply({ ok: false, error: 'REVISION_REQUIRED' }, 409);
      if (b.baseRevision !== undefined && b.baseRevision !== row.revision) {
        return reply({ ok: false, error: 'SAVE_OUTDATED', ...describe(row) }, 409);
      }
      if ((b.data.saveVersion ?? 0) < (row.data.saveVersion ?? 0)) return reply({ ok: false, error: 'SAVE_VERSION_OLDER' }, 409);
      const seq = state.vaultSeq.get(slotId) ?? 0;
      if (!state.old && b.saveType === 'auto' && (b.vaultSeq ?? null) !== seq) {
        if (b.vaultSeq !== undefined) return reply({ ok: false, error: 'SAVE_OUTDATED', ...describe(row) }, 409);
        if (b.takeover && seq > 0) return reply({ ok: false, error: 'SAVE_VERSION_OLDER' }, 409);
      }
      const refusal = op ? moveVault(b.data, op) : null;
      if (refusal) return reply({ ok: false, error: refusal, message: refusal }, 409);
      // Новый забег сервер узнаёт сам и прежнюю станцию откладывает без просьбы (save-history.js, restartReason).
      if (b.takeover || prestigesOf(b.data) !== prestigesOf(row.data)) state.history.push({ ...row });
      Object.assign(row, { data: b.data, writerId: b.writerId ?? null, revision: row.revision + 1, fileRun });
      touch(row);
      return accept(row);
    }
    const refusal = op ? moveVault(b.data, op) : null;
    if (refusal) return reply({ ok: false, error: refusal, message: refusal }, 409);
    const created = addRow({ slotId, type: b.saveType, name: b.name ?? 'авто', writerId: b.writerId ?? null, data: b.data, fileRun: fileRunAfter(brought) });
    return accept(created);
  };

  const route = (method: string, path: string, query: URLSearchParams, body: any): Response => {
    const slotId = Number(query.get('slotId')) || state.currentSlotId;
    if (method === 'PUT' && path === '/api/saves') return put(body);
    if (path === '/api/saves/latest/manual') {
      if (slotId !== null && !slots.has(slotId)) return reply({ ok: false, error: 'SLOT_NOT_FOUND' }, 404);
      if (slotId === null) return reply({ ok: false, error: 'NO_CURRENT_SLOT' }, 404);
      const last = state.rows.filter((r) => r.slotId === slotId).at(-1);
      // Прежний сервер про `empty` не знает и отвечает 404 — вкладка обязана понять оба ответа.
      if (!last) {
        const status = query.get('empty') === 'ok' && !state.old ? 200 : 404;
        return reply({ ok: false, error: 'NO_SAVES_FOR_SLOT', ...timeOf(), ...seqOf(slotId) }, status);
      }
      const w = working(slotId);
      return reply({
        ok: true,
        slotId,
        save: { id: last.id, revision: last.revision, name: last.name, save_type: last.type, data: last.data },
        working: w && describe(w),
        ...timeOf(),
        ...(state.clock && last.touchedAt !== undefined ? { idleMs: state.clock() - last.touchedAt } : {}),
      });
    }
    if (path === '/api/saves/working') {
      const w = slotId === null ? null : working(slotId);
      return reply({ ok: true, working: w && describe(w), ...timeOf() });
    }
    if (path.startsWith('/api/saves/vault-op/')) {
      if (state.old) return reply({ ok: false, error: 'INVALID_ID' }, 400);
      return reply({ ok: true, op: state.vaultOps.get(path.split('/').at(-1)!) ?? null });
    }
    if (path === '/api/market/vault') {
      const balances = Object.entries(state.vault).map(([resource, n]) => ({ resource, available: `${n}`, locked: '0', total: `${n}` }));
      return reply({ ok: true, balances });
    }
    if (path === '/api/market/vault/pending') {
      const others = state.rows.filter((r) => r.slotId !== slotId && r.type === 'auto').map((r) => Number(r.data.writtenAt) || 0);
      return reply({ ok: true, withdrawals: state.withdrawals, slots: slots.size, otherSavedAt: Math.max(0, ...others) || null });
    }
    const confirmed = path.match(/^\/api\/market\/vault\/withdraw\/(.+)\/confirm$/);
    if (confirmed) {
      state.withdrawals = state.withdrawals.filter((w) => w.id !== confirmed[1]);
      return reply({ ok: true });
    }
    const opened = path.match(/^\/api\/saves\/(\d+)\/open$/);
    if (opened && method === 'POST') return open(Number(opened[1]), body);
    // Версии истории узнаются здесь по порядковому номеру с единицы.
    const restored = path.match(/^\/api\/saves\/history\/(\d+)\/restore$/);
    if (restored && method === 'POST') {
      const version = state.history[Number(restored[1]) - 1];
      if (!version) return reply({ ok: false, error: 'HISTORY_NOT_FOUND' }, 404);
      const row = addRow({ ...version, id: nextId++, type: 'manual', name: body?.name ?? 'Из истории' });
      return reply({ ok: true, save: { id: row.id, name: row.name }, slotId: row.slotId });
    }
    const one = path.match(/^\/api\/saves\/(\d+)$/);
    if (one && method === 'GET') {
      const row = state.rows.find((r) => r.id === Number(one[1]));
      return row
        ? reply({ ok: true, save: { id: row.id, revision: row.revision, name: row.name, save_type: row.type, data: row.data } })
        : reply({ ok: false, error: 'SAVE_NOT_FOUND' }, 404);
    }
    if (one && method === 'DELETE') {
      state.rows = state.rows.filter((r) => r.id !== Number(one[1]));
      return reply({ ok: true });
    }
    if (path === '/api/saves') {
      return reply({
        ok: true,
        slotId,
        saves: state.rows.filter((r) => r.slotId === (slotId ?? 0)).map((r) => ({ id: r.id, name: r.name, save_type: r.type, revision: r.revision })),
      });
    }
    if (path === '/api/slots' && method === 'POST') {
      const id = nextId++;
      slots.add(id);
      state.currentSlotId = id;
      return reply({ ok: true, slot: { id, name: body.name } });
    }
    if (path === '/api/slots') {
      return reply({
        ok: true,
        currentSlotId: state.currentSlotId,
        slots: [...slots].map((id) => ({ id, name: `Игра ${id}`, created_at: '2026-01-01', last_played_at: `2026-02-${10 + id}` })),
      });
    }
    if (path === '/api/slots/current') {
      return reply({ ok: true, slot: state.currentSlotId === null ? null : { id: state.currentSlotId }, latestSave: null });
    }
    const swap = path.match(/^\/api\/slots\/(\d+)\/switch$/);
    if (swap) {
      const id = Number(swap[1]);
      if (!slots.has(id)) return reply({ ok: false, error: 'SLOT_NOT_FOUND' }, 404);
      state.currentSlotId = id;
      return reply({ ok: true, slot: { id }, latestSave: null });
    }
    if (path === '/api/grants/pending') return reply({ ok: true, grants: state.grants });
    return reply({ ok: true });
  };

  const fetchMock = async (input: unknown, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input), 'http://localhost');
    const method = init.method ?? 'GET';
    const key = `${method} ${url.pathname}`;
    state.requests.push(key);
    await state.holds.get(key);
    const failure = state.failures.get(key)?.shift();
    if (failure === 'offline') throw new TypeError('Failed to fetch');
    if (typeof failure === 'object') return reply({ ok: false, error: failure.error }, failure.status);
    const headers = (init.headers ?? {}) as Record<string, string>;
    if (headers.Authorization !== `Bearer ${state.token}`) return reply({ ok: false, error: 'INVALID_TOKEN' }, 401);
    const raw = init.body;
    const text = raw instanceof ArrayBuffer ? gunzipSync(Buffer.from(raw)).toString('utf8') : raw;
    const response = route(method, url.pathname, url.searchParams, text ? JSON.parse(String(text)) : null);
    if (failure === 'lost') throw new TypeError('Failed to fetch');
    return response;
  };

  return {
    state,
    slots,
    working,
    addRow,
    fetch: fetchMock as unknown as typeof fetch,
    fail(key: string, ...failures: Failure[]) {
      state.failures.set(key, [...(state.failures.get(key) ?? []), ...failures]);
    },
    /** Задержать запрос; возвращает «отпустить». */
    hold(key: string): () => void {
      let release!: () => void;
      state.holds.set(key, new Promise<void>((resolve) => (release = resolve)));
      return () => {
        state.holds.delete(key);
        release();
      };
    },
  };
}

/** localStorage в памяти: с перебором ключей, как у настоящего. */
export function createFakeStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}
