/**
 * «ЕЖЕДНЕВНЫЕ НАГРАДЫ» (bigplan 73): что забрать сейчас → что и когда следующее → вся неделя.
 *
 * Контейнер ждал под календарём, ниже края экрана, а хранится их не больше двух: третий не приходит, пока лежат первые.
 */
import type { ReactNode } from 'react';
import { useGameStore } from '../../features/gameStore';
import { D, formatNumber } from '../../core/math/format';
import { rewardLabel, wholeNumber } from '../../core/i18n/rewardLabel';
import { plural } from '../../core/i18n/plural';
import { describeOverflow, settleResourceReward } from '../../core/systems/rewardGrant';
import type { DailyReward } from '../../core/gameTypes';
import { roughTime } from '../../core/i18n/roughTime';
import {
  canClaimDailyReward,
  formatTimeUntilNext,
  getTimeUntilNextContainer,
  sumRewards,
  untilNextDay,
} from '../../utils/dailyRewardsHelpers';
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

function ReadyRow({
  title,
  rewards,
  quiet,
  onClaim,
}: {
  title: string;
  rewards: DailyReward['rewards'];
  /** Рядом стоит «Забрать всё» — главная кнопка она. */
  quiet: boolean;
  onClaim: () => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-md border border-edge bg-surface-3 px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-content-primary">{title}</div>
        <p className="text-xs text-content-secondary">{rewardLabel(rewards)}</p>
        <OverflowHint resources={rewards.resources} />
      </div>
      <button type="button" className={`btn ${quiet ? '' : 'btn-primary'} hud-touch shrink-0`} onClick={onClaim} aria-label={`Забрать: ${title}`}>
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
  const claimAllRewards = useGameStore((s) => s.claimAllRewards);
  const now = useNowTicker(1000);

  const { currentDay, currentStreak, longestStreak, rewards } = dailyLogin;
  const today = canClaimDailyReward(dailyLogin, currentDay) ? rewards.find((r) => r.day === currentDay) : undefined;
  const containers = supply.containers.filter((c) => !c.collected);
  const full = containers.length >= supply.maxStoredContainers;
  const next = rewards.find((r) => r.day === (currentDay % rewards.length) + 1);
  const ready = [...(today ? [today] : []), ...containers].map((r) => r.rewards);
  const all = sumRewards(ready);
  const several = ready.length > 1;
  // День сменяется по Гринвичу: «завтра» в три часа ночи оказывалось сегодня в семь утра (bigplan 77).
  const newDayClock = new Date(now + untilNextDay(now)).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="space-y-4 p-3">
      <section className="space-y-1.5">
        <Heading>Можно забрать сейчас</Heading>
        {several && (
          <button type="button" className="btn btn-primary btn-block hud-touch" onClick={claimAllRewards}>
            Забрать всё · {rewardLabel({ ...all, resources: undefined })}
          </button>
        )}
        {today && (
          <ReadyRow title={`Награда за день ${currentDay}`} rewards={today.rewards} quiet={several} onClaim={() => claimDailyReward(currentDay)} />
        )}
        {containers.map((container) => (
          <ReadyRow
            key={container.id}
            title={container.name}
            rewards={container.rewards}
            quiet={several}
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
        {next && (
          <p className="text-content-secondary">
            День {next.day} — через <span className="tabular-nums text-content-primary">{roughTime(untilNextDay(now) / 1000)}</span>:{' '}
            <span className="text-content-primary">{rewardLabel(next.rewards)}</span>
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
              } ${reward.claimed || reward.day < currentDay ? 'opacity-60' : ''}`}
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
              {/* Влияние и ресурсы были только в подсказке при наведении — на телефоне их не увидеть. */}
              <div className="text-2xs text-content-muted">
                {!reward.claimed && reward.day < currentDay
                  ? 'пропущен'
                  : [
                      reward.rewards.influence && `+${wholeNumber(reward.rewards.influence)} влияния`,
                      Object.keys(reward.rewards.resources ?? {}).length > 0 && '+ ресурсы',
                    ]
                      .filter(Boolean)
                      .join(' ')}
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
          Новый день начинается в {newDayClock}. Не забрали до этого — награда дня сгорает.
        </p>
        <p className="text-xs text-content-muted">
          Вы заходите {daysText(currentStreak)} подряд
          {longestStreak > currentStreak && `, лучшее — ${daysText(longestStreak)}`}. Не зайдёте двое суток — неделя начнётся
          заново.
        </p>
      </section>
    </div>
  );
}
