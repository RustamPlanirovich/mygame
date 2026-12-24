import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type Decimal from 'break_eternity.js';
import { useGameStore } from '../../features/gameStore';
import { useUiStore } from '../../features/uiStore';
import { D, formatCountdown, formatMultiplier, formatNumber } from '../../core/math/format';
import { RESOURCE_LABEL, RESOURCE_SHORT } from '../../core/constants/labels';
import { isSectionOpen, isSectionUnlocked, selectChapterPrestige } from '../../core/constants/chapters';
import { dailyRunPhase } from '../../core/constants/daily';
import { energyNet } from '../../core/systems/energyBalance';
import { nextTechnology } from '../../core/systems/freeTechnology';
import { fullStorages } from '../../core/systems/storageAlarm';
import { waveVerdict } from '../../core/systems/defenseAdvice';
import { nextWave } from '../../core/systems/waveForecast';
import { productionValuePerSec } from '../../core/systems/runPeak';
import { detectBottlenecks, noBottleneckText } from '../../utils/bottleneckDetector';
import { liveProductionGraph } from '../../core/systems/liveProduction';
import { baseOutputMeter } from '../../core/systems/outputMeter';
import { formatTimeRemaining } from '../../utils/contractHelpers';
import { useBackLayer } from '../../hooks/useBackLayer';
import { usePinnedResources } from '../../hooks/usePinnedResources';
import { useSectionOpen } from '../../hooks/useSectionOpen';
import { useInfluenceFlow } from './useInfluenceFlow';
import { WarehousePopover } from './WarehousePopover';
import { SaveIndicator } from './save/SaveIndicator';
import { GameIcon, hasGlyph } from '../ui/icons';
import type { ResourceType } from '../../core/gameTypes';
import { LayoutGrid, UserCircle } from 'lucide-react';

/*
 * Единая строка ресурсов — «пульс» игры (как в Industry Idle).
 *
 * До переписывания шапка занимала четыре яруса: карточки статистики (Dashboard),
 * строка валют, строка ресурсов и панели энергии/экологии — около 260px по высоте,
 * то есть треть экрана уходила на числа, которые меняются раз в секунду. Теперь это
 * одна строка 34px: значение + скорость изменения, а разборы (энергобаланс, экология,
 * склад, аналитика) открываются по клику.
 *
 * Scens/17, §3.1: в шапке осталось только то, за чем следят каждую секунду, — валюты,
 * энергия, закреплённые ресурсы и тревоги. Счётчики (здания, технологии, флот, достижения,
 * галактики, время в игре) переехали во вкладку «Статистика» профиля, вход в админку — в
 * профиль, выбор планеты — на экран перезапуска протокола (§4.7). Мусор больше не отдельный
 * чип: он живёт внутри чипа энергии и появляется, только когда уже штрафует (раздел у них
 * и так один — «Энергия и экология»). Было ~19 элементов, стало 9–11.
 */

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
  value,
  delta,
  deltaTone,
  title,
  onClick,
  meter,
  meterTone = 'bg-info',
  children,
}: {
  icon: string;
  iconTone?: string;
  value: string;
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
      <span className="hud-chip-icon flex shrink-0 items-center">
        {hasGlyph(icon) ? (
          <GameIcon icon={icon} size={14} className={iconTone} />
        ) : (
          <span className={`text-2xs font-bold uppercase tracking-wide ${iconTone}`}>{icon}</span>
        )}
      </span>
      {/* В классическом стиле обёртки «растворяются» (display: contents) — ряд как был. */}
      <span className="hud-chip-body">
        <span className="hud-chip-line">
          <span className="hud-chip-value font-mono text-xs font-semibold tabular-nums text-content-primary">
            {value}
          </span>
          {delta !== undefined && (
            <span className={`hud-chip-delta font-mono text-3xs tabular-nums ${deltaTone ?? 'text-content-faint'}`}>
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

interface TopBarProps {
  onOpenProfile: () => void;
  /** Телефон: две строки (валюты / ресурсы) вместо одной, которая обрезалась на третьем чипе. */
  compact?: boolean;
}

export function TopBar({ onOpenProfile, compact = false }: TopBarProps) {
  const openPanel = useUiStore((s) => s.open);
  const togglePanel = useUiStore((s) => s.toggle);

  const currency = useGameStore((s) => s.currency);
  const energyProduction = useGameStore((s) => s.energyProduction);
  const energyConsumption = useGameStore((s) => s.energyConsumption);
  const energyEfficiency = useGameStore((s) => s.energyEfficiency);
  const demonRent = useGameStore((s) => s.energyDemonRent);
  const energyOther = useGameStore((s) => s.energyOther);
  const pollution = useGameStore((s) => s.pollution);

  // Ресурсы активной платформы, если игрок на ней; иначе — база.
  const resources = useGameStore((s) => {
    const platformId = s.galaxies.activePlatformId;
    if (platformId) {
      const platform = s.galaxies.platforms.find((p) => p.id === platformId);
      return platform?.resources ?? s.resources;
    }
    return s.resources;
  });

  const buildings = useGameStore((s) => s.buildings);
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
  const [warehouseOpen, setWarehouseOpen] = useState(false);
  const warehouseButtonRef = useRef<HTMLButtonElement | null>(null);
  useBackLayer(warehouseOpen, () => setWarehouseOpen(false));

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

  /*
   * ЧИСЛО-ГЕРОЙ (Scens/19, этап 3.1): стоимость производства в секунду — то же число, по
   * которому престиж считает пик (runPeak.ts), — и подпись «держит: …» из детектора узких
   * мест. Азарт гика — «увидел число → понял, что держит → расшил → выросло», и всё три части
   * обязаны быть в одном чипе. Считается раз в секунду (по `now`), а не на каждый тик:
   * детектор обходит здания × ресурсы, а число всё равно меняется медленнее, чем тик.
   */
  const hero = useMemo(() => {
    const rates: Partial<Record<ResourceType, Decimal>> = {};
    for (const [key, r] of Object.entries(resources)) rates[key as ResourceType] = r.production;
    // `production` — уже фактическая ставка: просадка энергии в ней учтена, второй раз не множим.
    const value = productionValuePerSec(rates, 1);
    const graph = liveProductionGraph(useGameStore.getState());
    const worst = detectBottlenecks(graph)[0] ?? null;
    return { value, worst, calm: worst ? '' : noBottleneckText(graph) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- нарочно раз в секунду, см. выше
  }, [now]);

  const pinned = useMemo(
    () => pins.filter((k) => Boolean(resources[k])).map((k) => k as ResourceType),
    [pins, resources],
  );

  const full = useMemo(() => fullStorages(resources), [resources]);

  /*
   * Аренда подпрограмм — такой же постоянный расход, как у зданий, только списывается с
   * накопителя напрямую. Без неё здесь «+2/с» при включённом Брокере за 2/с, и при полном
   * накопителе (генераторы тут же доливают списанное) казалось, что аренда заплачена разово.
   */
  const energyBalance = energyNet({ energyProduction, energyConsumption, energyDemonRent: demonRent, energyOther });
  // Культуру и фермы гасят первыми: сеть «на 100 %», а они уже стоят — это тоже нехватка.
  const shedShare = useGameStore((s) => s.energyFlow.shed);
  const powerDeficit = energyEfficiency < 1 || shedShare < 1;
  // Мусор показываем, только когда он уже штрафует: 100 % экологии — не новость.
  const wasteMultiplier = pollution.efficiencyMultiplier;
  const wastePenalty = wasteMultiplier < 0.995;

  const activeEnemies = combat.enemies.length;
  const waveActive = combat.waveEndsAt > Date.now();
  const threat = combat.baseHp.lte(0)
    ? { label: 'ОФФЛАЙН', cls: 'badge badge-danger' }
    : activeEnemies > 0
      ? { label: `АТАКА ×${activeEnemies}`, cls: 'badge badge-danger animate-pulse' }
      : waveActive
        ? { label: 'ВОЛНА', cls: 'badge badge-warning' }
        : null;

  const politicsOpen = isSectionUnlocked('politics', prestigeCount);

  // ——— валюты: всегда первыми, чтобы взгляд знал куда падать ———
  const currencies = (
    <>
      <Chip
        icon="credits"
        iconTone="text-warning"
        value={formatNumber(currency.credits)}
        title={`Кредиты — основная валюта строительства${financeOpen ? '. Клик: финансы' : ''}`}
        onClick={financeOpen ? () => openPanel('finance') : undefined}
      />
      <Chip
        icon="bolt"
        iconTone={powerDeficit ? 'text-danger' : 'text-accent'}
        value={`${signed(energyBalance)}/с`}
        delta={`${Math.round(energyEfficiency * 100)}%`}
        deltaTone={powerDeficit ? 'text-danger' : 'text-content-faint'}
        meter={energyEfficiency}
        meterTone={powerDeficit ? 'bg-danger' : 'bg-accent'}
        title={`Энергобаланс\nПроизводство: +${formatNumber(energyProduction)}/с\nПотребление зданий: −${formatNumber(
          energyConsumption,
        )}/с${
          demonRent.gt(0) ? `\nАренда подпрограмм: −${formatNumber(demonRent)}/с` : ''
        }${
          energyOther.eq(0) ? '' : `\nЗакупки и работа подпрограмм: ${signed(energyOther.neg())}/с`
        }\nЭффективность: ${(energyEfficiency * 100).toFixed(0)}%${
          shedShare < 1 ? `\nКультуре и фермам достаётся ${(shedShare * 100).toFixed(0)}% нужного` : ''
        }\nМусор: ${formatNumber(
          pollution.wasteAmount,
        )}, экологическая эффективность ${(wasteMultiplier * 100).toFixed(1)}%\nКлик: энергия и экология`}
        onClick={() => openPanel('power')}
      >
        {wastePenalty && (
          <span
            className={`ml-0.5 flex items-center gap-0.5 font-mono text-3xs tabular-nums ${
              wasteMultiplier < 0.9 ? 'text-warning' : 'text-content-faint'
            }`}
          >
            <GameIcon icon="waste" size={11} />
            {(wasteMultiplier * 100).toFixed(0)}%
          </span>
        )}
      </Chip>
      <Chip
        icon="research"
        iconTone="text-info"
        value={formatNumber(currency.researchPoints)}
        delta={signed(rpRate)}
        deltaTone={tone(rpRate)}
        title={`Очки исследований\n+${formatNumber(rpRate)}/с${
          nextTech
            ? `\nДо «${nextTech.name}»: ${formatNumber(currency.researchPoints)} / ${formatNumber(nextTech.cost)}`
            : ''
        }${researchOpen ? '\nКлик: исследования' : ''}`}
        onClick={researchOpen ? () => openPanel('research') : undefined}
        meter={nextTech ? currency.researchPoints.toNumber() / nextTech.cost : undefined}
      />
      {/* Число-герой: производство и что его держит (Scens/19, этап 3.1). Клик — «Цепочки», когда они открыты. */}
      <Chip
        icon="precision_manufacturing"
        iconTone={hero.worst ? 'text-warning' : 'text-success'}
        value={`${formatNumber(hero.value)} ₡/с`}
        title={`Производство станции: стоимость выпуска в секунду по базовым ценам, с учётом энергии.\nПо пику этого числа считается престиж.${
          hero.worst
            ? `\nДержит. ${hero.worst.recommendation}`
            : `\n${hero.calm}`
        }${chainsOpen ? '\nКлик: цепочки' : ''}`}
        onClick={chainsOpen ? () => openPanel('chains') : undefined}
      >
        {hero.worst && (
          // Имя, а не RESOURCE_SHORT: там у большинства ресурсов эмодзи, и «держит: ⚪» не читалось.
          <span className="ml-0.5 max-w-[7rem] truncate font-mono text-3xs text-warning">
            держит: {RESOURCE_LABEL[hero.worst.resource]}
          </span>
        )}
      </Chip>
      {/*
        * Влияние появляется вместе с контрактами (вторая глава), а тратится только с
        * четвёртой: до неё чип не кликается и честно говорит, что валюта копится
        * (Scens/16, §1.3). В первом забеге его нет вовсе — как и того, что его даёт.
        */}
      {(prestigeCount >= 1 || currency.influence.gt(0)) && (
        <Chip
          icon="crown"
          iconTone="text-violet-400"
          value={formatNumber(currency.influence)}
          delta={signed(influenceRate)}
          deltaTone={tone(influenceRate)}
          title={
            politicsOpen
              ? `Влияние\nПриход: +${formatNumber(influenceFlow.income)}/с${
                  influenceFlow.upkeep > 0 ? `\nСодержание политик: −${formatNumber(influenceFlow.upkeep)}/с` : ''
                }${
                  influenceFlow.secondsLeft === null
                    ? ''
                    : `\nХватит на ${formatTimeRemaining(influenceFlow.secondsLeft)}, на нуле политики отключатся`
                }\nКлик: политика`
              : `Влияние\n+${formatNumber(influenceRate)}/с\nКопится: блок управления ещё не восстановлен`
          }
          onClick={politicsOpen ? () => openPanel('politics') : undefined}
        />
      )}
    </>
  );

  // ——— закреплённые ресурсы: значение + скорость ———
  const pinnedChips = pinned.map((key) => {
    const r = resources[key];
    if (!r?.amount || !r.max) return null;
    const rate = r.production ?? D(0);
    // Полный накопитель — норма, а не простой: красное «ПОЛНО» ему не положено (storageAlarm.ts).
    const full = key !== 'energy' && r.max.gt(0) && r.amount.gte(r.max);
    return (
      <Chip
        key={key}
        icon={RESOURCE_SHORT[key]}
        iconTone={full ? 'text-danger' : 'text-content-muted'}
        value={formatNumber(r.amount)}
        delta={full ? 'ПОЛНО' : signed(rate)}
        deltaTone={full ? 'text-danger' : tone(rate)}
        meter={r.max.gt(0) ? r.amount.div(r.max).toNumber() : undefined}
        meterTone={full ? 'bg-danger' : 'bg-info'}
        title={`${RESOURCE_LABEL[key]}\n${formatNumber(r.amount)} / ${formatNumber(
          r.max,
        )}\n${signed(rate)}/с\nКлик: склад`}
        onClick={() => setWarehouseOpen(true)}
      />
    );
  });

  // ——— тревоги: бейджи, а не чипы — у них нет числа, за которым следят ———
  /*
   * До волны: показывается всегда, пока волны нет и она вообще запланирована (у мирной карты
   * nextWaveAt — «через 30 лет», такой отсчёт не показываем). Последняя минута — красным.
   * Клик ведёт в «Бой», только если раздел уже открыт: в первом забеге он приходит шагом
   * про оборону (Scens/19, этап 1.1), а до него бейдж — просто часы.
   */
  const secondsToWave = combat.baseHp.gt(0) && !threat ? Math.ceil((combat.nextWaveAt - now) / 1000) : 0;
  const waveCountdown = secondsToWave > 0 && secondsToWave < 3600 ? secondsToWave : null;
  const combatOpen = isSectionOpen('combat', prestigeCount, scenario);
  const waveLabel = waveCountdown !== null ? formatCountdown(waveCountdown * 1000) : '';
  // Чем кончится следующая волна (bigplan 72): раз в секунду, вместе с отсчётом. До «Боя» — просто часы.
  const upcoming = useMemo(
    () => (waveCountdown !== null && combatOpen ? nextWave(useGameStore.getState()) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- нарочно раз в секунду, как и число-герой
    [now, combatOpen],
  );

  // Забег карты дня: полчаса на счёт, и часы обязаны быть на виду, а не только в разделе (bigplan 71).
  const daily = useGameStore((s) => s.daily);
  const run = dailyRunPhase(daily, now);

  const alarms = (
    <>
      {run.phase === 'running' && (
        <button
          type="button"
          className="hud-alarm flex h-full items-center px-2"
          title="Забег карты дня: сколько осталось до зачёта. Клик: пик, таблица и дорога в основную игру"
          onClick={() => openPanel('daily')}
        >
          <span className="badge badge-info whitespace-nowrap tabular-nums">ЗАБЕГ {formatCountdown(run.leftMs)}</span>
        </button>
      )}
      {waveCountdown !== null && (
        <button
          type="button"
          className="hud-alarm flex h-full items-center px-2"
          title={
            combatOpen
              ? `До следующей волны${upcoming ? `, сила ${formatMultiplier(upcoming.power)}. ${waveVerdict(upcoming)}` : '.'} Клик: раздел «Бой»`
              : 'До следующей волны. Турель или щит — в «Строительстве», когда дойдёте до обороны'
          }
          onClick={combatOpen ? () => openPanel('combat') : undefined}
        >
          <span
            className={`hud-wave whitespace-nowrap ${
              waveCountdown <= 60 ? 'badge badge-danger animate-pulse' : upcoming?.verdict === 'breaks' ? 'badge badge-danger' : 'badge badge-warning'
            }`}
          >
            <GameIcon icon="show_chart" size={14} className="hud-wave-icon" />
            ВОЛНА {waveLabel}
          </span>
        </button>
      )}
      {threat && (
        <button
          type="button"
          className="hud-alarm flex h-full items-center px-2"
          title="Идёт атака — клик: раздел «Бой»"
          onClick={() => openPanel('combat')}
        >
          <span className={threat.cls}>{threat.label}</span>
        </button>
      )}
      {full.length > 0 && (
        <button
          type="button"
          className="hud-alarm flex h-full items-center px-1"
          title={`Некуда складывать: ${full.map((key) => RESOURCE_LABEL[key]).join(', ')} — их выпуск простаивает. Клик: склад`}
          onClick={() => setWarehouseOpen(true)}
        >
          <span className="badge badge-danger">СКЛАД ПОЛОН</span>
        </button>
      )}
    </>
  );

  const warehouseButton = (
    <button
      ref={warehouseButtonRef}
      type="button"
      onClick={() => setWarehouseOpen((v) => !v)}
      title="Склад: все ресурсы и закрепление в этой строке"
      className="hud-tool flex h-full items-center gap-1.5 px-2.5 text-xs font-semibold transition-colors hover:bg-white/[0.06]"
    >
      <GameIcon icon="crate" size={14} className="text-accent" />
      <span className="hidden sm:inline">Склад</span>
    </button>
  );

  const menuAndProfile = (
    <div className="hud-tools flex shrink-0 items-stretch border-l">
      <button
        type="button"
        onClick={() => togglePanel('menu')}
        title="Все разделы игры"
        className="hud-tool flex h-full items-center gap-1.5 px-2.5 text-xs font-semibold transition-colors hover:bg-white/[0.06]"
      >
        <LayoutGrid size={14} className="text-accent" />
        <span className="hidden sm:inline">Меню</span>
      </button>
      <SaveIndicator />
      <button
        type="button"
        onClick={onOpenProfile}
        title="Профиль: статистика, сохранения, настройки"
        className="hud-tool flex h-full items-center px-2 transition-colors hover:bg-white/[0.06]"
      >
        <UserCircle size={15} className="text-info" />
      </button>
    </div>
  );

  const warehouse = (
    <WarehousePopover
      open={warehouseOpen}
      onClose={() => setWarehouseOpen(false)}
      anchorRef={warehouseButtonRef}
      resources={resources}
      buildings={buildings}
      isPinned={isPinned}
      togglePin={togglePin}
      isFull={pinsFull}
      maxPins={maxPins}
    />
  );

  const divider = <div className="hud-divider my-1.5 w-px shrink-0" />;

  /*
   * z-40 — выше правой панели (z-30): всплывающий склад живёт внутри шапки, а значит
   * внутри её контекста наложения. При z-20 его собственный z-50 ничего не решал и
   * панель перекрывала половину склада.
   */
  // Фон и граница шапки — в hud.css (.hud-topbar): стиль интерфейса перекрашивает их без !important.

  if (compact) {
    /*
     * Телефон (Scens/17, §3.10): одна строка на 390px обрезалась на третьем чипе, и что
     * было за ним, игрок не видел никогда. Две строки: валюты с меню — сверху, ресурсы
     * со складом и тревогами — снизу. Каждая строка прокручивается сама по себе.
     */
    return (
      <header className="hud-topbar relative z-40 shrink-0 border-b text-content-secondary">
        <div className="flex h-[32px] items-stretch">
          <div className="no-scrollbar flex min-w-0 flex-1 items-stretch overflow-x-auto">{currencies}</div>
          {menuAndProfile}
        </div>
        <div className="flex h-[28px] items-stretch border-t" style={{ borderColor: 'var(--edge)' }}>
          <div className="no-scrollbar flex min-w-0 flex-1 items-stretch overflow-x-auto">
            {pinnedChips}
            {alarms}
          </div>
          <div className="hud-tools flex shrink-0 items-stretch border-l">
            {warehouseButton}
          </div>
        </div>
        {warehouse}
      </header>
    );
  }

  return (
    <header className="hud-topbar relative z-40 flex h-[34px] shrink-0 items-stretch border-b text-content-secondary">
      {/*
       * Валюты и ресурсы лежат в ОДНОЙ прокручиваемой полосе. Раньше валюты были жёстко
       * прибиты слева, и на узком окне фиксированные чипы выдавливали правый блок за край
       * экрана — вместе с кнопкой «Меню».
       */}
      <div className="hud-chips no-scrollbar flex min-w-0 flex-1 items-stretch overflow-x-auto">
        {currencies}
        {divider}
        {pinnedChips}
      </div>

      {/*
        Тревоги — вне прокручиваемой ленты: на узком окне закреплённые ресурсы уводили отсчёт
        волны за край, и игрок узнавал о ней по взрывам. Дедлайн обязан быть виден всегда.
      */}
      <div className="hud-alarms flex shrink-0 items-stretch">{alarms}</div>

      <div className="hud-tools flex shrink-0 items-stretch border-l">
        {warehouseButton}
      </div>
      {menuAndProfile}
      {warehouse}
    </header>
  );
}
