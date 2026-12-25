import { describe, expect, it } from 'vitest';
import { isTyping } from './useHotkeys';

const el = (tagName: string, extra: Record<string, unknown> = {}) => ({ tagName, ...extra }) as unknown as EventTarget;

describe('клавиши игры и поле ввода (bigplan 77)', () => {
  it('пока набирают текст или число — молчат', () => {
    for (const type of ['text', 'number', 'search', 'password', 'email']) expect(isTyping(el('INPUT', { type })), type).toBe(true);
    expect(isTyping(el('TEXTAREA'))).toBe(true);
    expect(isTyping(el('DIV', { isContentEditable: true }))).toBe(true);
  });

  it('фокус на галочке, ползунке, списке или кнопке их не глушит', () => {
    for (const type of ['checkbox', 'radio', 'range']) expect(isTyping(el('INPUT', { type })), type).toBe(false);
    expect(isTyping(el('SELECT'))).toBe(false);
    expect(isTyping(el('BUTTON'))).toBe(false);
    expect(isTyping(null)).toBe(false);
  });
});
