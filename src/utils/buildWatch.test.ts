import { describe, expect, it } from 'vitest';
import { isOutdated, ownEntry } from './buildWatch';

describe('вышла ли новая версия (bigplan 77)', () => {
  const own = ownEntry('https://game.example/assets/index-AAA.js');

  it('другой главный файл — вышла, тот же — нет', () => {
    expect(own).toBe('assets/index-AAA.js');
    expect(isOutdated(own, 'assets/index-BBB.js')).toBe(true);
    expect(isOutdated(own, 'assets/index-AAA.js')).toBe(false);
  });

  it('в разработке и у сервера без сборки сравнивать нечего', () => {
    expect(ownEntry('http://localhost:5173/src/main.tsx')).toBeNull();
    expect(ownEntry(undefined)).toBeNull();
    expect(isOutdated(null, 'assets/index-BBB.js')).toBe(false);
    for (const served of [null, undefined, '']) expect(isOutdated(own, served)).toBe(false);
  });
});
