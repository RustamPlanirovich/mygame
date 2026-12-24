import type { BuildPanelSort, UiPrefsState } from '../../../core/gameTypes';
import { GameIcon } from '../../ui/icons';

/*
 * Меню «⋯» панели строительства (Scens/17, §3.9): фильтры и сортировка.
 *
 * Раньше три переключателя и сортировка стояли над списком постоянно и съедали треть
 * высоты панели, хотя трогают их раз в партию. Главный вопрос панели «что строить» теперь
 * решают вкладки-категории, а фильтры ушли сюда. Значения по-прежнему живут в сейве слота
 * (bigplan.md, пункт 30.2) — меню только показывает и меняет их.
 */

type Filters = UiPrefsState['buildPanel'];

/** Ползунок как в референсе: подпись слева, переключатель справа. */
function Switch({
  checked,
  onChange,
  label,
  icon,
  title,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  icon?: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      title={title}
      className="hud-touch flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-white/[0.04]"
    >
      {icon && <GameIcon icon={icon} size={14} className="text-warning" />}
      <span className="flex-1 text-[12px] text-content-secondary">
        {label}
      </span>
      <span
        className="relative h-4 w-8 shrink-0 rounded-full transition-colors"
        style={{ background: checked ? 'var(--accent)' : 'var(--ink-700)' }}
      >
        <span
          className="absolute top-0.5 h-3 w-3 rounded-full transition-all"
          style={{ background: 'var(--ink-950)', left: checked ? '1.125rem' : '0.125rem' }}
        />
      </span>
    </button>
  );
}

export function BuildOptions({
  filters,
  onChange,
}: {
  filters: Filters;
  onChange: (next: Partial<Filters>) => void;
}) {
  return (
    <div
      className="mx-3 mt-1.5 rounded-md border"
      style={{ borderColor: 'var(--edge)', background: 'var(--surface-2)' }}
    >
      <Switch
        checked={filters.onlyPositive}
        onChange={(v) => onChange({ onlyPositive: v })}
        icon="bulb"
        label="Только с бонусом соседей на выбранной клетке"
        title="Оставить в списке только здания, которые на выбранной клетке получают бонус от соседей"
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 pb-2 text-[12px]">
        {/* То же состояние, что у строки «Откроются позже»: закрытые не пропадают, а сворачиваются. */}
        <label
          className="hud-touch flex cursor-pointer items-center gap-1.5 text-content-secondary"
          title="Свернуть «Откроются позже» в конце списка"
        >
          <input
            type="checkbox"
            checked={filters.onlyUnlocked}
            onChange={(e) => onChange({ onlyUnlocked: e.target.checked })}
            className="h-4 w-4 accent-[var(--accent)]"
          />
          свернуть закрытые
        </label>
        <label className="hud-touch flex cursor-pointer items-center gap-1.5 text-content-secondary">
          <input
            type="checkbox"
            checked={filters.onlyAffordable}
            onChange={(e) => onChange({ onlyAffordable: e.target.checked })}
            className="h-4 w-4 accent-[var(--accent)]"
          />
          по карману
        </label>
        <select
          value={filters.sortBy}
          onChange={(e) => onChange({ sortBy: e.target.value as BuildPanelSort })}
          className="hud-touch ml-auto rounded py-1 pl-1.5 pr-5 text-[12px]"
          title="Порядок списка"
        >
          <option value="name">по названию</option>
          <option value="cost">по стоимости</option>
          <option value="placed">по количеству</option>
        </select>
      </div>
    </div>
  );
}
