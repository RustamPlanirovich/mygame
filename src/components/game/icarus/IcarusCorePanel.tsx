/**
 * ЯДРО ИКАРА (Scens/17, §4.5).
 *
 * Мини-системы прокачки — демоны, Эгида, Нано-рой, производственная матрица, апгрейды ядра,
 * навигационная карта — жили в четырёх панелях («Демоны», «Бой», «Исследования»,
 * «Экспедиция»), у каждой своё название, которое ничего не говорит о том, что оно делает.
 * Игрок не мог ответить на вопрос «где всё, что я прокачиваю». Сюжетно это и есть ИКАР: его
 * подпрограммы. Одна панель, вкладки по функции, а не по мифологии:
 *
 *   Автоматика   — подпрограммы (бывшие «демоны»): Брокер, Снабженец, Санитар…
 *   Оборона      — Эгида и Нано-рой
 *   Производство — апгрейды ядра и производственная матрица
 *   Разведка     — навигационная карта экспедиций
 *
 * Механика каждой системы не менялась — панели только переехали. На старых местах остались
 * ссылки «ИКАР → …», чтобы в разгар волны не искать Нано-рой в меню.
 */

import { useUiStore, type IcarusTabId } from '../../../features/uiStore';
import { Tabs } from '../../ui';
import { DemonsPanel } from '../DemonsPanel';
import { AegisSection } from './AegisSection';
import { NanoSwarmSection } from './NanoSwarmSection';
import { CoreUpgradesSection } from './CoreUpgradesSection';
import { ProductionMatrixSection } from './ProductionMatrixSection';
import { StarChartSection } from './StarChartSection';

const TABS: { id: IcarusTabId; label: string }[] = [
  { id: 'automation', label: 'Автоматика' },
  { id: 'defense', label: 'Оборона' },
  { id: 'production', label: 'Производство' },
  { id: 'recon', label: 'Разведка' },
];

export function IcarusCorePanel() {
  const tab = useUiStore((s) => s.icarusTab);
  const setTab = useUiStore((s) => s.setIcarusTab);

  return (
    <div>
      <div className="px-3 pt-3">
        <Tabs items={TABS} value={tab} onChange={setTab} size="sm" />
        {tab !== 'automation' && <p className="mt-2 text-[12px] text-content-muted">Улучшения действуют до перезапуска.</p>}
      </div>
      {tab === 'automation' && <DemonsPanel />}
      {tab === 'defense' && (
        <div className="space-y-2 p-3">
          <AegisSection />
          <NanoSwarmSection />
        </div>
      )}
      {tab === 'production' && (
        <div className="space-y-2 p-3">
          <CoreUpgradesSection />
          <ProductionMatrixSection />
        </div>
      )}
      {tab === 'recon' && (
        <div className="p-3">
          <StarChartSection />
        </div>
      )}
    </div>
  );
}
