/** Полоса и карточка цели отступают от угла карты, каким он стоит сейчас (bigplan 77). */
import { describe, expect, it } from 'vitest';
import { cornerRoom } from './cornerRoom';

const map = { left: 0, top: 100, right: 1440, bottom: 900 };
const icarus = { left: 138, top: 846, right: 522, bottom: 878 };

describe('место угла карты', () => {
  it('одна строка ИКАРа: полоса над ней, сбоку ничего', () => {
    expect(cornerRoom(map, [icarus])).toEqual({ height: 54, line: 54, side: 0 });
  });

  it('мини-карта над строкой: полоса остаётся низко, но правее', () => {
    const minimap = { left: 138, top: 600, right: 380, bottom: 838 };
    expect(cornerRoom(map, [minimap, icarus])).toEqual({ height: 300, line: 54, side: 380 });
  });

  it('боком кнопка карты стоит рядом со строкой и выше неё: полоса — над обеими', () => {
    const button = { left: 90, top: 840, right: 126, bottom: 878 };
    expect(cornerRoom(map, [button, icarus])).toEqual({ height: 60, line: 60, side: 0 });
  });

  it('боком открытая мини-карта стоит рядом со строкой: полоса — над строкой, правее карты', () => {
    const minimap = { left: 90, top: 700, right: 236, bottom: 878 };
    const line = { left: 244, top: 846, right: 620, bottom: 878 };
    expect(cornerRoom(map, [minimap, line])).toEqual({ height: 200, line: 54, side: 236 });
  });

  it('пустой угол места не занимает; спрятанное не считается', () => {
    const hidden = { left: 0, top: 0, right: 0, bottom: 0 };
    expect(cornerRoom(map, [hidden])).toEqual({ height: 0, line: 0, side: 0 });
    expect(cornerRoom(map, [hidden, icarus]).height).toBe(54);
  });
});
