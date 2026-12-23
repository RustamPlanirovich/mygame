/**
 * Что качает форма входа (аудит 12.2026, п. 83 и 84).
 *
 * App приезжает раньше игры, и держится это на одном: из него нельзя дойти обычными импортами до
 * игрового стора. Одна лишняя строка возвращает форме входа весь мегабайт — страница при этом
 * выглядит как прежде, и заметить это можно только на медленной сети. То же с админкой: сборный
 * `components/admin/index.ts` ради одного баннера тянул её всем игрокам.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = path.dirname(fileURLToPath(import.meta.url));

/** Обычные импорты файла. `import type` и `import()` не считаются: первый стирается, второй — по требованию. */
function staticImports(file: string): string[] {
  const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...code.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\bfrom\s+)?['"]([^'"]+)['"]/gm)].map((m) => m[1]);
}

function resolve(from: string, spec: string): string | null {
  const base = path.resolve(path.dirname(from), spec);
  const found = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((f) => existsSync(f) && statSync(f).isFile());
  return found && /\.tsx?$/.test(found) ? found : null;
}

/** Всё, до чего можно дойти от файла обычными импортами: свои файлы и пакеты. */
function reachable(entry: string): { files: Set<string>; packages: Set<string> } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = [path.join(SRC, entry)];
  while (queue.length > 0) {
    const file = queue.pop()!;
    const name = path.relative(SRC, file);
    if (files.has(name)) continue;
    files.add(name);
    for (const spec of staticImports(file)) {
      if (!spec.startsWith('.')) packages.add(spec);
      else {
        const next = resolve(file, spec);
        if (next) queue.push(next);
      }
    }
  }
  return { files, packages };
}

describe('форма входа', () => {
  const { files, packages } = reachable('main.tsx');

  it('приезжает вместе с App, а игра — отдельно', () => {
    expect(files).toContain('components/auth/AuthForm.tsx');
    expect(files).not.toContain('GameApp.tsx');
    expect(files).not.toContain('features/gameStore.ts');
  });

  it('не тянет ни рендерер карты, ни графики, ни большие числа', () => {
    for (const heavy of ['pixi.js', 'recharts', 'framer-motion', 'break_eternity.js']) {
      expect(packages).not.toContain(heavy);
    }
  });
});

describe('игра', () => {
  it('из админки берёт только баннер объявлений и экран блокировки', () => {
    const { files } = reachable('GameApp.tsx');
    expect(files).toContain('features/gameStore.ts');
    expect([...files].filter((f) => f.startsWith('components/admin/')).sort()).toEqual([
      'components/admin/AccountBannedScreen.tsx',
      'components/admin/AnnouncementBanner.tsx',
    ]);
  });
});
