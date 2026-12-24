import { beforeEach, describe, expect, it } from 'vitest';
import { openGlobalMarket } from './marketNavigation';
import { useMarketStore } from './marketStore';
import { useUiStore } from './uiStore';

/** Ссылка открывает названное ею место, а не то, что осталось с прошлого раза (bigplan 71, 73). */
describe('переход в биржу и гильдию', () => {
  beforeEach(() => {
    useUiStore.setState({ section: null, marketTab: 'spot', guildTab: 'leaders' });
    useMarketStore.setState({ activeTab: 'history' });
  });

  it('с названной вкладкой открывает её', () => {
    openGlobalMarket({ tab: 'offers' });
    expect(useUiStore.getState()).toMatchObject({ section: 'market', marketTab: 'global' });
    expect(useMarketStore.getState().activeTab).toBe('offers');
  });

  it('без неё — книгу заявок', () => {
    openGlobalMarket();
    expect(useMarketStore.getState().activeTab).toBe('orders');
  });

  it('гильдия — свой раздел, а не вкладка биржи', () => {
    useUiStore.getState().openGuild('guild');
    expect(useUiStore.getState()).toMatchObject({ section: 'guild', guildTab: 'guild' });
    expect(useUiStore.getState().marketTab).toBe('spot');
  });
});
