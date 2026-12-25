/**
 * СТРОКА КАТАЛОГА «СТРОИТЕЛЬСТВА» (bigplan 73).
 *
 * Строка целиком была кнопкой «построить»: нажатие «посмотреть, что это» списывало деньги, если на карте
 * была выбрана клетка. Теперь строка раскрывает описание и числа, а строит только её кнопка — «Поставить»
 * на выбранную клетку или «Взять» в руку.
 */
import { memo } from 'react';
import type Decimal from 'break_eternity.js';
import { Lock } from 'lucide-react';
import type { Building, ResourceType } from '../../../core/gameTypes';
import { getBuildingEmoji } from '../../../core/constants/buildingEmoji';
import { depositLabel, resourceLabel } from '../../../core/i18n/label';
import { formatNumber, formatPrice, formatTime } from '../../../core/math/format';
import { ruleText } from '../../../core/math/proximity';
import type { BuildingLock } from '../../../core/systems/buildCatalog';
import { offerText, paceText } from '../../../core/systems/buildingOutput';
import { noVeinText, type VeinPlace } from '../../../core/systems/freeVeins';
import type { Shortage } from '../../../core/systems/placement';
import { stationFuelOffer } from '../../../core/systems/platformFuel';
import { canOpenSection } from '../../../core/systems/sectionAccess';
import { isTradeable } from '../../../core/systems/spotMarket';
import { useGameStore } from '../../../features/gameStore';
import { GameIcon, IconText } from '../../ui/icons';
import { PlaceLink } from '../PlaceLink';
import { LackNote, LackSources } from './LackNote';
import { useShortage, type Cost } from './useShortage';

/** «250 ₡ · 100 ⚡ · Сталь 40»: чего не хватает — красным. Значки ресурсов без подсказки не узнать, поэтому слова. */
export function PriceLine({
  cost,
  credits,
  shortage,
}: {
  cost: Cost;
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
          {formatPrice(credits)} ₡
        </span>
      )}
      {parts.map(([res, n]) => (
        <span key={res} className={`whitespace-nowrap ${shortage.missing[res] ? 'text-danger' : ''}`}>
          <IconText>{res === 'energy' ? `${formatPrice(n)} ⚡` : `${resourceLabel(res)} ${formatPrice(n)}`}</IconText>
          {baseStock && <span className="text-content-muted"> (на базе {formatNumber(baseStock[res].amount)})</span>}
        </span>
      ))}
    </span>
  );
}

/** Чем открыть здание: ссылкой туда, где это делают. */
export function LockLine({ lock }: { lock: BuildingLock }) {
  // Очки копили, а о том, что их уже хватает, строка молчала (bigplan 77).
  const enough = useGameStore((s) => lock.kind === 'technology' && s.currency.researchPoints.gte(lock.left));
  switch (lock.kind) {
    case 'technology':
      return enough ? (
        <span className="text-accent">
          очков хватает — изучить{' '}
          <PlaceLink target={{ to: 'technology', technologyId: lock.technology.id }}>«{lock.technology.name}»</PlaceLink>
        </span>
      ) : (
        <>
          нужна:{' '}
          <PlaceLink target={{ to: 'technology', technologyId: lock.technology.id }}>{lock.technology.name}</PlaceLink>{' '}
          <span className="whitespace-nowrap">
            ({formatPrice(lock.technology.cost)} ОИ
            {lock.left > lock.technology.cost && `, с предыдущими ${formatPrice(lock.left)}`})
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
  cost: Cost;
  credits: Decimal;
  lock: BuildingLock | null;
  action: RowAction;
  buildSeconds: number;
  /** Жила добытчика и сколько таких свободно; null — ставится где угодно. */
  vein: VeinPlace | null;
  /** Жила выбранной клетки не та: «Поставить» здесь нельзя, и сказать об этом надо сразу. */
  depositMissing: boolean;
  /** Что здание приносит по ценам рынка и за сколько вернёт цену; '' — рынка ещё нет или выпуск не продать. */
  income: string;
  payback: string;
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

function Details({ building: b, placed, buildSeconds, vein, onPlatform, payback, lock, cost, credits, short }: BuildRowProps & { short: boolean }) {
  const inputs = Object.entries(b.consumption ?? {}).map(([res, n]) => `${resourceLabel(res as ResourceType)} ${paceText(n as Decimal)}`);
  if (b.energyConsumption?.gt(0)) inputs.push(`Энергия ${paceText(b.energyConsumption)}`);
  const offer = offerText(b);
  return (
    <div className="space-y-1 px-3 pb-2.5 pl-9 text-[12px] leading-snug text-content-secondary">
      <p>
        <IconText>{b.description}</IconText>
      </p>
      {offer && <p>Даёт: {offer}</p>}
      {inputs.length > 0 && <p>Берёт: {inputs.join(' · ')}</p>}
      {payback && <p>{payback}</p>}
      {/* Сколько свободно, строка уже сказала; закрытому добытчику жилу называем здесь. */}
      {vein && lock && <p>Ставится на жилу «{depositLabel(vein.deposit)}»</p>}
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
      {short && <LackSources cost={cost} credits={credits} />}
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

/** Есть ли куда ставить добытчик — до «Взять», а не после обхода всей карты (bigplan 77). */
function VeinLine({ vein, buildingId, onPlatform }: { vein: VeinPlace; buildingId: string; onPlatform: boolean }) {
  const marketOpen = useGameStore((s) => canOpenSection(s, 'market'));
  const none = noVeinText(vein, onPlatform ? 'platform' : 'base');
  if (!none) {
    return (
      <p>
        свободных жил: <span className="tabular-nums">{vein.free}</span>
        {!onPlatform && (
          <>
            {' · '}
            <PlaceLink target={{ to: 'deposit', deposit: vein.deposit, buildingId }}>показать</PlaceLink>
          </>
        )}
      </p>
    );
  }
  return (
    <p className="text-warning">
      {none}
      {/* Купленное ложится на склад базы: платформе вместо шахты это не поможет. */}
      {marketOpen && !onPlatform && isTradeable(vein.deposit) && (
        <>
          {' · '}
          <PlaceLink target={{ to: 'market', tab: 'spot', good: vein.deposit }}>купить: {resourceLabel(vein.deposit)}</PlaceLink>
        </>
      )}
    </p>
  );
}

const PAID: Shortage = { missing: {} };

/** Строк до сотни: перерисовывается та, у которой что-то изменилось, а не весь список пять раз в секунду (bigplan 77). */
export const BuildRow = memo(function BuildRow(props: BuildRowProps) {
  const { building: b, placed, modifier, cost, credits, lock, action, vein, depositMissing, income } = props;
  const { framed, open, highlighted, advice, onPlatform, onToggle, onAction, onHover } = props;
  const offer = offerText(b);
  const held = action === 'held';
  const shortage = useShortage(cost, credits);
  // «Сюда вообще нельзя» — раньше, чем «не хватает»: копить сталь на шахту, которой негде встать, незачем.
  const nowhere = vein !== null && vein.state !== 'free';
  const short = shortage !== null && !nowhere && !lock;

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
            <span className={`text-sm font-semibold ${lock || nowhere ? 'text-content-muted' : 'text-content-primary'}`}>{b.name}</span>
            {placed > 0 && <span className="ml-1.5 tabular-nums text-content-faint">×{placed}</span>}
            {modifier !== 0 && (
              <span
                className={`ml-1.5 whitespace-nowrap font-semibold ${modifier > 0 ? 'text-accent' : 'text-danger'}`}
                title="Соседи выбранной клетки меняют выпуск здания на столько"
              >
                место {modifier > 0 ? '+' : '−'}
                {Math.abs(modifier)}%
              </span>
            )}
            {advice && (
              <span className="badge badge-accent ml-1.5 text-[11px]" title={`Аналитик: из доступных зданий это окупится быстрее всех — за ${advice}`}>
                совет Аналитика
              </span>
            )}
            {!lock && (
              <>
                <span className="block text-info">
                  {offer ?? <IconText>{b.description}</IconText>}
                  {income && <span className="whitespace-nowrap text-content-muted"> · {income}</span>}
                </span>
                {onPlatform && <StationFuel building={b} />}
                <span className="block text-content-secondary">
                  <PriceLine cost={cost} credits={credits} shortage={shortage ?? PAID} />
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
            disabled={!held && (short || nowhere)}
            onClick={() => onAction(b.id, action)}
            className={`btn hud-touch shrink-0 px-2.5 py-1 text-[12px] ${framed && !held ? 'btn-primary' : ''}`}
          >
            {ACTION_LABEL[action]}
          </button>
        )}
      </div>

      {/* Ссылки — вне кнопки-строки: кнопка в кнопке не работает. */}
      {(lock || short || vein) && (
        <div className="-mt-1 space-y-0.5 px-3 pb-2 pl-9 text-[12px] leading-snug text-content-muted">
          {lock && (
            <p>
              <LockLine lock={lock} />
            </p>
          )}
          {/* Закрытому добытчику — только плохая новость: технологию иначе изучали бы ради жилы, которой здесь нет. */}
          {vein && (!lock || vein.state === 'absent') && (
            <VeinLine vein={vein} buildingId={b.id} onPlatform={onPlatform} />
          )}
          {vein && depositMissing && !nowhere && !lock && <p>на выбранной клетке нет жилы «{depositLabel(vein.deposit)}»</p>}
          {/* Раскрытая строка расписывает то же подробнее, со всеми дорогами. */}
          {short && <LackNote cost={cost} credits={credits} buildingId={b.id} onPlatform={onPlatform} offers={!open || onPlatform} />}
        </div>
      )}

      {open && <Details {...props} short={short && !onPlatform} />}
    </div>
  );
});
