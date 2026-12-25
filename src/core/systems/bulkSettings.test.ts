import { describe, expect, it } from 'vitest';
import { createDefaultTileSettings } from '../gameTypes.buildings';
import { copySettings, countModes, spreadMode } from './bulkSettings';
import { RULE_TEMPLATES } from './buildingRules';

const MINER = 'miner_mk1';
const tiles = { '1,1': MINER, '2,1': MINER, '3,1': MINER, '4,1': 'warehouse_mk1', '5,1': 'steel_smelter_mk1' };
const all = Object.keys(tiles);

describe('настройки сразу многим зданиям (bigplan 77)', () => {
  it('режим получают все, у кого он бывает; склад — нет', () => {
    const { settings, changed } = spreadMode({ tiles }, all, 'economy');
    expect(changed).toBe(4);
    expect(settings['4,1']).toBeUndefined();
    expect(countModes({ tiles, tileSettings: settings }, all)).toEqual({ normal: 0, overclock: 0, economy: 4 });
    // Второй раз менять нечего — и сообщать не о чем.
    expect(spreadMode({ tiles, tileSettings: settings }, all, 'economy').changed).toBe(0);
  });

  it('обычный режим ни разу не тронутой клетке записи не заводит', () => {
    expect(spreadMode({ tiles }, all, 'normal')).toEqual({ settings: {}, changed: 0 });
  });

  it('«ко всем таким же» — только к таким же, и только названная часть', () => {
    const own = {
      ...createDefaultTileSettings('1,1', MINER),
      mode: 'overclock' as const,
      autoSell: [{ enabled: true, resource: 'ore' as const, threshold: 60, keepAmount: '0' }],
    };
    const field = { tiles, tileSettings: { '1,1': own, '2,1': { ...createDefaultTileSettings('2,1', MINER), mode: 'economy' as const } } };
    const sold = copySettings(field, '1,1', 'autoSell');
    expect(sold.changed).toBe(2);
    expect(sold.settings['2,1']).toMatchObject({ mode: 'economy', autoSell: own.autoSell, tileKey: '2,1' });
    expect(sold.settings['5,1']).toBeUndefined();
    expect(copySettings(field, '1,1', 'mode').settings['2,1'].mode).toBe('overclock');
  });

  it('правила переезжают целиком, а выключенная автопродажа — не отличие', () => {
    const rules = RULE_TEMPLATES.find((t) => t.id === 'save_energy')!.build({}, 'x')!;
    const field = { tiles, tileSettings: { '1,1': { ...createDefaultTileSettings('1,1', MINER), rules, autoSell: [{ enabled: false, resource: 'ore' as const, threshold: 80, keepAmount: '0' }] } } };
    expect(copySettings(field, '1,1', 'rules').settings['3,1'].rules).toEqual(rules);
    expect(copySettings(field, '1,1', 'autoSell').changed).toBe(0);
  });
});
