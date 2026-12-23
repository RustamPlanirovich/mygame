import { describe, expect, it } from 'vitest';
import { resolveMapClick, type MapClickInput } from './mapClick';

const at = (patch: Partial<MapClickInput>): MapClickInput => ({
  x: 5,
  y: 5,
  width: 18,
  height: 18,
  occupied: false,
  armed: false,
  liveDeposit: false,
  ...patch,
});

describe('нажатие на карту', () => {
  it('мимо поля не прижимается к краю: ни выбора, ни постройки', () => {
    for (const [x, y] of [[-1, 11], [18, 5], [5, -1], [5, 18]]) {
      expect(resolveMapClick(at({ x, y, armed: true }))).toBe('ignore');
      expect(resolveMapClick(at({ x, y, liveDeposit: true }))).toBe('ignore');
    }
    // Крайние клетки самого поля — ещё поле.
    expect(resolveMapClick(at({ x: 0, y: 17 }))).toBe('select');
    expect(resolveMapClick(at({ x: 17, y: 0, armed: true }))).toBe('place');
  });

  it('своё здание на жиле — посмотреть, а не взять в руку второе такое же', () => {
    expect(resolveMapClick(at({ occupied: true, liveDeposit: true }))).toBe('select');
  });

  it('свободная жила — взять в руку добытчик; со зданием в руке — поставить его', () => {
    expect(resolveMapClick(at({ liveDeposit: true }))).toBe('arm-miner');
    expect(resolveMapClick(at({ liveDeposit: true, armed: true }))).toBe('place');
  });

  it('занятая клетка со зданием в руке — посмотреть, а не окно «всё равно поставить?»', () => {
    expect(resolveMapClick(at({ occupied: true, armed: true }))).toBe('select');
  });

  it('пустая клетка: без здания в руке — выбор, со зданием — постройка', () => {
    expect(resolveMapClick(at({}))).toBe('select');
    expect(resolveMapClick(at({ armed: true }))).toBe('place');
  });
});
