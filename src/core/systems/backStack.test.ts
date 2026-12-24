import { beforeEach, describe, expect, it } from 'vitest';
import { historyMoved, matchLayers, type BackStack, type BackStep } from './backStack';

/** Браузер и игра понарошку: список записей, где мы в нём, и открытые слои. */
let entries: number[];
let at: number;
let layers: string[];
let stack: BackStack;
let left: boolean;

const apply = (step: BackStep) => {
  stack = step.stack;
  for (const c of step.commands) {
    if (c.kind === 'push') {
      entries = [...entries.slice(0, at + 1), c.depth];
      at++;
    } else if (c.kind === 'go') travel(c.delta);
    else for (let i = 0; i < c.count; i++) layers.pop();
  }
};
function travel(delta: number) {
  at += delta;
  if (at < 0) {
    left = true;
    return;
  }
  apply(historyMoved(stack, entries[at], layers.length));
  apply(matchLayers(stack, layers.length));
}
const open = (name: string) => {
  layers.push(name);
  apply(matchLayers(stack, layers.length));
};
const cross = () => {
  layers.pop();
  apply(matchLayers(stack, layers.length));
};
const back = () => travel(-1);

beforeEach(() => {
  entries = [0];
  at = 0;
  layers = [];
  stack = { depth: 0, returning: false };
  left = false;
});

describe('«Назад» закрывает верхнее окно', () => {
  it('по одному: окно, потом панель, и только потом — из игры', () => {
    open('панель');
    open('профиль');
    back();
    expect(layers).toEqual(['панель']);
    back();
    expect(layers).toEqual([]);
    expect(left).toBe(false);
    back();
    expect(left).toBe(true);
  });

  it('закрыли крестиком — лишних нажатий «Назад» не остаётся', () => {
    open('панель');
    open('профиль');
    cross();
    cross();
    expect(at).toBe(0);
    back();
    expect(left).toBe(true);
  });

  it('сколько ни открывай и ни закрывай, хвост не растёт', () => {
    for (let i = 0; i < 20; i++) {
      open('панель');
      cross();
    }
    expect(at).toBe(0);
    expect(entries.length).toBeLessThanOrEqual(2);
  });

  it('одно окно сменило другое — запись та же', () => {
    open('профиль');
    layers = ['сохранения'];
    const step = matchLayers(stack, layers.length);
    expect(step.commands).toEqual([]);
    apply(step);
    back();
    expect(layers).toEqual([]);
    expect(left).toBe(false);
  });

  it('«Вперёд» после закрытия окна ничего не открывает и записи не оставляет', () => {
    open('панель');
    back();
    travel(1);
    expect(layers).toEqual([]);
    expect(at).toBe(0);
  });

  it('пока браузер возвращается, открыли новое окно — его запись добавится после', () => {
    open('панель');
    layers = [];
    const returning = matchLayers(stack, 0);
    expect(returning).toEqual({ stack: { depth: 1, returning: true }, commands: [{ kind: 'go', delta: -1 }] });
    // Окно открылось раньше, чем браузер вернулся: сейчас трогать историю нельзя.
    expect(matchLayers(returning.stack, 1).commands).toEqual([]);
    expect(historyMoved(returning.stack, 0, 1)).toEqual({
      stack: { depth: 1, returning: false },
      commands: [{ kind: 'push', depth: 1 }],
    });
  });

  it('страницу перезагрузили на записи окна — остаток убирается', () => {
    stack = { depth: 2, returning: false };
    expect(matchLayers(stack, 0).commands).toEqual([{ kind: 'go', delta: -2 }]);
  });

  it('окно отказалось закрываться — запись возвращается, «Назад» из игры не уводит', () => {
    open('вопрос без отказа');
    at = 0;
    stack = historyMoved(stack, 0, layers.length).stack; // close не сработал: слой на месте
    apply(matchLayers(stack, layers.length));
    expect(at).toBe(1);
  });
});
