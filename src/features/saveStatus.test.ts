import { describe, expect, it } from 'vitest';
import { saveStatus } from './saveStatus';

const NOW = 1_000_000;
const fine = { lastSavedAt: NOW - 45_000, failingSince: null, lastError: null, authLost: false, halt: null };
const halt = (kind: 'foreign' | 'slot-gone' | 'old-client') => ({ ...fine, halt: { kind, saveId: 1, revision: 2, updatedAt: null } });
const status = (part: Partial<Parameters<typeof saveStatus>[0]> = {}, offline = false) => saveStatus({ ...fine, ...part }, NOW, offline);

describe('что шапка говорит о сохранении', () => {
  it('всё в порядке — молчит', () => {
    expect(status().label).toBeNull();
    expect(status().title).toContain('45 с назад');
  });

  it('связи нет — говорит о связи и о том, что прогресс цел, а не «не сохранено»', () => {
    for (const s of [status({}, true), status({ failingSince: NOW - 20_000, lastError: 'NETWORK' })]) {
      expect(s).toMatchObject({ label: 'нет связи', offline: true, click: 'save' });
      expect(s.title).toContain('хранится в этом браузере');
    }
  });

  it('один сорвавшийся автосейв — не новость', () => {
    expect(status({ failingSince: NOW - 5_000, lastError: 'NETWORK' }).label).toBeNull();
  });

  it('сервер отказал при живой связи — причина названа, про связь ни слова', () => {
    const s = status({ failingSince: NOW - 20_000, lastError: 'PAYLOAD_TOO_LARGE' });
    expect(s).toMatchObject({ label: 'не сохранено 45 с', offline: false });
    expect(s.title).toContain('слишком большое');
  });

  it('запись остановлена — у каждой причины свои слова', () => {
    const titles = (['foreign', 'slot-gone', 'old-client'] as const).map((kind) => status(halt(kind)).title);
    expect(new Set(titles).size).toBe(3);
    expect(titles[0]).toContain('в другом месте');
    expect(titles[1]).toContain('удалили');
    expect(status(halt('old-client'))).toMatchObject({ label: 'обновите страницу', click: 'question' });
    // Остановка важнее обрыва: вернувшаяся связь её не снимет.
    expect(status(halt('foreign'), true).offline).toBe(false);
  });
});
