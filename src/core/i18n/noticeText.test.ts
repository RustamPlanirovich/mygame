import { describe, expect, it } from 'vitest';
import { resourceLabel } from './label';
import { noticeText } from './noticeText';

describe('текст уведомления с сервера', () => {
  it('товар — своей подписью, число — видом, принятым в игре', () => {
    expect(noticeText('Продажа «{steel}»: {100} за {882.13} ₡.')).toBe(`Продажа «${resourceLabel('steel')}»: 100 за 882 ₡.`);
    expect(noticeText('{2500000} и {4.23}')).toBe('2.50M и 4.23');
  });

  it('незнакомое остаётся текстом, а без скобок не меняется ничего', () => {
    expect(noticeText('{unobtainium}, {constructor}')).toBe('unobtainium, constructor');
    expect(noticeText('Гильдия «Плавильня» набрала 5 уровень.')).toBe('Гильдия «Плавильня» набрала 5 уровень.');
  });
});
