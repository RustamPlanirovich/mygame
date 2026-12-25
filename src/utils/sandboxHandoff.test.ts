/** Метка «Песочница» между созданием игры и её первой загрузкой (bigplan 77). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFakeStorage } from '../features/testing/fakeSaveServer';
import { consumeSandboxHandoff, setSandboxHandoff } from './sandboxHandoff';

beforeEach(() => void vi.stubGlobal('sessionStorage', createFakeStorage()));
afterEach(() => vi.unstubAllGlobals());

it('читается один раз: F5 не начинает песочницу заново', () => {
  setSandboxHandoff(7);
  expect(consumeSandboxHandoff()).toBe(7);
  expect(consumeSandboxHandoff()).toBeNull();
});

it('метки нет или она испорчена — обычная игра', () => {
  expect(consumeSandboxHandoff()).toBeNull();
  sessionStorage.setItem('sandboxHandoff', 'да');
  expect(consumeSandboxHandoff()).toBeNull();
});

it('хранилище закрыто — игра всё равно начинается', () => {
  vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('закрыто'); }, setItem: () => { throw new Error('закрыто'); } });
  expect(() => setSandboxHandoff(7)).not.toThrow();
  expect(consumeSandboxHandoff()).toBeNull();
});
