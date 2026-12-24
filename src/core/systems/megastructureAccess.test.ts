/** «Мегапроекты» открывают мегаструктуру и в панели, и в сторе (аудит 12.2026, п. 164). */
import { describe, expect, it } from 'vitest';
import { MEGASTRUCTURES } from '../constants/megastructures';
import type { MegastructureFunds, MegastructureId, PolicyId } from '../gameTypes';
import { megastructureTechnologies } from './megastructureAccess';
import { canFundMegastructure, canStartMegastructure, megastructurePrice } from './megastructureFunding';

const ID = Object.keys(MEGASTRUCTURES)[0] as MegastructureId;
const gate = (activePolicies: PolicyId[], funds: MegastructureFunds) => ({
  technologies: megastructureTechnologies(ID, {}, activePolicies),
  megastructures: { funds: { [ID]: funds }, built: {}, constructionQueue: [] },
});

describe('доступ к мегаструктуре', () => {
  it('без технологии и политики закрыта, с «Мегапроектами» открыта', () => {
    const paid = megastructurePrice(ID);
    expect(canStartMegastructure(ID, gate([], paid))).toBe(false);
    expect(canStartMegastructure(ID, gate(['megaprojects'], paid))).toBe(true);
  });

  it('политика снимает только требование технологии, а не цену', () => {
    expect(canFundMegastructure(ID, gate(['megaprojects'], {})).ok).toBe(true);
    expect(canStartMegastructure(ID, gate(['megaprojects'], {}))).toBe(false);
  });

  it('причина отказа названа по-русски, а не id технологии', () => {
    const { reason } = canFundMegastructure('dimensional_gate', gate([], {}));
    expect(reason).toMatch(/^Требуется технология: «[^a-z_]+»$/);
  });
});
