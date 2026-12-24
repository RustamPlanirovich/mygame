/**
 * Кто на кого ссылается (аудит 12.2026, п. 112).
 *
 * Каталоги и начальное состояние вынесены из `gameStore.ts` в ядро. Обратный импорт — из ядра или из
 * `gameSave.ts` в стор — вернёт круг между модулями: сборка при этом проходит, а игра падает на
 * загрузке, и только при неудачном порядке файлов.
 */

import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Откуда файл берёт значения. `import type` не считается: он стирается при сборке. */
function valueImports(file: string): string[] {
  const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...code.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\bfrom\s+)?['"](\.[^'"]+)['"]/gm)].map((m) =>
    path.relative(SRC, path.resolve(path.dirname(file), m[1])),
  );
}

describe('круга между модулями нет', () => {
  it('ядро не берёт значений из features', () => {
    const files = (readdirSync(path.join(SRC, 'core'), { recursive: true }) as string[]).filter(
      (f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f),
    );
    expect(files.length).toBeGreaterThan(100);
    const bad = files.filter((f) => valueImports(path.join(SRC, 'core', f)).some((i) => i.startsWith('features/')));
    expect(bad).toEqual([]);
  });

  it('gameSave не берёт ничего из стора', () => {
    const imports = valueImports(path.join(SRC, 'features/gameSave.ts'));
    expect(imports).toContain('core/constants/initialState');
    expect(imports.filter((i) => i.includes('gameStore'))).toEqual([]);
  });
});
