import { beforeEach, describe, expect, it } from 'vitest';
import { openGlobalMarket } from './marketNavigation';
import { useMarketStore } from './marketStore';
import { useUiStore } from './uiStore';

/** Чат посылает за гильдией кнопкой: она обязана открыть именно «Гильдию», а не книгу заявок (bigplan 71). */
describe('переход в биржу', () => {
  beforeEach(() => {
    useUiStore.getState().setMarketTab('spot');
    useMarketStore.setState({ activeTab: 'prices' });
  });

  it('с названной вкладкой открывает её', () => {
    openGlobalMarket({ tab: 'guild' });
    expect(useUiStore.getState().marketTab).toBe('global');
    expect(useMarketStore.getState().activeTab).toBe('guild');
  });

  it('без неё — книгу заявок, как и раньше', () => {
    openGlobalMarket();
    expect(useMarketStore.getState().activeTab).toBe('orders');
  });
});
