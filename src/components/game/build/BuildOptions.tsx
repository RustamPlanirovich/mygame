import type { BuildPanelSort, UiPrefsState } from '../../../core/gameTypes';
import { Switch } from '../../ui';

/*
 * Меню «⋯» панели строительства (Scens/17, §3.9): фильтры и сортировка.
 *
 * Раньше три переключателя и сортировка стояли над списком постоянно и съедали треть
 * высоты панели, хотя трогают их раз в партию. Главный вопрос панели «что строить» теперь
 * решают вкладки-категории, а фильтры ушли сюда. Значения по-прежнему живут в сейве слота
 * (bigplan.md, пункт 30.2) — меню только показывает и меняет их.
 */

type Filters = UiPrefsState['buildPanel'];

export function BuildOptions({
  filters,
  withPayback,
  onChange,
}: {
  filters: Filters;
  /** Рынок открыт: до него окупаемость сказать нечем. */
  withPayback: boolean;
  onChange: (next: Partial<Filters>) => void;
}) {
  return (
    <div
      className="mx-3 mt-1.5 rounded-md border"
      style={{ borderColor: 'var(--edge)', background: 'var(--surface-2)' }}
    >
      <Switch checked={filters.onlyPositive} onChange={(v) => onChange({ onlyPositive: v })} className="px-3">
        Только с бонусом соседей на выбранной клетке
      </Switch>
      <Switch checked={filters.onlyAffordable} onChange={(v) => onChange({ onlyAffordable: v })} className="px-3">
        Только те, на которые хватает
      </Switch>
      {/* То же состояние, что у строки «Откроются позже»: закрытые не пропадают, а сворачиваются. */}
      <Switch checked={filters.onlyUnlocked} onChange={(v) => onChange({ onlyUnlocked: v })} className="px-3">
        Свернуть «Откроются позже»
      </Switch>
      <label className="hud-touch flex items-center gap-2 px-3 pb-2 text-[12px] text-content-secondary">
        <span className="flex-1">Порядок</span>
        <select
          value={filters.sortBy}
          onChange={(e) => onChange({ sortBy: e.target.value as BuildPanelSort })}
          className="hud-touch rounded py-1 pl-1.5 pr-5 text-[12px]"
        >
          <option value="name">по названию</option>
          {withPayback && <option value="payback">по окупаемости</option>}
          <option value="cost">по стоимости</option>
          <option value="placed">по количеству</option>
        </select>
      </label>
    </div>
  );
}
