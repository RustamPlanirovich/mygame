/**
 * Сервер сохранений в памяти — только для тестов.
 *
 * Повторяет договорённость об API (`PUT /api/saves` с ревизией, подписью вкладки и слотом), чтобы
 * сценарии «две вкладки», «ответ потерялся», «слот удалили» проверялись целиком: клиент против
 * правил сервера, а не против списка заранее заготовленных ответов.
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
}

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
  };
  let nextId = 100;

  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const describe = (row: FakeRow) => ({
    saveId: row.id,
    revision: row.revision,
    writerId: row.writerId,
    updatedAt: '2026-12-23T10:00:00.000Z',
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
      ...row,
    };
    state.rows.push(full);
    return full;
  };
  /** Последней по времени становится строка в конце списка. */
  const touch = (row: FakeRow) => {
    state.rows = [...state.rows.filter((r) => r !== row), row];
  };

  const put = (b: any): Response => {
    state.puts.push(b);
    const slotId = b.slotId ?? state.currentSlotId;
    if (slotId === null) return reply({ ok: false, error: 'NO_CURRENT_SLOT' }, 409);
    if (!slots.has(slotId)) return reply({ ok: false, error: 'SLOT_NOT_FOUND' }, 404);
    const named = state.rows.find((r) => r.id === b.saveId && r.slotId === slotId) ?? null;
    const row = b.saveType === 'manual' ? named : named?.type === 'auto' ? named : working(slotId);
    if (row) {
      if (b.saveType === 'auto' && b.baseRevision === undefined) return reply({ ok: false, error: 'REVISION_REQUIRED' }, 409);
      if (b.baseRevision !== undefined && b.baseRevision !== row.revision) {
        return reply({ ok: false, error: 'SAVE_OUTDATED', ...describe(row) }, 409);
      }
      if ((b.data.saveVersion ?? 0) < (row.data.saveVersion ?? 0)) return reply({ ok: false, error: 'SAVE_VERSION_OLDER' }, 409);
      if (b.takeover) state.history.push({ ...row });
      Object.assign(row, { data: b.data, writerId: b.writerId ?? null, revision: row.revision + 1 });
      touch(row);
      return reply({ ok: true, save: { id: row.id, revision: row.revision }, slotId });
    }
    const created = addRow({ slotId, type: b.saveType, name: b.name ?? 'авто', writerId: b.writerId ?? null, data: b.data });
    return reply({ ok: true, save: { id: created.id, revision: 1 }, slotId });
  };

  const route = (method: string, path: string, query: URLSearchParams, body: any): Response => {
    const slotId = Number(query.get('slotId')) || state.currentSlotId;
    if (method === 'PUT' && path === '/api/saves') return put(body);
    if (path === '/api/saves/latest/manual') {
      if (slotId === null) return reply({ ok: false, error: 'NO_CURRENT_SLOT' }, 404);
      const last = state.rows.filter((r) => r.slotId === slotId).at(-1);
      if (!last) return reply({ ok: false, error: 'NO_SAVES_FOR_SLOT' }, 404);
      const w = working(slotId);
      return reply({
        ok: true,
        slotId,
        save: { id: last.id, revision: last.revision, name: last.name, save_type: last.type, data: last.data },
        working: w && describe(w),
      });
    }
    if (path === '/api/saves/working') {
      const w = slotId === null ? null : working(slotId);
      return reply({ ok: true, working: w && describe(w) });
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
