import { describe, expect, it } from 'vitest';
import { saveStop } from './saveStop';

const now = new Date(2026, 11, 25, 19, 30).getTime();
const at = new Date(2026, 11, 25, 19, 12).getTime();
const halt = (kind: 'foreign' | 'slot-gone' | 'old-client') => ({ kind, saveId: 1, revision: 2, updatedAt: null });

describe('почему партия не записывается', () => {
  it('обычная партия и обрыв связи — не остановка', () => {
    expect(saveStop({ halt: null, authLost: false, lastSavedAt: at }, now)).toBeNull();
  });

  it('называет время последней записи, причину и что нажать', () => {
    expect(saveStop({ halt: halt('foreign'), authLost: false, lastSavedAt: at }, now)).toEqual({
      text: 'Не записывается с 19:12: партия открыта в другом месте.',
      action: 'Выбрать, что оставить',
    });
    expect(saveStop({ halt: null, authLost: true, lastSavedAt: null }, now)?.text).toBe('Не записывается: вход завершён.');
  });

  it('спор вкладок важнее входа: без решения вход ничего не вернёт', () => {
    expect(saveStop({ halt: halt('slot-gone'), authLost: true, lastSavedAt: at }, now)?.text).toContain('удалили');
  });
});
