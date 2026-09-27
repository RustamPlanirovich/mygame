/**
 * Списки производства: нормализация ввода (bigplan.md, пункт 37).
 *
 * Проверяем ровно то, что защищает БД и UI от мусора: пункт без ref_id нечем показать (в списке
 * появилась бы пустая строка, которую игрок не может ни понять, ни удалить осмысленно), а
 * bulk-запрос «добавить всю цепочку» не должен падать целиком из-за одного битого элемента.
 */

import { describe, expect, it } from 'vitest';
import { MAX_SUBPLAN_DEPTH as CLIENT_MAX_SUBPLAN_DEPTH } from '../src/core/plans/planTree';
import {
  MAX_BULK_ITEMS,
  MAX_SUBPLAN_DEPTH,
  MAX_TEXT_LENGTH,
  MAX_TITLE_LENGTH,
  checkSubplanParents,
  normalizeItemId,
  normalizeItemInput,
  normalizeItemsPayload,
  normalizeRef,
  normalizeSlotId,
  normalizeTitle,
} from './plans.js';

describe('normalizeTitle', () => {
  it('оставляет обычный заголовок без пробелов по краям', () => {
    expect(normalizeTitle('  Сделать компьютер  ')).toBe('Сделать компьютер');
  });

  it('вырезает управляющие символы', () => {
    expect(normalizeTitle('план\nна\tвечер')).toBe('план на вечер');
    expect(normalizeTitle('план\u0000конец')).toBe('план конец');
  });

  it('обрезает по длине, а не отклоняет — заголовок игрок уже написал', () => {
    expect(normalizeTitle('x'.repeat(MAX_TITLE_LENGTH + 50))).toHaveLength(MAX_TITLE_LENGTH);
  });

  it('пустое, пробельное и не-строку отклоняет', () => {
    expect(normalizeTitle('')).toBeNull();
    expect(normalizeTitle('   ')).toBeNull();
    expect(normalizeTitle(null)).toBeNull();
    expect(normalizeTitle(42)).toBeNull();
  });
});

describe('normalizeRef', () => {
  it('принимает игровые id', () => {
    expect(normalizeRef('steel_smelter_mk1')).toBe('steel_smelter_mk1');
    expect(normalizeRef(' ore ')).toBe('ore');
  });

  it('отклоняет всё, что на игровой id не похоже', () => {
    expect(normalizeRef('robert; DROP TABLE')).toBeNull();
    expect(normalizeRef('<script>')).toBeNull();
    expect(normalizeRef('')).toBeNull();
    expect(normalizeRef('x'.repeat(200))).toBeNull();
    expect(normalizeRef(undefined)).toBeNull();
  });
});

describe('normalizeSlotId', () => {
  it('обычный id слота проходит как есть, в том числе строкой из query', () => {
    expect(normalizeSlotId(12)).toBe(12);
    expect(normalizeSlotId('12')).toBe(12);
  });

  /*
   * Ради этого случая функция и появилась: Number(null) === 0, поэтому «план без слота» уходил
   * в БД со slot_id = 0, внешний ключ на game_slots падал, и создание списка отвечало INTERNAL.
   */
  it('«без слота» во всех видах даёт null, а не ноль', () => {
    expect(normalizeSlotId(null)).toBeNull();
    expect(normalizeSlotId(undefined)).toBeNull();
    expect(normalizeSlotId('')).toBeNull();
  });

  it('несуществующие в схеме значения отбрасывает: слоты — SERIAL, они всегда положительные', () => {
    expect(normalizeSlotId(0)).toBeNull();
    expect(normalizeSlotId(-5)).toBeNull();
    expect(normalizeSlotId(1.5)).toBeNull();
    expect(normalizeSlotId('слот')).toBeNull();
  });
});

describe('normalizeItemInput', () => {
  it('здание с целевым количеством', () => {
    expect(normalizeItemInput({ kind: 'building', refId: 'miner_mk1', targetCount: '3' })).toEqual({
      kind: 'building',
      refId: 'miner_mk1',
      text: null,
      targetCount: 3,
      pinned: false,
      parentItemId: null,
    });
  });

  it('ресурс с комментарием и закреплением', () => {
    expect(
      normalizeItemInput({ kind: 'resource', refId: 'steel', text: ' надо 200 ', pinned: true }),
    ).toEqual({
      kind: 'resource',
      refId: 'steel',
      text: 'надо 200',
      targetCount: null,
      pinned: true,
      parentItemId: null,
    });
  });

  it('заметка живёт текстом и ref_id не имеет', () => {
    expect(normalizeItemInput({ kind: 'note', refId: 'ore', text: 'не забыть про энергию' })).toEqual({
      kind: 'note',
      refId: null,
      text: 'не забыть про энергию',
      targetCount: null,
      pinned: false,
      parentItemId: null,
    });
  });

  it('в заметке перевод строки сохраняется — это блокнот, а не SSE', () => {
    expect(normalizeItemInput({ kind: 'note', text: 'первая\nвторая' })?.text).toBe('первая\nвторая');
  });

  it('здание или ресурс без ref_id отклоняет: такой пункт нечем показать', () => {
    expect(normalizeItemInput({ kind: 'building', text: 'что-то' })).toBeNull();
    expect(normalizeItemInput({ kind: 'resource', refId: '' })).toBeNull();
  });

  it('пустую заметку отклоняет', () => {
    expect(normalizeItemInput({ kind: 'note', text: '   ' })).toBeNull();
  });

  it('незнакомый вид пункта отклоняет — CHECK в схеме иначе уронил бы весь запрос', () => {
    expect(normalizeItemInput({ kind: 'technology', refId: 'basic_mining' })).toBeNull();
    expect(normalizeItemInput(null)).toBeNull();
    expect(normalizeItemInput('строка')).toBeNull();
  });

  it('нулевое и отрицательное целевое количество считает отсутствующим', () => {
    expect(normalizeItemInput({ kind: 'building', refId: 'miner_mk1', targetCount: 0 })?.targetCount).toBeNull();
    expect(normalizeItemInput({ kind: 'building', refId: 'miner_mk1', targetCount: -5 })?.targetCount).toBeNull();
    expect(normalizeItemInput({ kind: 'building', refId: 'miner_mk1', targetCount: 'нет' })?.targetCount).toBeNull();
  });

  it('дробное количество округляет вниз, огромное — прижимает к потолку int4', () => {
    expect(normalizeItemInput({ kind: 'building', refId: 'miner_mk1', targetCount: 2.9 })?.targetCount).toBe(2);
    expect(
      normalizeItemInput({ kind: 'building', refId: 'miner_mk1', targetCount: 1e15 })?.targetCount,
    ).toBe(1_000_000_000);
  });

  it('слишком длинный текст обрезает', () => {
    const item = normalizeItemInput({ kind: 'note', text: 'x'.repeat(MAX_TEXT_LENGTH + 100) });
    expect(item?.text).toHaveLength(MAX_TEXT_LENGTH);
  });

  it('понимает и snake_case из старого клиента', () => {
    expect(normalizeItemInput({ kind: 'building', ref_id: 'miner_mk1', target_count: 2 })).toMatchObject({
      refId: 'miner_mk1',
      targetCount: 2,
    });
  });
});

describe('подпланы: normalizeItemId и parentItemId', () => {
  it('id родителя принимает положительным целым, в том числе строкой и из snake_case', () => {
    expect(normalizeItemId(17)).toBe(17);
    expect(normalizeItemId('17')).toBe(17);
    expect(normalizeItemInput({ kind: 'resource', refId: 'oil', parentItemId: 5 })?.parentItemId).toBe(5);
    expect(normalizeItemInput({ kind: 'resource', refId: 'oil', parent_item_id: '5' })?.parentItemId).toBe(5);
  });

  /*
   * Тот же капкан, что со слотом: Number(null) === 0, и «без родителя» ушло бы в БД как
   * parent_item_id = 0 — внешний ключ упал бы, и вместо пункта игрок увидел бы INTERNAL.
   */
  it('«без родителя» и мусор дают null, а не ноль', () => {
    for (const raw of [null, undefined, '', 0, -3, 2.5, 'пункт']) {
      expect(normalizeItemId(raw)).toBeNull();
    }
    expect(normalizeItemInput({ kind: 'resource', refId: 'oil' })?.parentItemId).toBeNull();
  });
});

describe('checkSubplanParents', () => {
  const items = (parents) => parents.map((parentItemId) => ({ kind: 'resource', refId: 'oil', parentItemId }));

  it('пункты без родителя проверку не требуют', () => {
    expect(checkSubplanParents(items([null, null]), new Map())).toBeNull();
  });

  it('родитель не найден в этом списке — отказ всей пачке', () => {
    expect(checkSubplanParents(items([null, 7]), new Map([[3, 0]]))).toBe('PARENT_NOT_FOUND');
  });

  it('пускает до предела глубины включительно и ни уровнем глубже', () => {
    const depths = new Map([
      [1, MAX_SUBPLAN_DEPTH - 1],
      [2, MAX_SUBPLAN_DEPTH],
    ]);
    // Родитель на глубине MAX-1: подплан встанет ровно на MAX — можно.
    expect(checkSubplanParents(items([1]), depths)).toBeNull();
    // Родитель уже на MAX: подплан ушёл бы на MAX+1.
    expect(checkSubplanParents(items([2]), depths)).toBe('TOO_DEEP');
  });

  it('предел глубины у сервера и клиента один и тот же', () => {
    // Разойдись они — клиент показывал бы кнопку «добавить подплан», а сервер отвечал бы 409.
    expect(MAX_SUBPLAN_DEPTH).toBe(CLIENT_MAX_SUBPLAN_DEPTH);
  });
});

describe('normalizeItemsPayload', () => {
  it('одиночный пункт и массив обрабатываются одним кодом', () => {
    expect(normalizeItemsPayload({ kind: 'note', text: 'один' })).toHaveLength(1);
    expect(
      normalizeItemsPayload({ items: [{ kind: 'note', text: 'a' }, { kind: 'note', text: 'b' }] }),
    ).toHaveLength(2);
  });

  it('битый элемент выкидывает, остальные добавляет: цепочка не должна падать целиком', () => {
    const items = normalizeItemsPayload({
      items: [
        { kind: 'building', refId: 'miner_mk1' },
        { kind: 'building' },
        null,
        { kind: 'resource', refId: 'steel' },
      ],
    });
    expect(items.map((i) => i.refId)).toEqual(['miner_mk1', 'steel']);
  });

  it('сохраняет порядок присланных пунктов — от сырья к цели', () => {
    const items = normalizeItemsPayload({
      items: [
        { kind: 'building', refId: 'miner_mk1' },
        { kind: 'building', refId: 'steel_smelter_mk1' },
        { kind: 'building', refId: 'chip_fab_mk1' },
      ],
    });
    expect(items.map((i) => i.refId)).toEqual(['miner_mk1', 'steel_smelter_mk1', 'chip_fab_mk1']);
  });

  it('обрезает пачку по лимиту', () => {
    const raw = Array.from({ length: MAX_BULK_ITEMS + 20 }, (_, i) => ({
      kind: 'note',
      text: `пункт ${i}`,
    }));
    expect(normalizeItemsPayload({ items: raw })).toHaveLength(MAX_BULK_ITEMS);
  });

  it('пустое тело даёт пустой список, а не исключение', () => {
    expect(normalizeItemsPayload(undefined)).toEqual([]);
    expect(normalizeItemsPayload({})).toEqual([]);
  });
});
