/**
 * Прочитанность сообщений в сейве (bigplan 77). До неё `read: false` стоял у всех записей подряд: прочитай мы его как есть,
 * «Журнал» встретил бы каждого старого игрока полусотней «непрочитанных».
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { GameState, Notification } from '../core/gameTypes';
import { deserializeGame, serializeGame } from './gameSave';
import { useGameStore } from './gameStore';

const notice = (id: string, read: boolean): Notification => ({ id, type: 'info', title: id, message: '', timestamp: 1, read });
const saved = () => {
  useGameStore.setState((s) => ({ galaxies: { ...s.galaxies, notifications: [notice('new', false), notice('old', true)] } }));
  return JSON.parse(JSON.stringify(serializeGame(useGameStore.getState() as GameState)));
};
const reads = (payload: unknown) =>
  Object.fromEntries(deserializeGame(payload as never).galaxies!.notifications.map(({ id, read }) => [id, read]));

beforeEach(() => useGameStore.getState().resetGame());

it('запись «из будущего» — часы убегали вперёд — встаёт на сейчас, а не выше всех новых', () => {
  useGameStore.setState((s) => ({ galaxies: { ...s.galaxies, notifications: [{ ...notice('late', true), timestamp: Date.now() + 86_400_000 }] } }));
  const payload = JSON.parse(JSON.stringify(serializeGame(useGameStore.getState() as GameState)));
  expect(deserializeGame(payload as never).galaxies!.notifications[0].timestamp).toBeLessThanOrEqual(Date.now());
});

describe('прочитанность', () => {
  it('переживает сохранение', () => {
    expect(reads(saved())).toEqual({ new: false, old: true });
  });

  it('старый сейв, где отметки нет, — всё прочитано', () => {
    const payload = saved();
    const strip = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(strip);
      if (value === null || typeof value !== 'object') return value;
      return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'unread').map(([key, v]) => [key, strip(v)]));
    };
    expect(JSON.stringify(payload)).toContain('"unread":true');
    expect(reads(strip(payload))).toEqual({ new: true, old: true });
  });
});
