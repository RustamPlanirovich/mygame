/**
 * «ЕЖЕДНЕВНЫЕ НАГРАДЫ» (bigplan 73): что забрать сейчас → что и когда следующее → вся неделя.
 *
 * Контейнер ждал под календарём, ниже края экрана, а хранится их не больше двух: третий не приходит, пока лежат первые.
 */
import type { ReactNode } from 'react';
import { useGameStore } from '../../features/gameStore';
import { D, formatNumber } from '../../core/math/format';
import { rewardLabel } from '../../core/i18n/rewardLabel';
import { plural } from '../../core/i18n/plural';
import { describeOverflow, settleResourceReward } from '../../core/systems/rewardGrant';
import type { DailyReward } from '../../core/gameTypes';
import { canClaimDailyReward, formatTimeUntilNext, getTimeUntilNextContainer } from '../../utils/dailyRewardsHelpers';
import { useNowTicker } from '../../hooks/useNowTicker';
import { GameIcon } from '../ui/icons';

const daysText = (n: number) => `${n} ${plural(n, 'день', 'дня', 'дней')}`;

/**
 * Предупреждение ДО сбора: что не поместится на склад и сколько за это дадут (аудит 12.2026,
 * п. 138). Подписка отдаёт готовую строку — перерисовка только когда меняется текст, а не
 * двадцать раз в секунду вместе с запасами.
 */
function OverflowHint({ resources }: { resources: DailyReward['rewards']['resources'] }) {
  const text = useGameStore((s) =>
    describeOverflow(
      settleResourceReward(resources, (r) => ({
        held: D(s.grid.buffers.base?.[r] ?? 0),
        cap: s.resources[r].max,
      })),
      true,
    ),
  );
  return text ? <p className="text-xs text-warning">{text}</p> : null;
}

function ReadyRow({ title, rewards, onClaim }: { title: string; rewards: DailyReward['rewards']; onClaim: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-md border border-edge bg-surface-3 px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-content-primary">{title}</div>
        <p className="text-xs text-content-secondary">{rewardLabel(rewards)}</p>
        <OverflowHint resources={rewards.resources} />
      </div>
      <button type="button" className="btn btn-primary hud-touch shrink-0" onClick={onClaim} aria-label={`Забрать: ${title}`}>
        Забрать
      </button>
    </div>
  );
}

const Heading = ({ children }: { children: ReactNode }) => (
  <h3 className="text-sm font-semibold text-content-primary">{children}</h3>
);

export function DailyRewardsPanel() {
  const dailyLogin = useGameStore((s) => s.retention.dailyLogin);
  const supply = useGameStore((s) => s.retention.timeBasedRewards);
  const claimDailyReward = useGameStore((s) => s.claimDailyReward);
  const collectTimeBasedReward = useGameStore((s) => s.collectTimeBasedReward);
  const now = useNowTicker(1000);

  const { currentDay, currentStreak, longestStreak, rewards } = dailyLogin;
  const today = canClaimDailyReward(dailyLogin, currentDay) ? rewards.find((r) => r.day === currentDay) : undefined;
  const containers = supply.containers.filter((c) => !c.collected);
  const full = containers.length >= supply.maxStoredContainers;
  const tomorrow = rewards.find((r) => r.day === (currentDay % rewards.length) + 1);

  return (
    <div className="space-y-4 p-3">
      <section className="space-y-1.5">
        <Heading>Можно забрать сейчас</Heading>
        {today && (
          <ReadyRow title={`Награда за день ${currentDay}`} rewards={today.rewards} onClaim={() => claimDailyReward(currentDay)} />
        )}
        {containers.map((container) => (
          <ReadyRow
            key={container.id}
            title={container.name}
            rewards={container.rewards}
            onClaim={() => collectTimeBasedReward(container.id)}
          />
        ))}
        {!today && containers.length === 0 && <p className="text-xs text-content-muted">Всё забрано.</p>}
        {full && (
          <p className="text-xs text-warning">
            Больше {supply.maxStoredContainers} контейнеров не хранится: пока лежат эти, новые не приходят.
          </p>
        )}
      </section>

      <section className="space-y-1 text-sm">
        <Heading>Следующее</Heading>
        {!full && (
          <p className="text-content-secondary">
            Контейнер снабжения — через{' '}
            <span className="tabular-nums text-content-primary">{formatTimeUntilNext(getTimeUntilNextContainer(supply, now))}</span>
          </p>
        )}
        {tomorrow && (
          <p className="text-content-secondary">
            Завтра, день {tomorrow.day}: <span className="text-content-primary">{rewardLabel(tomorrow.rewards)}</span>
          </p>
        )}
      </section>

      <section className="space-y-1.5">
        <Heading>Неделя</Heading>
        {/* Семь колонок в панель не помещаются: размер награды — главное в календаре — обрезался до «20.0…». */}
        <ol className="grid grid-cols-4 gap-1.5">
          {rewards.map((reward) => (
            <li
              key={reward.day}
              aria-current={reward.day === currentDay ? 'date' : undefined}
              title={rewardLabel(reward.rewards)}
              className={`rounded border px-1 py-1.5 text-center ${
                reward.day === currentDay ? 'border-accent bg-surface-3' : 'border-edge'
              } ${reward.claimed ? 'opacity-60' : ''}`}
            >
              <div className="flex items-center justify-center gap-1 text-xs text-content-secondary">
                День {reward.day}
                {reward.claimed && (
                  <span className="text-success" title="Забрано">
                    <GameIcon icon="check" size={12} />
                  </span>
                )}
              </div>
              <div className="whitespace-nowrap text-xs tabular-nums text-content-primary">
                {formatNumber(reward.rewards.credits ?? D(0))} ₡
              </div>
            </li>
          ))}
        </ol>
        {/* В клетку помещаются только кредиты; остальное лежало в подсказке по наведению (bigplan 77). */}
        {rewards
          .filter((reward) => !reward.claimed && Object.keys(reward.rewards).some((key) => key !== 'credits'))
          .map((reward) => (
            <p key={reward.day} className="text-xs text-content-secondary">
              День {reward.day}: <span className="text-content-primary">{rewardLabel(reward.rewards)}</span>
            </p>
          ))}
        <p className="text-xs text-content-muted">
          Вы заходите {daysText(currentStreak)} подряд
          {longestStreak > currentStreak && `, лучшее — ${daysText(longestStreak)}`}. Пропустите день — неделя начнётся
          заново.
        </p>
      </section>
    </div>
  );
}
