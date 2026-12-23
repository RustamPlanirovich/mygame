/** Аккаунт без текущей игры (аудит 12.2026, п. 119). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSaveServer, createFakeStorage } from '../features/testing/fakeSaveServer';
import { openSlotForPlay, pickSlotToOpen } from './slotRecovery';

const slot = (id: number, last: string | null, created = '2026-01-01') => ({ id, last_played_at: last as string, created_at: created });

beforeEach(() => vi.stubGlobal('localStorage', createFakeStorage({ authToken: 'test-token' })));
afterEach(() => vi.unstubAllGlobals());

describe('pickSlotToOpen', () => {
  it('открывает ту игру, в которую играли последней', () => {
    expect(pickSlotToOpen([slot(1, '2026-03-01'), slot(2, '2026-05-01'), slot(3, null, '2026-12-01')])?.id).toBe(2);
  });
  it('ни одну не открывали — самую новую; игр нет — ничего', () => {
    expect(pickSlotToOpen([slot(1, null, '2026-01-01'), slot(2, null, '2026-02-01')])?.id).toBe(2);
    expect(pickSlotToOpen([])).toBeNull();
  });
});

describe('openSlotForPlay', () => {
  it('есть игры — переключается, а не заводит новую', async () => {
    const server = createFakeSaveServer({ slots: [1, 2], currentSlotId: null });
    vi.stubGlobal('fetch', server.fetch);
    expect(await openSlotForPlay()).toEqual({ ok: true, orphan: null });
    expect(server.state.currentSlotId).toBe(2);
    expect(server.slots.size).toBe(2);
  });

  it('игр нет — создаёт одну', async () => {
    const server = createFakeSaveServer({ slots: [], currentSlotId: null });
    vi.stubGlobal('fetch', server.fetch);
    expect(await openSlotForPlay()).toEqual({ ok: true, orphan: null });
    expect(server.slots.size).toBe(1);
  });

  it('список не получили — это сбой, а не «игр нет»: новую не создаём', async () => {
    const server = createFakeSaveServer({ slots: [1], currentSlotId: null });
    vi.stubGlobal('fetch', server.fetch);
    server.fail('GET /api/slots', 'offline');
    expect((await openSlotForPlay()).ok).toBe(false);
    expect(server.slots.size).toBe(1);
  });
});
