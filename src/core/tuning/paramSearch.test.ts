import { describe, expect, it } from 'vitest';
import { listTuningParams } from './tuning';
import { matchesWords, searchParams, searchWords } from './paramSearch';
import '../systems/construction';
import '../constants/maps';
import '../constants/policies';
import '../systems/pollution';
import '../../utils/happinessCalculator';

const PRICE = 'construction.build_credit_multiplier';
const found = (query: string) => searchParams(listTuningParams(), query);

describe('поиск числа по смыслу', () => {
  it('общая цена зданий находится любыми словами', () => {
    for (const query of ['цена зданий', 'зданий цена', 'здания дешевле', 'стоимость зданий', 'Цена здания', 'дешёвые здания']) {
      expect(found(query).map((p) => p.key), query).toContain(PRICE);
    }
  });

  it('«штраф за разгон» приводит к форсажу, хотя в подписи ни того слова, ни другого', () => {
    expect(found('штраф за разгон').map((p) => p.key)).toContain('culture.overclock_penalty');
    expect(found('разгон').map((p) => p.key)).toContain('culture.overclock_penalty');
  });

  it('названное так в подписи стоит раньше совпавшего с пояснением', () => {
    const labels = found('цена зданий').map((p) => p.label);
    expect(labels[0]).toMatch(/^Цена/);
    expect(labels.indexOf('Множитель цены зданий')).toBeGreaterThan(labels.lastIndexOf('Цена зданий на этой планете'));
  });

  it('ищутся все слова сразу, а не любое из них', () => {
    expect(found('цена абракадабры')).toEqual([]);
    expect(found('   ')).toEqual([]);
    expect(matchesWords('Угольная шахта', searchWords('шахты'))).toBe(true);
    expect(matchesWords('Угольная шахта', searchWords('шахты железа'))).toBe(false);
  });

  it('ключ ищется как написан', () => {
    expect(found(PRICE).map((p) => p.key)).toEqual([PRICE]);
  });
});
