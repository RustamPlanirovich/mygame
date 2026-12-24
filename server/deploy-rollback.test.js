/**
 * Сборка, публикация и откат на временной папке с настоящим git (аудит 12.2026, пп. 177 и 201).
 * vite заменён скриптом, который пишет крошечную сборку: проверяется всё, что вокруг него.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const tool = (name) => fileURLToPath(new URL(`../tools/${name}`, import.meta.url));
let root, vite;
// Каждый шаг — отдельный процесс, а общий прогон идёт на занятой машине.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const write = (file, text) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};
const git = (...args) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@test.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: root, stdio: 'pipe' }).toString().trim();

/** Новый код: имя сборки, версия сейва и, если надо, другой его формат. */
function commit(name, { version = 6, fields = 'a', lock = '1' } = {}) {
  write('src/name.txt', name);
  write('src/features/gameSave.ts', `export const SAVE_VERSION = ${version};\n// ${fields}\n`);
  write('src/features/saveRoundtrip.fixture.ts', fields);
  write('src/features/financeStore.ts', '');
  write('package-lock.json', lock);
  git('add', '-A');
  git('commit', '-q', '-m', name);
  return git('rev-parse', '--short', 'HEAD');
}
const run = (script, ...args) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [tool(script), ...args], { cwd: root });
  return { status, out: `${stdout}${stderr}` };
};
const build = () => run('build.mjs', root, vite);
const rollback = (...args) => run('rollback-dist.mjs', `--root=${root}`, '--files-only', ...args);
const has = (file) => existsSync(join(root, file));
const page = (dir = 'dist') => readFileSync(join(root, dir, 'index.html'), 'utf8');
const live = () => [page(), readdirSync(join(root, 'sourcemaps')).join()];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'откат игры '));
  write('.gitignore', 'dist*\nsourcemaps*\nvite.mjs\n');
  vite = join(root, 'vite.mjs');
  write('vite.mjs', `
    import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
    const name = readFileSync('src/name.txt', 'utf8');
    mkdirSync('dist.next/assets', { recursive: true });
    writeFileSync('dist.next/assets/' + name + '.js', name);
    if (name === 'hang') { writeFileSync('ready', ''); setInterval(() => {}, 1000); }
    else if (name === 'broken') process.exit(3);
    else {
      writeFileSync('dist.next/assets/' + name + '.js.map', '{}');
      writeFileSync('dist.next/index.html', name);
    }
  `);
  git('init', '-q');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('прошлая сборка', () => {
  it('остаётся одна, вместе со своими картами кода', () => {
    for (const name of ['A', 'B', 'C']) {
      commit(name);
      expect(build().status).toBe(0);
    }
    expect(live()).toEqual(['C', 'assets']);
    expect(page('dist.prev')).toBe('B');
    expect(readdirSync(join(root, 'sourcemaps.prev/assets'))).toEqual(['B.js.map']);
    expect(readdirSync(root).filter((f) => /^(dist|sourcemaps)/.test(f)).sort()).toEqual(['dist', 'dist.prev', 'sourcemaps', 'sourcemaps.prev']);
  });

  it('повторная сборка того же кода её не вытесняет', () => {
    for (const name of ['A', 'B']) {
      commit(name);
      build();
    }
    build();
    expect([page(), page('dist.prev')]).toEqual(['B', 'A']);
  });

  it('без рабочей сборки публикация проходит, хранить нечего', () => {
    commit('A');
    expect(build().status).toBe(0);
    expect(has('dist.prev')).toBe(false);
    const { status, out } = rollback();
    expect(status).toBe(1);
    expect(out).toContain('прошлой сборки нет');
  });
});

describe('откат', () => {
  it('возвращает прошлую сборку с картами и подсказывает, как вернуть сервер; второй раз — обратно', () => {
    const a = commit('A');
    build();
    const b = commit('B');
    build();
    const { status, out } = rollback();
    expect(status).toBe(0);
    expect([page(), page('dist.prev')]).toEqual(['A', 'B']);
    expect(readdirSync(join(root, 'sourcemaps/assets'))).toEqual(['A.js.map']);
    expect(JSON.parse(readFileSync(join(root, 'dist/build.json'), 'utf8')).commit).toBe(a);
    expect(out).toContain(`git switch --detach ${a}`);
    expect(out).not.toContain('npm ci');
    expect(out).not.toContain('ВНИМАНИЕ');

    expect(rollback().status).toBe(0);
    expect(JSON.parse(readFileSync(join(root, 'dist/build.json'), 'utf8')).commit).toBe(b);
  });

  it('вкладки отменённой сборки находят свои файлы — и после следующей выкатки', () => {
    for (const name of ['A', 'B']) {
      commit(name);
      build();
    }
    rollback();
    expect(readdirSync(join(root, 'dist/assets')).sort()).toEqual(['A.js', 'B.js']);
    commit('C');
    build();
    expect(readdirSync(join(root, 'dist/assets')).sort()).toEqual(['A.js', 'B.js', 'C.js']);
    expect(page('dist.prev')).toBe('A');
  });

  it('сменились зависимости — напоминает про npm ci', () => {
    commit('A');
    build();
    commit('B', { lock: '2' });
    build();
    expect(rollback().out).toContain('npm ci');
  });

  it.each([
    ['номер версии вырос', { version: 7, fields: 'a, b' }, 'SAVE_VERSION_OLDER'],
    ['поля добавили без номера', { fields: 'a, b' }, 'сервер старую игру не остановит'],
  ])('формат сейва другой (%s): без --force не меняет ничего', (_name, next, text) => {
    commit('A');
    build();
    commit('B', next);
    build();
    const refused = rollback();
    expect(refused.status).toBe(2);
    expect(refused.out).toContain(text);
    expect([page(), page('dist.prev')]).toEqual(['B', 'A']);

    const forced = rollback('--force');
    expect(forced.status).toBe(0);
    expect(forced.out).toContain(text);
    expect(page()).toBe('A');
    // Вернуть новую поверх старой ничем не грозит, если выросла версия: она прочитает оба сейва.
    expect(rollback().status).toBe(next.version ? 0 : 2);
  });

  it('формат сравнить не с чем — тоже спрашивает', () => {
    commit('A');
    build();
    commit('B');
    build();
    writeFileSync(join(root, 'dist.prev/build.json'), '{}');
    const { status, out } = rollback();
    expect(status).toBe(2);
    expect(out).toContain('Сравнить формат сохранений не вышло');
  });
});

describe('неудачная сборка', () => {
  it('рабочую не трогает и за собой убирает', () => {
    commit('A');
    build();
    commit('broken');
    const { status, out } = build();
    expect(status).toBe(3);
    expect(out).toContain('dist/ не изменён');
    expect(live()).toEqual(['A', 'assets']);
    expect([has('dist.next'), has('sourcemaps.next'), has('dist.prev')]).toEqual([false, false, false]);
  });

  it('прерванная — тоже', async () => {
    commit('A');
    build();
    commit('hang');
    const child = spawn(process.execPath, [tool('build.mjs'), root, vite], { stdio: 'ignore' });
    const exited = new Promise((resolve) => child.on('exit', resolve));
    while (!has('ready')) await new Promise((resolve) => setTimeout(resolve, 20));
    expect(has('dist.next')).toBe(true);
    child.kill('SIGTERM');
    expect(await exited).toBe(1);
    expect([page(), has('dist.next')]).toEqual(['A', false]);
  });

  it('обрыв между двумя переименованиями: следующая сборка возвращает папку на место', () => {
    commit('A');
    build();
    execFileSync('mv', [join(root, 'dist'), join(root, 'dist.old')]);
    commit('B');
    expect(build().status).toBe(0);
    expect([page(), page('dist.prev'), has('dist.old')]).toEqual(['B', 'A', false]);
  });
});
