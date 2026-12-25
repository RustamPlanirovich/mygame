/**
 * СТРОКА КАТАЛОГА «СТРОИТЕЛЬСТВА» (bigplan 73).
 *
 * Строка целиком была кнопкой «построить»: нажатие «посмотреть, что это» списывало деньги, если на карте
 * была выбрана клетка. Теперь строка раскрывает описание и числа, а строит только её кнопка — «Поставить»
 * на выбранную клетку или «Взять» в руку.
 */
import type Decimal from 'break_eternity.js';
import { Lock } from 'lucide-react';
import type { Building, DepositType, ResourceType } from '../../../core/gameTypes';
import { getBuildingEmoji } from '../../../core/constants/buildingEmoji';
import { depositLabel, resourceLabel } from '../../../core/i18n/label';
import { formatNumber, formatTime } from '../../../core/math/format';
import { ruleText } from '../../../core/math/proximity';
import type { BuildingLock } from '../../../core/systems/buildCatalog';
import { offerText, paceText } from '../../../core/systems/buildingOutput';
import type { Shortage } from '../../../core/systems/placement';
import { stationFuelOffer } from '../../../core/systems/platformFuel';
import { useGameStore } from '../../../features/gameStore';
import { GameIcon, IconText } from '../../ui/icons';
import { PlaceLink } from '../PlaceLink';

/** «250 ₡ · 100 ⚡ · Сталь 40»: чего не хватает — красным. Значки ресурсов без подсказки не узнать, поэтому слова. */
export function PriceLine({
  cost,
  credits,
  shortage,
}: {
  cost: Partial<Record<ResourceType, Decimal>>;
  credits: Decimal;
  shortage: Shortage;
}) {
  // На платформе в шапке — её склад, а платит всё равно база: без её запаса цена читалась как неподъёмная (bigplan 77).
  const baseStock = useGameStore((s) => (s.galaxies.activePlatformId ? s.resources : null));
  const parts = (Object.entries(cost) as Array<[ResourceType, Decimal]>).filter(([, n]) => n.gt(0));
  if (parts.length === 0 && !credits.gt(0)) return <span className="text-accent">бесплатно</span>;
  return (
    <span className="inline-flex flex-wrap gap-x-2 tabular-nums">
      {credits.gt(0) && (
        <span className={`whitespace-nowrap ${shortage.missingCredits?.gt(0) ? 'text-danger' : ''}`}>
          {formatNumber(credits)} ₡
        </span>
      )}
      {parts.map(([res, n]) => (
        <span key={res} className={`whitespace-nowrap ${shortage.missing[res] ? 'text-danger' : ''}`}>
          {res === 'energy' ? `${formatNumber(n)} ⚡` : `${resourceLabel(res)} ${formatNumber(n)}`}
          {baseStock && <span className="text-content-muted"> (на базе {formatNumber(baseStock[res].amount)})</span>}
        </span>
      ))}
    </span>
  );
}

/** Чем открыть здание: ссылкой туда, где это делают. */
function LockLine({ lock }: { lock: BuildingLock }) {
  switch (lock.kind) {
    case 'technology':
      return (
        <>
          нужна:{' '}
          <PlaceLink target={{ to: 'technology', technologyId: lock.technology.id }}>{lock.technology.name}</PlaceLink>{' '}
          <span className="whitespace-nowrap">
            ({formatNumber(lock.technology.cost)} ОИ
            {lock.left > lock.technology.cost && `, с предыдущими ${formatNumber(lock.left)}`})
          </span>
        </>
      );
    case 'blueprint':
      return (
        <>
          нужен чертёж «{lock.blueprint.name}» за {lock.blueprint.cost} QP:{' '}
          <PlaceLink target={{ to: 'prestige', tab: 'blueprints' }}>Чертежи</PlaceLink>
          {lock.then && (
            <>
              {' '}и технология{' '}
              <PlaceLink target={{ to: 'technology', technologyId: lock.then.technology.id }}>{lock.then.technology.name}</PlaceLink>{' '}
              <span className="whitespace-nowrap">({formatNumber(lock.then.left)} ОИ)</span>
            </>
          )}
        </>
      );
    case 'culture':
      return (
        <>
          нужен уровень культуры {lock.level}:{' '}
          <PlaceLink target={{ to: 'section', section: 'culture' }}>Культура</PlaceLink>
        </>
      );
  }
}

export type RowAction = 'place' | 'take' | 'held';
const ACTION_LABEL: Record<RowAction, string> = { place: 'Поставить', take: 'Взять', held: 'Убрать' };

export interface BuildRowProps {
  building: Building;
  /** Сколько таких уже на поле. */
  placed: number;
  /** Бонус или штраф соседей на выбранной клетке, проценты; 0 — молчим. */
  modifier: number;
  cost: Partial<Record<ResourceType, Decimal>>;
  credits: Decimal;
  shortage: Shortage;
  /** Чего не хватает и сколько ждать; '' — хватает. */
  lack: string;
  /** Склад или накопитель меньше цены: здание, которое его увеличит. */
  storage: Building | undefined;
  lock: BuildingLock | null;
  action: RowAction;
  buildSeconds: number;
  deposit: DepositType | null;
  /** Жила выбранной клетки не та: «Поставить» здесь нельзя, и сказать об этом надо сразу. */
  depositMissing: boolean;
  /** Первая строка по ссылке или по жиле — в рамке. */
  framed: boolean;
  open: boolean;
  highlighted: boolean;
  /** Совет Аналитика: за сколько окупится; '' — не советует. */
  advice: string;
  /** На платформе ссылки ведут на базу — их нет. */
  onPlatform: boolean;
  onToggle: (id: string) => void;
  onAction: (id: string, action: RowAction) => void;
  onHover: (id: string | null) => void;
}

function Details({ building: b, placed, buildSeconds, deposit, onPlatform }: BuildRowProps) {
  const inputs = Object.entries(b.consumption ?? {}).map(([res, n]) => `${resourceLabel(res as ResourceType)} ${paceText(n as Decimal)}`);
  if (b.energyConsumption?.gt(0)) inputs.push(`Энергия ${paceText(b.energyConsumption)}`);
  const offer = offerText(b);
  return (
    <div className="space-y-1 px-3 pb-2.5 pl-[34px] text-[12px] leading-snug text-content-secondary">
      <p>
        <IconText>{b.description}</IconText>
      </p>
      {offer && <p>Даёт: {offer}</p>}
      {inputs.length > 0 && <p>Берёт: {inputs.join(' · ')}</p>}
      {deposit && (
        <p>
          Ставится на жилу «{depositLabel(deposit)}»
          {!onPlatform && (
            <>
              : <PlaceLink target={{ to: 'deposit', deposit, buildingId: b.id }}>показать на карте</PlaceLink>
            </>
          )}
        </p>
      )}
      {/* Каждое следующее такое же строится быстрее: срок — у этого, а не у первого. */}
      <p>
        Строится {formatTime(buildSeconds)}
        {placed > 0 && (
          <>
            {' · '}на поле уже {placed}
            {!onPlatform && (
              <>
                : <PlaceLink target={{ to: 'placed', buildingId: b.id }}>показать</PlaceLink>
              </>
            )}
          </>
        )}
      </p>
      {(b.proximityRules ?? []).length > 0 && (
        <ul className="list-disc pl-4 text-content-muted">
          {b.proximityRules!.map((rule, i) => (
            <li key={i}>{ruleText(rule)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Электростанция на платформе: чем живёт и надолго ли хватит бака. */
function StationFuel({ building }: { building: Building }) {
  const platform = useGameStore((s) => s.galaxies.platforms.find((p) => p.id === s.galaxies.activePlatformId));
  const text = stationFuelOffer(building, (r) => platform?.resources[r]?.max);
  return text && <span className="block text-content-secondary">{text}</span>;
}

export function BuildRow(props: BuildRowProps) {
  const { building: b, placed, modifier, cost, credits, shortage, lack, storage, lock, action, deposit, depositMissing } = props;
  const { framed, open, highlighted, advice, onPlatform, onToggle, onAction, onHover } = props;
  const offer = offerText(b);
  const held = action === 'held';
  // Место мало — «не хватает» звало бы ждать того, что не наступит никогда.
  const tooSmall = Object.keys(shortage.tooSmall ?? {})[0] as ResourceType | undefined;

  return (
    <div
      onMouseEnter={() => !lock && onHover(b.id)}
      onMouseLeave={() => onHover(null)}
      className={`border-b border-edge-subtle transition-colors ${
        held ? 'bg-accent/10' : highlighted ? 'bg-info/5' : ''
      } ${framed ? 'ring-2 ring-inset ring-accent' : ''}`}
    >
      <div className="flex items-start gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => onToggle(b.id)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-start gap-2 text-left"
        >
          <GameIcon
            icon={getBuildingEmoji(b.id)}
            size={16}
            className={`mt-0.5 shrink-0 ${held ? 'text-accent' : 'text-content-muted'}`}
          />
          <span className="min-w-0 flex-1 text-[12px] leading-snug">
            <span className={`text-sm font-semibold ${lock ? 'text-content-muted' : 'text-content-primary'}`}>{b.name}</span>
            {placed > 0 && <span className="ml-1.5 tabular-nums text-content-faint">×{placed}</span>}
            {modifier !== 0 && (
              <span
                className={`ml-1.5 whitespace-nowrap font-semibold ${modifier > 0 ? 'text-accent' : 'text-danger'}`}
                title="Соседи выбранной клетки меняют выпуск здания на столько"
              >
                место {modifier > 0 ? '+' : '−'}
                {Math.abs(modifier)} %
              </span>
            )}
            {advice && (
              <span className="badge badge-accent ml-1.5 text-[11px]" title={`Аналитик: из доступных зданий это окупится быстрее всех — за ${advice}`}>
                совет Аналитика
              </span>
            )}
            {!lock && (
              <>
                <span className="block text-info">{offer ?? <IconText>{b.description}</IconText>}</span>
                {onPlatform && <StationFuel building={b} />}
                <span className="block text-content-secondary">
                  <PriceLine cost={cost} credits={credits} shortage={shortage} />
                </span>
              </>
            )}
          </span>
        </button>
        {lock ? (
          <Lock size={14} className="mt-1 shrink-0 text-content-faint" aria-label="Закрыто" />
        ) : (
          <button
            type="button"
            disabled={!held && lack !== ''}
            onClick={() => onAction(b.id, action)}
            className={`btn hud-touch shrink-0 px-2.5 py-1 text-[12px] ${framed && !held ? 'btn-primary' : ''}`}
          >
            {ACTION_LABEL[action]}
          </button>
        )}
      </div>

      {/* Ссылки — вне кнопки-строки: кнопка в кнопке не работает. */}
      {(lock || lack || (depositMissing && deposit)) && (
        <div className="-mt-1 space-y-0.5 px-3 pb-2 pl-[34px] text-[12px] leading-snug text-content-muted">
          {lock ? (
            <p>
              <LockLine lock={lock} />
            </p>
          ) : (
            <>
              {tooSmall ? (
                <p className="text-warning">
                  {tooSmall === 'energy' ? 'Накопитель мал' : `Склад мал для ресурса «${resourceLabel(tooSmall)}»`}: помещается{' '}
                  {formatNumber(shortage.tooSmall![tooSmall]!.cap)}
                  {storage && storage.id !== b.id && (
                    <>
                      {' — нужен '}
                      {onPlatform ? (
                        `«${storage.name}» на базе`
                      ) : (
                        <PlaceLink target={{ to: 'building', buildingId: storage.id }}>«{storage.name}»</PlaceLink>
                      )}
                    </>
                  )}
                </p>
              ) : (
                lack && <p className="text-warning">не хватает: {lack}</p>
              )}
              {depositMissing && deposit && <p>нужна клетка с жилой «{depositLabel(deposit)}»</p>}
            </>
          )}
        </div>
      )}

      {open && <Details {...props} />}
    </div>
  );
}
