/**
 * «ПОЛИТИКА»: влияние двумя строками → что включено → что можно включить (bigplan 73).
 *
 * Шапка, четыре плитки и лента категорий были прибиты к верху, и на телефоне под сам список оставалась треть
 * экрана. Прибиты теперь только две строки про влияние; своей прокрутки у списка нет — листает панель целиком.
 */
import { useMemo, useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { formatNumber } from '../../core/math/format.ts';
import type { Policy, PolicyId } from '../../core/gameTypes';
import { POLICIES, policyObstacles } from '../../core/constants/policies';
import { HANDLED_SPECIAL_EFFECTS } from '../../core/production/policyEffects';
import { policyEffectLines, policyOffHint, policyPriceText, policyStartQuestion, policySwapQuestion } from '../../core/systems/policyCard';
import { POLICY_TABS, policyList, type PolicyRow, type PolicyTab } from '../../core/systems/policyList';
import { askConfirm } from '../../features/confirmStore';
import { formatTimeRemaining } from '../../utils/contractHelpers';
import { secondsUntilBroke } from '../../core/systems/influenceReserve';
import { ActionButton, Fold } from '../ui';
import { IconText } from '../ui/icons';
import { PlaceLink } from './PlaceLink';
import { TechLink } from './TechLink';
import { useInfluenceFlow } from './useInfluenceFlow';

/** Цена, а под ней по нажатию — что политика делает словами и чем рискуете. */
function Details({ policy }: { policy: Policy }) {
  const idle = policy.effects.specialEffect && !HANDLED_SPECIAL_EFFECTS.has(policy.effects.specialEffect);
  return (
    <details className="group mt-1 text-[0.75rem] leading-snug text-content-secondary">
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        {policyPriceText(policy)} <span className="whitespace-nowrap text-info group-open:hidden">подробнее ▾</span>
        <span className="hidden whitespace-nowrap text-info group-open:inline">скрыть ▴</span>
      </summary>
      <div className="mt-1 space-y-1">
        <p>
          <IconText>{policy.description}</IconText>
        </p>
        {policy.risks && policy.risks.length > 0 && <p className="text-warning">Риски: {policy.risks.join(', ')}.</p>}
        {/* Эффект без обработчика в шаге: купить его за влияние нельзя дать молча. */}
        {idle && <p className="text-warning">Особый эффект пока не влияет на игру. Числовые множители работают.</p>}
        <p className="text-content-muted">{policyOffHint(policy)}</p>
      </div>
    </details>
  );
}

export function PoliticsPanel() {
  const politics = useGameStore((s) => s.politics);
  const influence = useGameStore((s) => s.currency.influence.toNumber());
  const technologies = useGameStore((s) => s.research.technologies);
  const activatePolicy = useGameStore((s) => s.activatePolicy);
  const deactivatePolicy = useGameStore((s) => s.deactivatePolicy);
  const [tab, setTab] = useState<PolicyTab>('available');
  /** Включённые, пока открыта вкладка: остаются на своём месте (policyList). */
  const [kept, setKept] = useState<PolicyId[]>([]);
  /** Политика, для которой выбирают, что отключить. */
  const [swapFor, setSwapFor] = useState<PolicyId | null>(null);

  const active = politics.activePolicies.map((id) => POLICIES[id]).filter(Boolean);
  // Приход и содержание — те же, что в тике: по ним же он предупредит и отключит (п. 165).
  const { income, upkeep, secondsLeft } = useInfluenceFlow();
  /** На сколько хватит влияния, если включить ещё и эту политику. `null` — хватит насовсем. */
  const secondsWith = (policy: Policy) =>
    secondsUntilBroke(influence - policy.influenceCost, income, upkeep + policy.influenceUpkeep);

  const { open, later } = useMemo(
    () => policyList(tab, technologies, politics.activePolicies, kept),
    [tab, technologies, politics.activePolicies, kept],
  );
  const availableCount = useMemo(
    () => policyList('available', technologies, politics.activePolicies).open.length,
    [technologies, politics.activePolicies],
  );

  const activate = async (policy: Policy) => {
    // Политика за 200 влияния, которой хватит на секунду, включалась молча (bigplan 71).
    const question = policyStartQuestion({
      policy,
      influence,
      secondsLeft: secondsWith(policy),
      activeCount: politics.activePolicies.length,
    });
    if (question && !(await askConfirm({ ...question, type: 'warning' }))) return;
    activatePolicy(policy.id);
    setKept((ids) => [...ids, policy.id]);
  };

  // Все места заняты: выбор и один вопрос вместо похода наверх, отключения и поисков карточки заново (bigplan 77).
  const swap = async (out: Policy, into: Policy) => {
    const seconds = secondsUntilBroke(influence - into.influenceCost, income, upkeep - out.influenceUpkeep + into.influenceUpkeep);
    if (!(await askConfirm({ ...policySwapQuestion(out, into, seconds), type: 'warning' }))) return;
    const now = useGameStore.getState();
    const rest = now.politics.activePolicies.filter((id) => id !== out.id);
    // Пока окно висело, влияние могло уйти: отключить одну и не включить другую — хуже, чем не менять.
    if (policyObstacles(into.id, now.currency.influence.toNumber(), now.research.technologies, rest, now.politics.maxActivePolicies).length > 0) return;
    deactivatePolicy(out.id);
    activatePolicy(into.id);
    setKept((ids) => [...ids, into.id]);
    setSwapFor(null);
  };

  // Отключить стоило одного касания, а вернуть — сотен влияния: кнопка стоит в каждой строке (bigplan 73).
  const deactivate = async (policy: Policy) => {
    const agreed = await askConfirm({
      title: `Отключить «${policy.name}»?`,
      message: policyOffHint(policy),
      confirmText: 'Отключить',
      type: 'warning',
    });
    if (agreed) deactivatePolicy(policy.id);
  };

  const obstacles = (id: PolicyId) =>
    policyObstacles(id, influence, technologies, politics.activePolicies, politics.maxActivePolicies);

  const card = ({ policy, active: isActive, missing }: PolicyRow) => {
    const reasons = isActive || missing.length > 0 ? [] : obstacles(policy.id);
    const canStart = !isActive && missing.length === 0 && reasons.length === 0;
    const canSwap =
      !isActive &&
      missing.length === 0 &&
      active.length >= politics.maxActivePolicies &&
      active.length > 0 &&
      influence >= policy.influenceCost;
    const lasts = canStart ? secondsWith(policy) : null;
    return (
      <article key={policy.id} className={`rounded border p-2.5 ${isActive ? 'border-accent/50' : 'border-edge'}`}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h4 className="text-sm font-semibold text-content-primary">{policy.name}</h4>
            <ul className="mt-0.5 space-y-0.5 text-[0.75rem] leading-snug">
              {policyEffectLines(policy).map((line) => (
                <li key={line.text} className={line.good ? 'text-accent' : 'text-warning'}>
                  {/* Цвет — не единственный признак: зелёный от янтарного отличают не все (bigplan 77). */}
                  <span aria-hidden="true">{line.good ? '▲' : '▼'} </span>
                  {line.text}
                </li>
              ))}
            </ul>
          </div>
          {isActive ? (
            <ActionButton className="shrink-0" onClick={() => void deactivate(policy)}>
              Отключить
            </ActionButton>
          ) : canStart ? (
            <ActionButton tone="primary" className="shrink-0" onClick={() => void activate(policy)}>
              Включить
            </ActionButton>
          ) : canSwap ? (
            <ActionButton
              className="shrink-0"
              onClick={() => setSwapFor(swapFor === policy.id ? null : policy.id)}
            >
              Заменить…
            </ActionButton>
          ) : null}
        </div>
        <Details policy={policy} />
        {isActive && <p className="mt-0.5 text-[0.75rem] font-semibold text-accent">Включена</p>}
        {missing.length > 0 && (
          <p className="mt-0.5 text-[0.75rem] text-warning">
            {missing.length > 1 ? 'Нужны технологии: ' : 'Нужна технология: '}
            {missing.map((id, i) => (
              <span key={id}>
                {i > 0 && ', '}
                <TechLink id={id} />
              </span>
            ))}
          </p>
        )}
        {canSwap && swapFor === policy.id && (
          <div className="mt-1.5 space-y-1 text-[0.75rem]">
            <p className="text-content-secondary">Вместо какой:</p>
            <div className="flex flex-wrap gap-1.5">
              {active.map((out) => (
                <button key={out.id} type="button" className="btn hud-touch" onClick={() => void swap(out, policy)}>
                  {out.name}
                </button>
              ))}
            </div>
          </div>
        )}
        {(canSwap ? [] : reasons).map((reason) => (          <p key={reason} className="mt-0.5 text-[0.75rem] text-warning">
            {reason}
          </p>
        ))}
        {lasts !== null && (
          <p className="mt-0.5 text-[0.75rem] text-warning">С ней влияния хватит на {formatTimeRemaining(lasts)}</p>
        )}
      </article>
    );
  };

  return (
    <div>
      <div className="sticky top-0 z-10 border-b border-edge bg-surface-1 px-2.5 py-2 text-[0.75rem] leading-snug">
        <p className="text-sm font-semibold text-content-primary">
          Влияние {formatNumber(influence)}{' '}
          <span className="font-mono text-[0.75rem] font-normal tabular-nums">
            <span className="text-accent">+{formatNumber(income)}</span>{' '}
            {upkeep > 0 && <span className="text-danger">−{formatNumber(upkeep)}</span>} в секунду
          </span>
        </p>
        <p className={secondsLeft === null ? 'text-content-muted' : 'text-warning'}>
          {upkeep > 0 &&
            (secondsLeft === null
              ? 'Приход покрывает содержание · '
              : `Хватит на ${formatTimeRemaining(secondsLeft)}, потом отключатся все · `)}
          занято {active.length} из {politics.maxActivePolicies}
        </p>
      </div>

      <div className="space-y-3 p-2.5">
        {income <= 0 && (
          <p className="text-[0.75rem] leading-snug text-content-secondary">
            Влияние дают <PlaceLink target={{ to: 'market', tab: 'contracts' }}>контракты</PlaceLink> и{' '}
            <PlaceLink target={{ to: 'building', buildingId: 'political_center_mk1' }}>Политический Центр</PlaceLink>: пока оно не
            приходит, политики живут только на запасе.
          </p>
        )}

        {active.length > 0 && (
          <ul className="divide-y divide-edge rounded border border-accent/40">
            {active.map((policy) => (
              <li key={policy.id} className="flex min-h-[2.25rem] items-center justify-between gap-2 px-2.5 py-1">
                <span className="min-w-0 truncate text-[0.75rem] font-semibold text-content-primary">{policy.name}</span>
                <span className="flex shrink-0 items-center gap-2 text-[0.75rem]">
                  <span className="font-mono tabular-nums text-danger">−{policy.influenceUpkeep}/с</span>
                  <button
                    type="button"
                    className="btn hud-touch"
                    style={{ minHeight: '1.75rem' }}
                    aria-label={`Отключить «${policy.name}»`}
                    onClick={() => void deactivate(policy)}
                  >
                    Отключить
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}

        {/* На телефоне — одной прокручиваемой строкой: три ряда кнопок по 44 px отнимали у списка первую карточку. */}
        <div className="flex gap-1.5 max-md:overflow-x-auto md:flex-wrap" role="tablist" aria-label="Какие политики показать">
          {POLICY_TABS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => {
                setTab(id);
                setKept([]);
                setSwapFor(null);
              }}
              className={`shrink-0 whitespace-nowrap rounded border px-2 py-1 text-[0.75rem] font-semibold ${
                tab === id ? 'border-accent text-accent' : 'border-edge text-content-secondary hover:text-content-primary'
              }`}
            >
              {label}
              {id === 'available' && ` ${availableCount}`}
            </button>
          ))}
        </div>

        <div className="space-y-2">
          {open.map(card)}
          {open.length === 0 && (
            <p className="text-[0.75rem] text-content-muted">
              {tab === 'available' ? 'Всё, что можно включить, уже включено.' : 'Здесь пока всё закрыто технологиями.'}
            </p>
          )}
        </div>
        {later.length > 0 && (
          <Fold title="Откроются позже" note={String(later.length)}>
            <div className="space-y-2">{later.map(card)}</div>
          </Fold>
        )}
      </div>
    </div>
  );
}
