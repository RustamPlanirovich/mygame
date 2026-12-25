import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type Decimal from 'break_eternity.js';
import type { ResourceType } from '../../core/gameTypes';
import { RESOURCE_LABEL } from '../../core/constants/labels';
import { platformTitle } from '../../core/i18n/label';
import { formatNumber } from '../../core/math/format';
import { plural } from '../../core/i18n/plural';
import { awaySpan } from '../../core/i18n/away';
import { forecastText } from '../../core/systems/awayForecast';
import { OFFLINE_MAX_SECONDS } from '../../core/systems/offlineProgress';
import { isTradeable } from '../../core/systems/spotMarket';
import { isStorageFull } from '../../core/systems/storageAlarm';
import { upgradableStorages } from '../../core/systems/storageModules';
import { isBuildCategoryOpen, selectChapterPrestige } from '../../core/constants/chapters';
import { useAwayPreview } from '../../features/awayPreview';
import { useGameStore } from '../../features/gameStore';
import { followGoalLink } from '../../features/goalNavigation';
import { selectBuildings } from '../../features/mapNavigation';
import { useUiStore } from '../../features/uiStore';
import { useDevice } from '../../hooks/useDevice';
import { useSectionOpen } from '../../hooks/useSectionOpen';
import { hasMouse } from '../../utils/pointer';
import { MENU_ICON } from '../../core/constants/menu';
import { SECTION_LABEL } from '../../core/constants/sectionLabels';
import { Fold, Segmented } from '../ui';
import { GameIcon } from '../ui/icons';
import { ChevronLeft, Pin, X, Search } from 'lucide-react';

type Stock = { amount: Decimal; max: Decimal; production: Decimal };

/** Меньше сотой доли — остаток после округления, а не запас. */
const isHeld = (stock: Stock) => stock.amount.gte(0.01) || !stock.production.eq(0);

/** Через сколько секунд склад наполнится при нынешнем приходе. Бесконечность — не наполнится. */
const secondsToFull = (stock: Stock): number =>
  stock.production.gt(0) && stock.max.gt(stock.amount) ? stock.max.sub(stock.amount).div(stock.production).toNumber() : Infinity;
/** Дальше суток — «нескоро»: точное число только отвлекает. */
const DAY_SECONDS = 86_400;

function rateTone(rate: Decimal): string {
  if (rate.gt(0)) return 'text-cyber-green';
  return rate.lt(0) ? 'text-cyber-red' : 'text-cyber-text-dim';
}

/** Одна строка склада. `full` — без скорости: ноль в секунду у полного и так понятен (bigplan 73). */
function StockRow({
  id,
  stock,
  pin,
  full = false,
  action,
}: {
  id: ResourceType;
  stock: Stock;
  pin: ReactNode;
  full?: boolean;
  action?: ReactNode;
}) {
  // Накопитель энергии полон почти всегда: срок у него ни о чём не говорит.
  const fullIn = id === 'energy' ? Infinity : secondsToFull(stock);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
      <span className="min-w-0 flex-1 text-sm leading-snug text-cyber-text">{RESOURCE_LABEL[id]}</span>
      <span className="text-right font-mono text-xs tabular-nums text-cyber-text">
        <span className="block whitespace-nowrap">
          {formatNumber(stock.amount)}
          <span className="text-cyber-text-dim"> / {formatNumber(stock.max)}</span>
        </span>
        {!full && (
          <span className={`block whitespace-nowrap ${rateTone(stock.production)}`}>
            {stock.production.gt(0) ? '+' : ''}
            {formatNumber(stock.production)}/с
          </span>
        )}
      </span>
      {action}
      {pin}
      {fullIn < DAY_SECONDS && <span className="-mt-1 w-full text-xs text-cyber-text-dim">полон через {awaySpan(Math.max(60, fullIn))}</span>}
    </li>
  );
}

export function WarehousePopover(props: {
  open: boolean;
  onClose: () => void;
  resources: Record<ResourceType, { amount: Decimal; max: Decimal; production: Decimal }>;
  isPinned: (id: ResourceType) => boolean;
  togglePin: (id: ResourceType) => void;
  /** Достигнут лимит закреплённых ресурсов — новые звёздочки не сработают. */
  isFull?: boolean;
  maxPins?: number;
}) {
  const { open, onClose, isPinned, togglePin } = props;
  // На платформе окно называлось просто «Склад», а платит за постройки другой — базы (bigplan 77).
  const platform = useGameStore((s) => s.galaxies.platforms.find((p) => p.id === s.galaxies.activePlatformId) ?? null);
  const baseResources = useGameStore((s) => s.resources);
  const [showBase, setShowBase] = useState(false);
  const ofPlatform = platform !== null && !showBase;
  const resources = ofPlatform ? props.resources : baseResources;
  const openMarket = useUiStore((s) => s.openMarket);
  const marketOpen = useSectionOpen('market');
  const baseGrid = useGameStore((s) => s.grid);
  const storageOpen = useGameStore((s) => isBuildCategoryOpen('storage', selectChapterPrestige(s), s.scenario));
  const pinLimitReached = props.isFull ?? false;
  const maxPins = props.maxPins ?? 0;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Телефон: склад закрывает всю карту, и плашка ложилась на поиск и «Улучшить склады». Место ей — под списком, как у раздела.
  const { isMobile } = useDevice();
  const noticeRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open || !isMobile) return;
    const { noticeSlot: before, setNoticeSlot } = useUiStore.getState();
    setNoticeSlot(noticeRef.current);
    return () => setNoticeSlot(before?.isConnected ? before : null);
  }, [open, isMobile]);

  useEffect(() => {
    if (!open) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    // `pointerdown`, а не `mousedown`: касание карты гасит мышиные события (FactoryGrid, аудит
    // 12.2026, п. 114), и на телефоне окно склада осталось бы висеть поверх неё.
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t) return;
      if (panelRef.current?.contains(t)) return;
      // Кнопки, которые склад открывают (шапка, нижняя полоса), закрывают его сами: иначе нажатие
      // закрыло бы окно здесь и тут же открыло снова.
      if (t.closest?.('[data-warehouse-toggle]')) return;
      onClose();
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [open, onClose]);

  // Раздел под складом сменили клавишей или ссылкой — склад уходит: иначе новый раздел открывался под ним невидимо (bigplan 77).
  useEffect(() => {
    if (!open) return;
    const under = useUiStore.getState().section;
    return useUiStore.subscribe((s) => {
      if (s.section !== under) onClose();
    });
  }, [open, onClose]);

  const preview = useAwayPreview(open);
  const leaving = preview ? forecastText(preview) : '';

  const entries = useMemo(() => {
    const all = Object.keys(resources) as ResourceType[];
    
    // Группировка ресурсов для логической сортировки
    const groups = {
      basic: ['energy', 'ore', 'ice', 'carbon', 'steel'] as ResourceType[],
      phase2_basic: ['natural_gas', 'oil', 'sand', 'gasoline', 'plastic', 'glass', 'chemicals'] as ResourceType[],
      phase2_metals: ['copper', 'uranium', 'chrome', 'titanium'] as ResourceType[],
      phase2_advanced: ['semiconductors', 'dynamite', 'fiber'] as ResourceType[],
      phase2_complex: ['integrated_circuit', 'battery', 'engine', 'display', 'computer', 'liquid_fuel', 'chrome_alloy', 'titanium_alloy', 'enriched_uranium'] as ResourceType[],
      phase2_military: ['weapon', 'artillery', 'radar', 'nuclear_bomb'] as ResourceType[],
      phase2_space: ['jet_engine', 'satellite', 'rocket', 'spaceship', 'console', 'space_station'] as ResourceType[],
      special: ['dark_matter', 'robot', 'waste', 'radioactive_waste'] as ResourceType[],
    };
    
    // Собираем в правильном порядке
    const ordered: ResourceType[] = [];
    for (const group of Object.values(groups)) {
      for (const res of group) {
        if (all.includes(res)) {
          ordered.push(res);
        }
      }
    }
    
    // Добавляем ресурсы которые не попали ни в одну группу
    for (const res of all) {
      if (!ordered.includes(res)) {
        ordered.push(res);
      }
    }
    
    // Отходы на складе не лежат: их считает экология, и строка «Мусор 0.00» спорила с шапкой (bigplan 77).
    return ordered.filter((k) => k !== 'waste' && k !== 'radioactive_waste').map((k) => ({ key: k, ...resources[k] }));
  }, [resources]);

  // Фильтрация по поиску
  const filteredEntries = useMemo(() => {
    if (!searchQuery.trim()) return entries;
    const query = searchQuery.toLowerCase().trim();
    return entries.filter(({ key }) => {
      const label = RESOURCE_LABEL[key]?.toLowerCase() || key.toLowerCase();
      return label.includes(query) || key.includes(query);
    });
  }, [entries, searchQuery]);

  // Фокус на поле поиска при открытии — с мышью: на телефоне клавиатура закрыла бы сам список (bigplan 77).
  useEffect(() => {
    if (open && searchInputRef.current && hasMouse()) {
      setTimeout(() => searchInputRef.current?.focus(), 50);
    }
    if (!open) {
      setSearchQuery('');
      setShowBase(false);
    }
  }, [open]);

  // Кнопки стройки работают с полем на экране: со склада базы, открытого на платформе, вели бы не туда.
  const grid = platform?.grid ?? baseGrid;
  const growable = useMemo(() => (open ? upgradableStorages(grid) : []), [open, grid]);

  const section = useUiStore((s) => s.section);

  const map = document.querySelector('.hud-map');
  if (!open || !map) return null;

  const pinButton = (key: ResourceType) => {
    // У энергии закрепления нет: запас и так всегда в шапке.
    if (key === 'energy') return <span className="w-8 shrink-0 max-md:w-11" />;
    const pinned = isPinned(key);
    const refused = !pinned && pinLimitReached;
    return (
      <button
        type="button"
        // Без disabled на достигнутом лимите клик просто ничего не делал: normalizePins
        // отрезает всё за пределами MAX_PINS, и это читалось как «кнопка не работает».
        disabled={refused}
        aria-pressed={pinned}
        aria-label={`${pinned ? 'Открепить' : 'Закрепить'}: ${RESOURCE_LABEL[key]}`}
        className={`icon-btn hud-touch shrink-0 max-md:w-11 ${pinned ? 'text-cyber-green' : refused ? 'opacity-40' : 'text-cyber-text-dim'}`}
        onClick={() => togglePin(key)}
        title={pinned ? 'Открепить' : refused ? `Закреплено максимум ${maxPins} ресурсов — открепите любой` : 'Закрепить в шапке'}
      >
        <Pin size={13} className={pinned ? 'fill-current' : ''} />
      </button>
    );
  };
  const goTo = (go: () => void) => () => {
    onClose();
    go();
  };
  /** Рынок торгует со склада базы. Продать можно любой запас, а не только упёршийся в потолок (bigplan 77). */
  const sellAction = (key: ResourceType): ReactNode => {
    if (!marketOpen || ofPlatform || key === 'energy') return null;
    if (!isTradeable(key)) return <span className="w-20 shrink-0 text-center text-2xs text-cyber-text-dim">не продаётся</span>;
    return (
      <button type="button" className="btn btn-xs hud-touch w-20 shrink-0" onClick={goTo(() => openMarket('spot', key))}>
        Продать
      </button>
    );
  };
  const buildHere = storageOpen && ofPlatform === (platform !== null);
  const searching = searchQuery.trim() !== '';
  // Полный накопитель энергии — норма, а не потеря товара: чинить в нём нечего.
  const full = searching ? [] : entries.filter((e) => e.key !== 'energy' && isStorageFull(e));
  // Кто наполнится раньше — выше: сюда заходят перед уходом (bigplan 77). Остальные — в привычном порядке.
  // По минутам, а не секундам: соседние строки не должны меняться местами под пальцем.
  const fullIn = (e: (typeof entries)[number]) => Math.round((e.key === 'energy' ? DAY_SECONDS : Math.min(secondsToFull(e), DAY_SECONDS)) / 60);
  const held = filteredEntries.filter((e) => !full.includes(e) && (searching || isHeld(e))).sort((a, b) => fullIn(a) - fullIn(b));
  const none = searching ? [] : entries.filter((e) => !full.includes(e) && !isHeld(e));

  /*
   * Место и шапка — как у любого раздела (bigplan 77). Склад был листом со своим зелёным заголовком: на телефоне из-под
   * него торчали кнопки меню, на компьютере он ложился наискось на открытый раздел. Поверх раздела он встаёт ровно, и
   * «‹» возвращает к нему, а крестик над «Меню» закрывает и его: меню — дорога, а не место.
   */
  const close = () => {
    onClose();
    if (section === 'menu') useUiStore.getState().close();
  };

  return createPortal(
    <aside
      ref={panelRef}
      className="hud-drawer hud-drawer--over absolute bottom-0 right-0 top-0 z-30 flex w-full flex-col border-l shadow-elev-4 sm:w-[400px] xl:w-[420px]"
      role="dialog"
      aria-label="Склад"
    >
      <div className="hud-drawer-header flex h-9 shrink-0 items-center gap-1 px-1">
        {section !== null && (
          <button
            type="button"
            onClick={onClose}
            aria-label={`Назад: ${SECTION_LABEL[section]}`}
            className="hud-drawer-btn hud-drawer-back flex h-7 items-center rounded transition-colors hover:bg-black/10"
          >
            <ChevronLeft size={17} className="shrink-0" />
            <span className="truncate">{SECTION_LABEL[section]}</span>
          </button>
        )}
        <span className="hud-drawer-title flex min-w-0 flex-1 items-center justify-center gap-1.5 px-1 text-sm font-bold">
          <GameIcon icon={MENU_ICON.warehouse} size={15} mono />
          <span className="line-clamp-2 leading-tight">
            {ofPlatform ? `Склад: ${platformTitle(platform.name)}` : platform ? 'Склад базы' : 'Склад'}
          </span>
        </span>
        <button
          type="button"
          onClick={close}
          title="Закрыть (Esc)"
          aria-label="Закрыть склад"
          className="hud-drawer-btn flex h-7 w-7 items-center justify-center rounded transition-colors hover:bg-black/10"
        >
          <X size={17} />
        </button>
      </div>

      <div className="hud-drawer-body min-h-0 flex-1 overflow-y-auto p-3">
      {platform && (
        <Segmented
          items={[
            { id: 'platform', label: 'Платформа' },
            { id: 'base', label: 'База' },
          ]}
          value={ofPlatform ? 'platform' : 'base'}
          onChange={(id) => setShowBase(id === 'base')}
          label="Чей склад показать"
          className="mb-3 flex w-full"
        />
      )}

      <div className="relative mb-3">
        <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-cyber-text-dim" />
        <input
          ref={searchInputRef}
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Поиск ресурса…"
          className="hud-touch w-full py-2 pl-8 pr-9 text-sm"
        />
        {searchQuery && (
          <button
            type="button"
            className="icon-btn absolute right-0.5 top-1/2 -translate-y-1/2"
            aria-label="Очистить поиск"
            onClick={() => setSearchQuery('')}
          >
            <X size={14} />
          </button>
        )}
      </div>

      <div className="space-y-4">
        {!searching && !ofPlatform && leaving && preview && (
          <p className="text-sm text-cyber-text">
            {leaving}{' '}
            <span className="text-xs text-cyber-text-dim">
              Без вас база идёт на {Math.round(preview.efficiency * 100)}% и не дольше {awaySpan(OFFLINE_MAX_SECONDS)}.
            </span>
          </p>
        )}
        {full.length > 0 && (
          <section>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-cyber-red">Полны ({full.length})</h3>
              {buildHere && (
                <span className="flex flex-wrap gap-2">
                  {growable.length > 0 && (
                    <button type="button" className="btn btn-xs hud-touch" onClick={goTo(() => selectBuildings(growable))}>
                      Улучшить склады · {growable.length}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-xs hud-touch"
                    onClick={goTo(() => followGoalLink({ target: { to: 'catalog', category: 'storage' } }))}
                  >
                    Поставить ещё
                  </button>
                </span>
              )}
            </div>
            <p className="text-xs text-cyber-text-dim">Здания, которые это делают, стоят, пока нет места.</p>
            <ul className="divide-y divide-cyber-gray/30">
              {full.map(({ key, ...stock }) => (
                <StockRow key={key} id={key} stock={stock} pin={pinButton(key)} full action={sellAction(key)} />
              ))}
            </ul>
          </section>
        )}
        {held.length > 0 && (
          <section>
            {!searching && <h3 className="text-sm font-semibold text-cyber-text">Есть на складе</h3>}
            <ul className="divide-y divide-cyber-gray/30">
              {held.map(({ key, ...stock }) => (
                <StockRow key={key} id={key} stock={stock} pin={pinButton(key)} action={isHeld(stock) && sellAction(key)} />
              ))}
            </ul>
          </section>
        )}
        {none.length > 0 && (
          <Fold title={`Ещё ${none.length}, ${plural(none.length, 'которого', 'которых', 'которых')} нет`}>
            <ul className="divide-y divide-cyber-gray/30">
              {none.map(({ key, ...stock }) => <StockRow key={key} id={key} stock={stock} pin={pinButton(key)} />)}
            </ul>
          </Fold>
        )}
        {searching && held.length === 0 && (
          <p className="py-4 text-center text-sm text-cyber-text-dim">Ничего не найдено по запросу «{searchQuery}»</p>
        )}
      </div>

      </div>
      <div className="flex shrink-0 items-center gap-2 border-t border-edge px-3 py-2 text-xs text-cyber-text-dim">
        <Pin size={10} className="text-cyber-green" />
        <span>
          Закреплённые стоят в шапке
          {pinLimitReached && `. Их уже ${maxPins} — чтобы добавить, открепите любой`}
        </span>
      </div>
      {isMobile && <div ref={noticeRef} className="shrink-0" />}
    </aside>,
    map,
  );
}
