import { Children, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { platformTitle } from '../../core/i18n/label';
import type Decimal from 'break_eternity.js';
import { guildBoostsOf, useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { followGoalLink } from '../../features/goalNavigation';
import { holdCure } from '../../features/holdCure';
import { D, formatCountdown, formatExact, formatHave, formatMultiplier, formatNumber, formatPrice } from '../../core/math/format';
import { RESOURCE_LABEL, RESOURCE_SHORT } from '../../core/constants/labels';
import { CHAPTERS, isSectionOpen, isSectionUnlocked, selectChapterPrestige } from '../../core/constants/chapters';
import { QP_INFLUENCE_PER_POINT } from '../../core/constants/prestige';
import { MARKET_TAB_LABEL, SECTION_LABEL } from '../../core/constants/sectionLabels';
import { dailyRunPhase } from '../../core/constants/daily';
import { energyNet } from '../../core/systems/energyBalance';
import { nextTechnology } from '../../core/systems/freeTechnology';
import { fullStorages, madeByBuildings } from '../../core/systems/storageAlarm';
import { waveAdvice } from '../../core/systems/waveAdvice';
import { nextWave } from '../../core/systems/waveForecast';
import { attackLine, waveOutcome } from '../../core/systems/attackLine';
import { goalShortage } from '../../core/systems/goalShortage';
import { hullOutputMultiplier } from '../../core/systems/hullPenalty';
import { baseOutputValue } from '../../core/systems/outputValue';
import { productionValuePerSec } from '../../core/systems/runPeak';
import { noBottleneckText } from '../../utils/bottleneckDetector';
import { productionHold } from '../../core/systems/productionHold';
import { liveProductionGraph } from '../../core/systems/liveProduction';
import { guildBoostStrength, guildBoostStrengthText } from '../../core/systems/guildBoosts';
import { baseOutputMeter } from '../../core/systems/outputMeter';
import { formatTimeRemaining } from '../../utils/contractHelpers';
import { isSandboxMap } from '../../core/constants/maps';
import { useBackLayer } from '../../hooks/useBackLayer';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { usePinnedResources } from '../../hooks/usePinnedResources';
import { useSectionOpen } from '../../hooks/useSectionOpen';
import { ChipNote, type ChipNoteText } from './ChipNote';
import { useInfluenceFlow } from './useInfluenceFlow';
import { BoostChip } from './BoostChip';
import { WarehousePopover } from './WarehousePopover';
import { SaveIndicator } from './save/SaveIndicator';
import { PlatformAlarmButton } from './platforms/PlatformAlarm';
import { GameIcon, hasGlyph } from '../ui/icons';
import type { ResourceType } from '../../core/gameTypes';
import type { PanelSectionId } from '../../features/uiStore';
import { UserCircle, X } from 'lucide-react';

/*
 * Шапка — «пульс» игры: значение и скорость, а разборы открываются по клику.
 *
 * Scens/17, §3.1: здесь только то, за чем следят каждую секунду, — валюты, энергия, закреплённые
 * ресурсы и тревоги. Счётчики переехали в «Статистику» профиля, вход в админку — в профиль.
 *
 * ДВЕ СТРОКИ, ПОКА ЭКРАН УЖЕ 2300 px (bigplan 73). В одной строке на 1440 от четырёх закреплённых
 * ресурсов оставался один значок, на 1280 — ни одного, а на телефоне за край уходили часы волны и
 * «СКЛАД ПОЛОН». Сверху — валюты, снизу — тревоги и закреплённые; что не поместилось, прячется за
 * «ещё N», а не обрезается посередине числа.
 *
 * ПО ПОВОДУ, А НЕ ВСЕГДА: доля сети — только ниже 100 %, экология — ниже 90 %, скорость влияния —
 * когда она есть. «100 %», «0.00» и второй чип энергии занимали место и ничего не сообщали. Кнопки
 * «Меню» здесь тоже нет: она первая на полосе.
 *
 * ЧИСЛА С ИМЕНАМИ (bigplan 77): «5.00K» с медалью и оранжевый кружок «31.60K» без наведения не опознавал никто, а
 * мусорку «81 %» читали как «заполнена на 81 %». На телефоне места на слова нет — там их говорит лист по касанию.
 *
 * НА ПЛАТФОРМЕ шапка говорит о платформе: чужие энергия и волна базы рядом с её складом читались
 * как свои.
 */

/** Ниже этой ширины одна строка не вмещает и валюты, и закреплённые: на 1920 их помещалось меньше, чем на 1280. */
const ONE_ROW = '(min-width: 2300px)';

/** «Гальванический аккумулятор» занял бы место двух соседей; целиком имя — в подсказке. */
const NAME_LENGTH = 14;
const shortName = (name: string) => (name.length > NAME_LENGTH ? `${name.slice(0, NAME_LENGTH - 1).trimEnd()}…` : name);

const tone = (d: Decimal | number | null | undefined) => {
  if (d === null || d === undefined) return 'text-content-faint';
  const dec = D(d);
  if (dec.gt(0)) return 'text-accent';
  if (dec.lt(0)) return 'text-danger';
  return 'text-content-faint';
};

/** `+1,05K` / `-197,50` / `+0.00` — знак всегда виден, иначе запас и скорость сливаются. */
const signed = (d: Decimal | number) => {
  const dec = D(d);
  return `${dec.lt(0) ? '' : '+'}${formatNumber(dec)}`;
};

function Chip({
  icon,
  iconTone = 'text-content-muted',
  label,
  value,
  valueTone = 'text-content-primary',
  delta,
  deltaTone,
  title,
  onClick,
  meter,
  meterTone = 'bg-info',
  children,
}: {
  /** Нет — у числа есть имя, и значок ему не нужен. */
  icon?: string;
  iconTone?: string;
  /** Имя числа — на компьютере: «Влияние», «Медь». */
  label?: string;
  value: string;
  valueTone?: string;
  delta?: string;
  deltaTone?: string;
  title: string;
  onClick?: () => void;
  /**
   * Доля 0…1 для полосы под числом — только там, где у числа есть предел: заполненность
   * склада, покрытие потребления, путь до технологии. Полосы видны в стилях HUD (hud.css);
   * у кредитов предела нет, и полоса «на 58 %» там была бы выдумкой.
   */
  meter?: number;
  meterTone?: string;
  children?: ReactNode;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      title={title}
      className={`hud-chip flex h-full shrink-0 items-center gap-1.5 px-2 text-left ${
        onClick ? 'transition-colors hover:bg-white/[0.06]' : ''
      }`}
    >
      {/*
       * У части ресурсов «иконка» — это текстовое сокращение (РУД, ЛЁД, СТ), для которого
       * в наборе нет глифа. Без обёртки такой текст наследовал 15px из шапки и был крупнее
       * самого значения; глифам же нужен размер в em, поэтому ветки разные.
       */}
      {icon !== undefined && (
        <span className="hud-chip-icon flex shrink-0 items-center">
          {hasGlyph(icon) ? (
            <GameIcon icon={icon} size={14} className={iconTone} />
          ) : (
            <span className={`text-[0.6875rem] font-bold uppercase ${iconTone}`}>{icon}</span>
          )}
        </span>
      )}
      {/* В классическом стиле обёртки «растворяются» (display: contents) — ряд как был. */}
      <span className="hud-chip-body">
        <span className="hud-chip-line">
          {label && <span className="hud-chip-name whitespace-nowrap text-[0.6875rem] text-content-muted">{label}</span>}
          <span className={`hud-chip-value font-mono text-xs font-semibold tabular-nums ${valueTone}`}>
            {value}
          </span>
          {delta !== undefined && (
            <span className={`hud-chip-delta font-mono text-[0.6875rem] tabular-nums ${deltaTone ?? 'text-content-faint'}`}>
              {delta}
            </span>
          )}
          {children}
        </span>
        {meter !== undefined && (
          <span className="hud-chip-meter" aria-hidden="true">
            <i className={meterTone} style={{ width: `${Math.round(Math.max(0, Math.min(1, meter)) * 100)}%` }} />
          </span>
        )}
      </span>
    </Tag>
  );
}

/** Место под «ещё N», когда поместились не все. */
const MORE_WIDTH = 74;

/** Закреплённые ресурсы, сколько влезло; остальные — за «ещё N», которое открывает склад. */
function PinnedRow({ children, onMore }: { children: ReactNode; onMore: () => void }) {
  const items = Children.toArray(children);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [fit, setFit] = useState({ shown: items.length, edge: 0 });
  // Прошлый замер — в ref: сеттер, позванный после каждой отрисовки «на всякий случай», при частых
  // шагах игры React считал бесконечным циклом и ронял всю шапку.
  const last = useRef(fit);

  const measure = () => {
    const box = boxRef.current;
    if (!box) return;
    const chips = [...box.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el.dataset.pin !== undefined);
    const rights = chips.map((el) => el.offsetLeft + el.offsetWidth);
    const width = box.clientWidth;
    const all = rights.length === 0 || rights[rights.length - 1] <= width;
    const shown = all ? rights.length : rights.filter((right) => right <= width - MORE_WIDTH).length;
    const edge = shown > 0 ? rights[shown - 1] : 0;
    if (last.current.shown === shown && last.current.edge === edge) return;
    last.current = { shown, edge };
    setFit(last.current);
  };
  // Числа меняют ширину раз в секунду, окно — когда угодно: меряем и после отрисовки, и по размеру.
  useLayoutEffect(measure);
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const watcher = new ResizeObserver(measure);
    watcher.observe(box);
    return () => watcher.disconnect();
  }, []);

  const hidden = items.length - fit.shown;
  return (
    <div ref={boxRef} className="hud-pins relative flex h-full min-w-0 flex-1 items-center overflow-hidden">
      {items.map((item, index) => (
        <div
          key={index}
          data-pin=""
          className="flex h-full shrink-0 items-center"
          style={index < fit.shown ? undefined : { visibility: 'hidden' }}
          aria-hidden={index < fit.shown ? undefined : true}
        >
          {item}
        </div>
      ))}
      {hidden > 0 && (
        <button
          type="button"
          data-warehouse-toggle=""
          onClick={onMore}
          title="Не поместились в строку. Клик: склад со всеми ресурсами"
          className="hud-more absolute top-0 flex h-full items-center px-2 text-[0.6875rem] font-semibold text-content-muted transition-colors hover:text-content-primary"
          style={{ left: fit.edge }}
        >
          ещё {hidden} ▾
        </button>
      )}
    </div>
  );
}

const WAVE_BADGE = {
  calm: 'badge',
  warning: 'badge badge-warning',
  danger: 'badge badge-danger',
  alarm: 'badge badge-danger animate-pulse',
} as const;
/** Те же ступени, что до волны: задетый корпус — жёлтым, а не красным, как разбитый (bigplan 77). */
const ATTACK_BADGE = { calm: 'badge badge-info', warning: 'badge badge-warning', danger: 'badge badge-danger animate-pulse' } as const;
const ATTACK_WORD = { calm: 'Оборона держит', warning: 'Оборона впритык: корпус задет', danger: 'Оборона не держит' } as const;
/** Пока прогноза нет, отсчёт спокоен до последних минут: жёлтая рамка с первой секунды партии пугала зря (bigplan 77). */
const WAVE_NEAR_SECONDS = 180;

interface TopBarProps {
  /** Телефон: ₡/с раньше науки, без кнопки «Склад» — она на нижней полосе. */
  compact?: boolean;
}

export function TopBar({ compact = false }: TopBarProps) {
  const openWindow = useUiStore((s) => s.openWindow);
  // Из шапки, как из меню и с полосы, раздел открывают сам по себе: дорога назад начинается заново (bigplan 77).
  const openPanel = (section: PanelSectionId) => {
    useUiStore.getState().open(section);
    useUiStore.getState().clearTrail();
  };
  const oneRow = useMediaQuery(ONE_ROW);

  /** Подсказка числа: с мышью — по наведению, без неё — листом по касанию (ChipNote). */
  const touch = useMediaQuery('(hover: none)');
  const [noteKey, setNoteKey] = useState<string | null>(null);
  const notes: Record<string, ChipNoteText> = {};
  const hint = (key: string, text: string, go?: ChipNoteText['go']) => {
    notes[key] = { text, go };
    return {
      title: go ? `${text}\nКлик: «${go.place}»` : text,
      onClick: touch ? () => setNoteKey(key) : go?.run,
    };
  };
  const toSection = (section: PanelSectionId): ChipNoteText['go'] => ({
    place: SECTION_LABEL[section],
    run: () => openPanel(section),
  });

  const currency = useGameStore((s) => s.currency);
  const energyProduction = useGameStore((s) => s.energyProduction);
  const energyConsumption = useGameStore((s) => s.energyConsumption);
  const energyEfficiency = useGameStore((s) => s.energyEfficiency);
  const demonRent = useGameStore((s) => s.energyDemonRent);
  const energyOther = useGameStore((s) => s.energyOther);
  const pollution = useGameStore((s) => s.pollution);

  // Ресурсы, энергия и волна — активной платформы, если игрок на ней; иначе — базы.
  const platform = useGameStore((s) => s.galaxies.platforms.find((p) => p.id === s.galaxies.activePlatformId) ?? null);
  const setActivePlatform = useGameStore((s) => s.setActivePlatform);
  const baseResources = useGameStore((s) => s.resources);
  const resources = platform?.resources ?? baseResources;
  const baseTiles = useGameStore((s) => s.grid.tiles);
  const shownTiles = platform ? platform.grid.tiles : baseTiles;
  const buildings = useGameStore((s) => s.buildings);
  const inSandbox = useGameStore((s) => isSandboxMap(s.maps?.currentMapId));

  // Готовое число из шага игры: своя формула не знала престижа, политик и планеты и занижала науку
  // в разы. Шапка перерисовывается раз в секунду — с той же частотой шаг его и записывает.
  const rpRate = D(baseOutputMeter.research);
  // Влияние — чистая скорость: приход за вычетом содержания политик (п. 165).
  const influenceFlow = useInfluenceFlow();
  const influenceRate = D(influenceFlow.income - influenceFlow.upkeep);

  const combat = useGameStore((s) => s.combat);
  const prestigeCount = useGameStore(selectChapterPrestige);

  /*
   * Ближайшая технология, которую можно изучить, как только хватит очков: её цена — предел для
   * полосы под RP. Самая дешёвая из открытых по предпосылкам и по эре главы — та, к которой
   * игрок и копит; дальние в шапке ничего бы не сказали.
   */
  const technologies = useGameStore((s) => s.research.technologies);
  const blueprints = useGameStore((s) => s.prestige.blueprints);
  // Правило одно с «Синергетическим открытием»: закрытое чертежом не предлагаем (bigplan 71).
  // eslint-disable-next-line react-hooks/exhaustive-deps -- выбор меняют только технологии, глава и чертежи
  const nextTech = useMemo(() => nextTechnology(useGameStore.getState()), [technologies, prestigeCount, blueprints]);

  const { pins, isPinned, togglePin, isFull: pinsFull, maxPins } = usePinnedResources();
  // Открывают его и меню, и нижняя полоса телефона, поэтому состояние — в uiStore (bigplan 73).
  const warehouseOpen = useUiStore((s) => s.warehouseOpen);
  const setWarehouseOpen = useUiStore((s) => s.setWarehouseOpen);
  useBackLayer(warehouseOpen, () => setWarehouseOpen(false));
  const toWarehouse: ChipNoteText['go'] = { place: 'Склад', run: () => setWarehouseOpen(true) };

  /*
   * ТАЙМЕР ВОЛНЫ С ПЕРВОЙ МИНУТЫ (Scens/19, этап 2.1). Дедлайн, который виден заранее, — это
   * гонка; дедлайн, о котором узнают за 30 секунд, — удар. Отсчёт свой, раз в секунду: стор
   * не обязан менять объект combat каждый тик, а бейдж обязан тикать.
   */
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const scenario = useGameStore((s) => s.scenario);
  const chainsOpen = isSectionOpen('chains', prestigeCount, scenario);
  // Чип в закрытый раздел — просто число: нажатие открывало вместо раздела общее меню (bigplan 71).
  const financeOpen = useSectionOpen('finance');
  const researchOpen = useSectionOpen('research');
  const marketOpen = useSectionOpen('market');

  /*
   * ЧИСЛО-ГЕРОЙ (Scens/19, этап 3.1): стоимость производства в секунду — тот же выпуск, по
   * которому престиж считает пик (outputValue.ts), — и подпись «держит: …» из детектора узких
   * мест. Азарт гика — «увидел число → понял, что держит → расшил → выросло», и всё три части
   * обязаны быть в одном чипе. Считается раз в секунду (по `now`), а не на каждый тик:
   * детектор обходит здания × ресурсы, а число всё равно меняется медленнее, чем тик.
   */
  const hero = useMemo(() => {
    // Причина — про базу: на платформе она была бы чужой. Продаж там нет, и выпуск её — ставки склада.
    if (platform) {
      const rates: Partial<Record<ResourceType, Decimal>> = {};
      for (const [key, r] of Object.entries(resources)) rates[key as ResourceType] = r.production;
      return { value: productionValuePerSec(rates, 1), hold: null, calm: 'Причину простоя называет плашка платформы.' };
    }
    // Готовое число шага: по складу «выпуск» падал в десятки раз, стоило Брокеру начать продавать (bigplan 77).
    const { value } = baseOutputValue;
    /*
     * Причина — самая дорогая в ₡/с, а не первое узкое место по сырью (bigplan 73): при полных складах
     * здесь стоял «Хром», и игрок чинил не то. Считает productionHold, те же множители, что у шага.
     */
    const state = useGameStore.getState();
    const hold = productionHold(state);
    return { value, hold, calm: hold ? '' : noBottleneckText(liveProductionGraph(state)) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- нарочно раз в секунду, см. выше
  }, [now]);

  /*
   * Телефон показывает из закреплённых первые два, и чего ждёт цель, в них не было видно (bigplan 77). На
   * компьютере видны все, и переставлять их под взглядом незачем.
   */
  const wanted = useMemo(
    () => (compact && !platform ? goalShortage(useGameStore.getState()) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- раз в секунду, как и число-герой
    [now, compact, platform === null],
  );
  // Энергия — в первой строке всегда; в старом сейве она ещё может стоять среди закреплённых.
  const pinned = useMemo(
    () => [...new Set([...wanted, ...pins])].filter((k) => k !== 'energy' && Boolean(resources[k])).map((k) => k as ResourceType),
    [wanted, pins, resources],
  );

  // Только то, что здесь делают: плашка пишет «выпуск простаивает» (madeByBuildings).
  const made = useMemo(() => madeByBuildings(shownTiles, buildings), [shownTiles, buildings]);
  const full = useMemo(() => fullStorages(resources).filter((key) => made.has(key)), [resources, made]);

  /*
   * Аренда подпрограмм — такой же постоянный расход, как у зданий, только списывается с
   * накопителя напрямую. Без неё здесь «+2/с» при включённом Брокере за 2/с, и при полном
   * накопителе (генераторы тут же доливают списанное) казалось, что аренда заплачена разово.
   */
  const platformPower = platform?.status;
  const energyBalance = platform
    ? D((platformPower?.energyProduction ?? 0) - (platformPower?.energyConsumption ?? 0))
    : energyNet({ energyProduction, energyConsumption, energyDemonRent: demonRent, energyOther });
  // Культуру и фермы гасят первыми: сеть «на 100 %», а они уже стоят — это тоже нехватка.
  const baseShed = useGameStore((s) => s.energyFlow.shed);
  const shedShare = platform ? 1 : baseShed;
  const gridShare = platform ? (platformPower?.energyEfficiency ?? 1) : energyEfficiency;
  const powerDeficit = gridShare < 1 || shedShare < 1;
  const battery = resources.energy;
  // Мусор — только когда он заметно штрафует: 98 % экологии — не новость. На платформе его нет.
  const wasteMultiplier = pollution.efficiencyMultiplier;
  const wastePenalty = !platform && wasteMultiplier < 0.9;

  const battle = platform ? platform.combat : combat;
  const hullGone = !platform && combat.baseHp.lte(0);
  const activeEnemies = battle.enemies.length;
  const waveActive = battle.waveEndsAt > now;
  /*
   * Идёт атака: сколько ещё и держит ли оборона (bigplan 73). Прежнее «АТАКА ×7» мигало красным на каждой
   * волне, хотя почти все отбиваются сами. Расчёт тот же, что у плашки, и только про базу: у платформы бой свой.
   */
  const attack = useMemo(
    () => (platform || !(activeEnemies > 0 || waveActive) ? null : attackLine(useGameStore.getState(), now)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- раз в секунду и на смену числа врагов
    [now, platform === null, activeEnemies, waveActive],
  );
  const threat = attack
    ? { label: attack.text, cls: ATTACK_BADGE[attack.tone] }
    : activeEnemies > 0
      ? { label: `АТАКА ×${activeEnemies}`, cls: 'badge badge-danger animate-pulse' }
      : waveActive
        ? { label: 'ВОЛНА', cls: 'badge badge-warning' }
        : null;
  /*
   * Корпус разбит. Стояло «ОФФЛАЙН» — его читали как потерю связи с сервером, и отсчёт волны под ним пропадал
   * (bigplan 77). Во время атаки об этом говорит её собственная строка.
   */
  const hullLoss = hullGone ? Math.round((1 - hullOutputMultiplier(combat)) * 100) : 0;

  const politicsOpen = isSectionUnlocked('politics', prestigeCount);

  // ——— валюты: всегда первыми, чтобы взгляд знал куда падать ———
  const creditsChip = (
    <Chip
      key="credits"
      icon="credits"
      iconTone="text-warning"
      value={formatNumber(currency.credits)}
      {...hint('credits', 'Кредиты — основная валюта строительства', financeOpen ? toSection('finance') : undefined)}
      // Подсказка здесь ничего не прячет: на телефоне — сразу в раздел.
      onClick={financeOpen ? () => openPanel('finance') : undefined}
    />
  );
  const ecologyText = `Экология ${(wasteMultiplier * 100).toFixed(1)}%, мусора ${formatNumber(pollution.wasteAmount)}`;
  // Запас и баланс одним чипом: по отдельности «+1.6K/с» не говорило, сколько уже накоплено.
  const energyChip = (
    <Chip
      key="energy"
      icon="bolt"
      iconTone={powerDeficit ? 'text-danger' : 'text-accent'}
      value={battery ? formatNumber(battery.amount) : '0'}
      // На телефоне без «/с»: из-за него за край уходило число ₡/с — вход в «почему упала добыча».
      delta={compact ? signed(energyBalance) : `${signed(energyBalance)}/с`}
      deltaTone={tone(energyBalance)}
      meter={battery?.max.gt(0) ? battery.amount.div(battery.max).toNumber() : undefined}
      meterTone={powerDeficit ? 'bg-danger' : 'bg-accent'}
      {...hint(
        'energy',
        platform
          ? `Энергия платформы «${platform.name}»\nВ накопителе: ${formatNumber(battery?.amount ?? 0)} из ${formatNumber(battery?.max ?? 0)}\nБаланс: ${signed(energyBalance)}/с, сеть ${Math.round(gridShare * 100)}%`
          : `Энергия\nВ накопителе: ${formatNumber(battery?.amount ?? 0)} из ${formatNumber(battery?.max ?? 0)}\nПроизводство: +${formatNumber(energyProduction)}/с\nПотребление зданий: −${formatNumber(
              energyConsumption,
            )}/с${
              demonRent.gt(0) ? `\nАренда подпрограмм: −${formatNumber(demonRent)}/с` : ''
            }${
              energyOther.eq(0) ? '' : `\nЗакупки и работа подпрограмм: ${signed(energyOther.neg())}/с`
            }\nСеть даёт ${(energyEfficiency * 100).toFixed(0)}% нужного${
              shedShare < 1 ? `\nКультуре и фермам достаётся ${(shedShare * 100).toFixed(0)}% нужного` : ''
            }\n${ecologyText}`,
        platform ? undefined : toSection('power'),
      )}
    >
      {powerDeficit && (
        <span className="ml-0.5 font-mono text-[0.6875rem] font-bold tabular-nums text-danger">
          сеть {Math.round(Math.min(gridShare, shedShare) * 100)}%
        </span>
      )}
      {wastePenalty && compact && (
        <span className="ml-0.5 flex items-center gap-0.5 font-mono text-[0.6875rem] tabular-nums text-warning">
          <GameIcon icon="leaf" size={11} />
          {(wasteMultiplier * 100).toFixed(0)}%
        </span>
      )}
    </Chip>
  );
  // Отдельным числом с именем: мусорку с «81 %» внутри энергии читали как «заполнена на 81 %» (bigplan 77).
  const ecologyChip = wastePenalty && !compact && (
    <Chip
      key="ecology"
      icon="leaf"
      iconTone="text-warning"
      label="Экология"
      value={`${(wasteMultiplier * 100).toFixed(0)}%`}
      valueTone="text-warning"
      {...hint('ecology', `${ecologyText}\nНиже 100% мусор режет выпуск зданий`, {
        place: SECTION_LABEL.power,
        run: () => {
          useUiStore.getState().openEcology();
          useUiStore.getState().clearTrail();
        },
      })}
    />
  );
  // Усиление подняло число — подсказка говорит, чьё оно (bigplan 77).
  const guildResearch = guildBoostStrength(guildBoostsOf(useGameStore.getState()), 'research', Date.now());
  const researchChip = (
    <Chip
      key="research"
      icon="research"
      iconTone="text-info"
      value={compact ? formatNumber(currency.researchPoints) : `${formatNumber(currency.researchPoints)} ОИ`}
      delta={rpRate.gt(0) ? (compact ? signed(rpRate) : `${signed(rpRate)}/с`) : undefined}
      deltaTone={tone(rpRate)}
      {...hint(
        'research',
        `Очки исследований\nВ запасе ${formatNumber(currency.researchPoints)}, прибывает ${formatNumber(rpRate)}/с${
          nextTech === null
              ? ''
              : currency.researchPoints.gte(nextTech.cost)
                ? `\nХватает на «${nextTech.name}»: ${formatPrice(nextTech.cost)}`
                : `\nДо «${nextTech.name}»: ${formatHave(currency.researchPoints)} из ${formatPrice(nextTech.cost)}`
        }${guildResearch > 0 ? `\nГильдия: +${guildBoostStrengthText(guildResearch)}%` : ''}`,
        researchOpen ? toSection('research') : undefined,
      )}
      meter={nextTech ? currency.researchPoints.toNumber() / nextTech.cost : undefined}
    />
  );
  // Число-герой: производство и что его держит (Scens/19, этап 3.1). Клик — «Цепочки», когда они открыты.
  // Стоящие без сети и на пустой жиле — сразу к ним: в «Цепочках» самих зданий нет (bigplan 77).
  const heroCure = hero.hold && ['offgrid', 'ruined'].includes(hero.hold.kind) ? holdCure(hero.hold.kind) : null;
  const heroGo: ChipNoteText['go'] = heroCure
    ? { place: SECTION_LABEL.inspector, run: () => followGoalLink({ target: heroCure.target }) }
    : hero.hold?.kind === 'storage' ? toWarehouse : chainsOpen ? toSection('chains') : undefined;
  const heroChip = (
    <Chip
      key="hero"
      icon="precision_manufacturing"
      iconTone={hero.hold ? 'text-warning' : 'text-success'}
      // Слово впереди: «38 ₡/с» рядом с кассой читали как заработок, а касса от него не растёт (bigplan 77).
      label={compact ? undefined : 'Выпуск'}
      value={`${formatNumber(hero.value)} ₡/с`}
      {...hint(
        'hero',
        `Выпуск ${platform ? 'платформы' : 'базы'}: ${formatNumber(hero.value)} ₡/с\nСтолько стоит по базовым ценам то, что здания производят за секунду. Это не доход: касса растёт, когда товар продан.${
          platform ? '' : '\nПо пику выпуска, без временных усилений, считается престиж.'
        }\n${
          hero.hold
            ? `Держит: ${hero.hold.label}, теряется ${formatNumber(hero.hold.lossPerSec)} ₡/с. ${hero.hold.advice}`
            : hero.calm
        }`,
        heroGo,
      )}
    >
      {hero.hold && (
        <span className="hud-hold ml-0.5 truncate text-[0.6875rem] text-warning">
          держит: {hero.hold.label}
        </span>
      )}
    </Chip>
  );
  /*
   * Влияние появляется вместе с контрактами (вторая глава), а тратится только с четвёртой. До неё чип говорит, когда и
   * на что оно пойдёт, и ведёт туда, где его дают: «копится: блок управления ещё не восстановлен» не объясняло ни того,
   * ни другого (bigplan 77). В первом забеге его нет вовсе — как и того, что его даёт (Scens/16, §1.3).
   */
  const politicsChapter = CHAPTERS.find((c) => c.sections.includes('politics'));
  const influenceChip = (prestigeCount >= 1 || currency.influence.gt(0)) && (
    <Chip
      key="influence"
      icon="crown"
      iconTone="text-violet-400"
      label={compact ? undefined : 'Влияние'}
      value={formatNumber(currency.influence)}
      delta={influenceRate.eq(0) ? undefined : compact ? signed(influenceRate) : `${signed(influenceRate)}/с`}
      deltaTone={tone(influenceRate)}
      {...hint(
        'influence',
        politicsOpen
          ? `Влияние\nВ запасе ${formatNumber(currency.influence)}, тратится на политики\nПриход: +${formatNumber(influenceFlow.income)}/с${
              influenceFlow.upkeep > 0 ? `\nСодержание политик: −${formatNumber(influenceFlow.upkeep)}/с` : ''
            }${
              influenceFlow.secondsLeft === null
                ? ''
                : `\nХватит на ${formatTimeRemaining(influenceFlow.secondsLeft)}, на нуле политики отключатся`
            }`
          : `Влияние\nВ запасе ${formatNumber(currency.influence)}. Тратится на политики — они откроются в главе ${politicsChapter?.number} «${politicsChapter?.title}».\nПока его дают контракты; при престиже каждые ${formatExact(QP_INFLUENCE_PER_POINT.get())} станут 1 QP.`,
        politicsOpen
          ? toSection('politics')
          : marketOpen
            ? {
                place: MARKET_TAB_LABEL.contracts,
                run: () => {
                  useUiStore.getState().openMarket('contracts');
                  useUiStore.getState().clearTrail();
                },
              }
            : undefined,
      )}
    />
  );
  /*
   * Телефон: «что держит» раньше науки. «Цепочек» на нижней полосе нет, и это число — единственный
   * вход в ответ «почему упала добыча», поэтому за край уходить ему нельзя.
   */
  const currencies = compact
    ? [creditsChip, energyChip, heroChip, researchChip, influenceChip]
    : [creditsChip, energyChip, researchChip, heroChip, ecologyChip, influenceChip];

  // На платформе: где стоим и дорога назад — первой, раньше любого числа.
  const platformChip = platform && (
    <button
      type="button"
      onClick={() => setActivePlatform(null)}
      title={`Вы на платформе «${platform.name}»: энергия, склад и волна — её. Клик: на базу`}
      aria-label={`${platformTitle(platform.name)}, вернуться на базу`}
      className="hud-chip hud-platform flex h-full shrink-0 items-center gap-1.5 px-2 text-xs font-semibold"
    >
      <GameIcon icon="platform" size={14} className="text-info" />
      <span className="whitespace-nowrap">{platform.name}</span>
      <X size={13} className="text-content-muted" />
    </button>
  );

  // ——— закреплённые ресурсы: значение + скорость ———
  const pinnedChips = pinned.map((key) => {
    const r = resources[key];
    if (!r?.amount || !r.max) return null;
    const rate = r.production ?? D(0);
    /*
     * Место под скорость — всегда, ширину держит hud.css (bigplan 77): склад переставал быть полным, скорость
     * появлялась, и соседи уезжали на 80 px из-под курсора.
     */
    const full = r.max.gt(0) && r.amount.gte(r.max);
    return (
      <Chip
        key={key}
        icon={compact ? RESOURCE_SHORT[key] : undefined}
        iconTone={full ? 'text-danger' : 'text-content-muted'}
        label={compact ? undefined : shortName(RESOURCE_LABEL[key])}
        value={formatNumber(r.amount)}
        valueTone={full ? 'text-danger' : undefined}
        // На телефоне место под слово дороже: о полном говорят красное число и плашка рядом.
        delta={full ? (compact ? undefined : 'полон') : rate.eq(0) ? (compact ? undefined : '') : signed(rate)}
        deltaTone={full ? 'text-danger' : tone(rate)}
        meter={r.max.gt(0) ? r.amount.div(r.max).toNumber() : undefined}
        meterTone={full ? 'bg-danger' : 'bg-info'}
        {...hint(
          `pin-${key}`,
          `${RESOURCE_LABEL[key]}\nНа складе ${formatNumber(r.amount)} из ${formatNumber(r.max)}, ${signed(rate)}/с${
            full ? '\nСклад полон: новое не помещается' : ''
          }${wanted.includes(key) ? '\nНужно текущей цели — пока не хватает' : ''}`,
          toWarehouse,
        )}
      />
    );
  });

  // ——— тревоги: бейджи, а не чипы — у них нет числа, за которым следят ———
  /*
   * До волны: показывается всегда, пока волны нет и она вообще запланирована (у мирной карты
   * nextWaveAt — «через 30 лет», такой отсчёт не показываем).
   * Клик ведёт в «Бой», только если раздел уже открыт: в первом забеге он приходит шагом
   * про оборону (Scens/19, этап 1.1), а до него бейдж — просто часы.
   */
  const secondsToWave = threat ? 0 : Math.ceil((battle.nextWaveAt - now) / 1000);
  const waveCountdown = secondsToWave > 0 && secondsToWave < 3600 ? secondsToWave : null;
  const combatOpen = isSectionOpen('combat', prestigeCount, scenario);
  const waveLabel = waveCountdown !== null ? formatCountdown(waveCountdown * 1000) : '';
  // Чем кончится следующая волна (bigplan 72): раз в секунду, вместе с отсчётом. До «Боя» — просто часы.
  const upcoming = useMemo(
    () => (waveCountdown !== null && combatOpen && !platform ? nextWave(useGameStore.getState()) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- нарочно раз в секунду, как и число-герой
    [now, combatOpen, platform === null],
  );

  /*
   * Красным — когда расчёт говорит, что корпус пробьют; пока расчёта нет, красная последняя минута. Мигает только она.
   */
  const ahead = upcoming && waveOutcome(upcoming);
  const lastMinute = waveCountdown !== null && waveCountdown <= 60;
  const near = waveCountdown !== null && waveCountdown <= WAVE_NEAR_SECONDS;
  const waveTone = ahead ? (ahead.tone === 'danger' && lastMinute ? 'alarm' : ahead.tone) : lastMinute ? 'alarm' : near ? 'warning' : 'calm';

  // Забег карты дня: полчаса на счёт, и часы обязаны быть на виду, а не только в разделе (bigplan 71).
  const daily = useGameStore((s) => s.daily);
  const run = dailyRunPhase(daily, now);

  const alarms = (
    <>
      {inSandbox && (
        <button
          type="button"
          className="hud-alarm flex h-full items-center px-2"
          {...hint(
            'sandbox',
            'Творческий режим\nQuantum Points, вознесение и сейф биржи здесь не работают. Правила и выход — в «Престиже»',
            {
              place: SECTION_LABEL.prestige,
              run: () => {
                useUiStore.getState().openPrestige('prestige');
                useUiStore.getState().clearTrail();
              },
            },
          )}
        >
          <span className="badge badge-info whitespace-nowrap">ПЕСОЧНИЦА</span>
        </button>
      )}
      {run.phase === 'running' && (
        <button
          type="button"
          className="hud-alarm flex h-full items-center px-2"
          {...hint(
            'daily',
            `Забег карты дня\nДо зачёта осталось ${formatCountdown(run.leftMs)}. Пик, таблица и дорога в основную игру — в «Карте дня»`,
            toSection('daily'),
          )}
        >
          <span className="badge badge-info whitespace-nowrap tabular-nums">ЗАБЕГ {formatCountdown(run.leftMs)}</span>
        </button>
      )}
      <PlatformAlarmButton />
      {hullGone && !threat && (
        <button
          type="button"
          className="hud-alarm flex h-full items-center px-2"
          {...hint('hull', `Корпус разбит\nПока он не починен, выпуск базы меньше на ${hullLoss}%`, combatOpen ? toSection('combat') : undefined)}
        >
          <span className="badge badge-danger whitespace-nowrap">КОРПУС РАЗБИТ · −{hullLoss}%</span>
        </button>
      )}
      {waveCountdown !== null && (
        <button
          type="button"
          className="hud-alarm flex h-full items-center px-2"
          {...hint(
            'wave',
            combatOpen
              ? `До следующей волны ${waveLabel}${upcoming ? `, сила ${formatMultiplier(upcoming.power)}\n${waveAdvice(upcoming, useGameStore.getState())}` : ''}`
              : `До следующей волны ${waveLabel}\nТурель или щит — в «Строительстве», когда дойдёте до обороны`,
            combatOpen ? toSection('combat') : undefined,
          )}
        >
          <span className={`hud-wave whitespace-nowrap tabular-nums ${WAVE_BADGE[waveTone]}`}>
            <GameIcon icon="show_chart" size={14} className="hud-wave-icon" />
            ВОЛНА {waveLabel}
            {/* Ответ — тут же: рамка была жёлтой и у базы, которая держит с запасом (bigplan 77). На телефоне спокойный цвет и есть
                «держим»: слово отнимало место у закреплённых. */}
            {ahead && !(compact && ahead.tone === 'calm') && ` · ${ahead.text}`}
          </span>
        </button>
      )}
      {threat && (
        <button
          type="button"
          className="hud-alarm flex h-full items-center px-2"
          {...hint(
            'attack',
            `Идёт атака\n${attack ? ATTACK_WORD[attack.tone] : 'Враги у цели'}${
              hullGone ? `\nКорпус разбит: выпуск базы меньше на ${hullLoss}%` : ''
            }`,
            combatOpen ? toSection('combat') : undefined,
          )}
        >
          <span className={`${threat.cls} whitespace-nowrap tabular-nums`}>{threat.label}</span>
        </button>
      )}
      {full.length > 0 && (
        <button
          type="button"
          className="hud-alarm flex h-full items-center px-1"
          data-warehouse-toggle=""
          {...hint('full', `Склад полон\nНекуда складывать: ${full.map((key) => RESOURCE_LABEL[key]).join(', ')}. Их выпуск простаивает`, toWarehouse)}
        >
          <span className="badge badge-danger whitespace-nowrap">
            {full.length === 1 ? `ПОЛОН: ${RESOURCE_LABEL[full[0]]}` : compact ? `ПОЛНЫ: ${full.length}` : `СКЛАД ПОЛОН · ${full.length}`}
          </span>
        </button>
      )}
    </>
  );

  const warehouseButton = (
    <button
      type="button"
      data-warehouse-toggle=""
      onClick={() => setWarehouseOpen(!warehouseOpen)}
      title="Склад: все ресурсы и закрепление в этой строке"
      className="hud-tool flex h-full items-center gap-1.5 px-2.5 text-xs font-semibold transition-colors hover:bg-white/[0.06]"
    >
      <GameIcon icon="crate" size={14} className="text-accent" />
      <span>Склад</span>
    </button>
  );

  const account = (
    <div className="hud-tools flex shrink-0 items-stretch border-l">
      <SaveIndicator />
      <button
        type="button"
        onClick={() => openWindow('profile')}
        title="Профиль: статистика, сохранения, настройки"
        aria-label="Профиль"
        className="hud-tool flex h-full items-center px-2 transition-colors hover:bg-white/[0.06]"
      >
        <UserCircle size={15} className="text-info" />
      </button>
    </div>
  );

  // Число пропало из шапки вместе с листом о нём: иначе лист всплыл бы сам, когда оно вернётся.
  const note = noteKey === null ? undefined : notes[noteKey];
  useEffect(() => {
    if (noteKey !== null && !note) setNoteKey(null);
  }, [noteKey, note]);

  const pinnedRow = <PinnedRow onMore={() => setWarehouseOpen(!warehouseOpen)}>{pinnedChips}</PinnedRow>;
  // Тревоги — вне ленты: на узком окне закреплённые уводили отсчёт волны за край, и о ней узнавали по взрывам.
  const alarmRow = <div className="hud-alarms flex shrink-0 items-stretch">{compact && <BoostChip />}{alarms}</div>;

  /*
   * z-40 — выше правой панели (z-30): всплывающий склад живёт внутри шапки, а значит
   * внутри её контекста наложения. При z-20 его собственный z-50 ничего не решал и
   * панель перекрывала половину склада.
   */
  // Фон, граница и высоты строк — в hud.css (.hud-topbar): стиль интерфейса меняет их без !important.
  return (
    <header className="hud-topbar relative z-40 shrink-0 border-b text-content-secondary" data-rows={oneRow ? 1 : 2}>
      <div className="hud-topbar-row flex items-stretch">
        {/* Валюты — прокручиваемая лента: на узком экране последний чип уходит под палец, а не под кнопки. */}
        <div className={`hud-chips no-scrollbar flex min-w-0 items-stretch overflow-x-auto ${oneRow ? 'shrink-0' : 'flex-1'}`}>
          {platformChip}
          {currencies}
        </div>
        {oneRow && (
          <>
            <div className="hud-divider my-1.5 w-px shrink-0" />
            {alarmRow}
            {pinnedRow}
            <div className="hud-tools flex shrink-0 items-stretch border-l">{warehouseButton}</div>
          </>
        )}
        {account}
      </div>
      {!oneRow && (
        <div className="hud-topbar-row hud-topbar-row--low flex items-stretch border-t">
          {alarmRow}
          {pinnedRow}
          {/* На телефоне «Склад» — на нижней полосе, под большим пальцем. */}
          {!compact && <div className="hud-tools flex shrink-0 items-stretch border-l">{warehouseButton}</div>}
        </div>
      )}
      <WarehousePopover
        open={warehouseOpen}
        onClose={() => setWarehouseOpen(false)}
        resources={resources}
        isPinned={isPinned}
        togglePin={togglePin}
        isFull={pinsFull}
        maxPins={maxPins}
      />
      {note && <ChipNote note={note} onClose={() => setNoteKey(null)} />}
    </header>
  );
}
