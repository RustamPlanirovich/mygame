import { describe, expect, it } from 'vitest';
import { isInputMissing } from './inputShortage';

describe('isInputMissing', () => {
  it('склад полон, буфер клетки почти пуст — здание работает, а не стоит', () => {
    expect(isInputMissing(0.02, 6_000_000, 2)).toBe(false);
  });

  it('пусто и в клетке, и на складе — ресурса правда нет', () => {
    expect(isInputMissing(0, 0, 2)).toBe(true);
    expect(isInputMissing(0.5, 1, 2)).toBe(true);
  });

  it('в клетке ещё есть запас — пустой склад пока ничего не остановил', () => {
    expect(isInputMissing(10, 0, 2)).toBe(false);
  });

  it('вход, который зданию не нужен, нехваткой не бывает', () => {
    expect(isInputMissing(0, 0, 0)).toBe(false);
  });
});
