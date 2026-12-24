/**
 * «КОНЦОВКИ» (bigplan 73): условия со счётом и ссылками, награда — кнопкой здесь же.
 *
 * Раньше список стоял под четырьмя мегаструктурами — четыре экрана прокрутки, — а награду отсюда посылали
 * искать в «Престиж». Условия собирает constants/megastructures.ts: те же проверяет и действие.
 */
import { useGameStore } from '../../../features/gameStore';
import {
  GAME_ENDINGS,
  achievedEndingIds,
  checkEndingRequirements,
  endingCheckStateFrom,
  endingConditions,
  isConditionMet,
} from '../../../core/constants/megastructures';
import { canBuyPrestigeUpgrade, endingRewardUpgrade, qpPerEnding } from '../../../core/constants/prestige';
import type { EndingId } from '../../../core/gameTypes';
import { ActionButton, Meter } from '../../ui';
import { GameIcon, IconText } from '../../ui/icons';
import { PlaceLink } from '../PlaceLink';

export function EndingsTab() {
  const state = useGameStore.getState();
  const collected = achievedEndingIds(state);
  // Ради чего сюда пришли — первым: неполученная награда, потом то, что уже можно завершить.
  const rank = (id: EndingId): number => {
    const reward = endingRewardUpgrade(id);
    if (reward && canBuyPrestigeUpgrade(reward.id, state.prestige, collected).canBuy) return 0;
    if (state.endgame.endings[id]?.unlocked) return 3;
    return checkEndingRequirements(id, endingCheckStateFrom(state)).met ? 1 : 2;
  };
  const ids = (Object.keys(GAME_ENDINGS) as EndingId[]).sort((a, b) => rank(a) - rank(b));

  return (
    <div className="space-y-3">
      <p className="text-[0.75rem] leading-snug text-content-secondary">
        Концовка не завершает игру. Каждая даёт свою награду и {qpPerEnding()} QP при следующем престиже; разные
        собираются в разных забегах. Вознесение сжигает и концовки, и их награды.
      </p>
      {ids.map((id) => (
        <EndingCard key={id} id={id} />
      ))}
    </div>
  );
}

function EndingCard({ id }: { id: EndingId }) {
  const achieveEnding = useGameStore((s) => s.achieveEnding);
  const claim = useGameStore((s) => s.buyPrestigeUpgrade);
  const state = useGameStore.getState();
  const ending = GAME_ENDINGS[id];
  const check = endingCheckStateFrom(state);
  const { met, progress } = checkEndingRequirements(id, check);
  const achieved = Boolean(state.endgame.endings[id]?.unlocked);
  const collected = achievedEndingIds(state);
  // Собрана в одном из прошлых забегов этого цикла: награда уже доступна, повтор даст ещё QP.
  const collectedBefore = !achieved && collected.includes(id);
  const reward = endingRewardUpgrade(id);
  const claimed = Boolean(reward && state.prestige.upgrades[reward.id]);
  const canClaim = Boolean(reward && canBuyPrestigeUpgrade(reward.id, state.prestige, collected).canBuy);

  return (
    <article className={`space-y-2 rounded border p-2.5 text-[0.75rem] leading-snug ${achieved ? 'border-accent/50' : met ? 'border-warning/60' : 'border-edge'}`}>
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-content-primary">{ending.name}</h3>
        <span className={`shrink-0 font-semibold tabular-nums ${achieved ? 'text-accent' : 'text-content-secondary'}`}>
          {achieved ? 'Достигнута' : `${progress} %`}
        </span>
      </header>
      {!achieved && <Meter value={progress} max={100} tone={met ? 'warning' : 'info'} />}

      {!achieved && (
        <ul className="space-y-1">
          {endingConditions(id, check)
            .flat()
            // Политика мешает не всегда: пока она выключена, строка только загадывала бы загадку.
            .filter((condition) => !condition.blocker || !isConditionMet(condition))
            .map((condition) => {
              const done = isConditionMet(condition);
              return (
                <li key={condition.text} className="flex gap-1.5">
                  <GameIcon icon={done ? 'check_circle' : 'node'} size={done ? 14 : 10} className={`mt-0.5 shrink-0 ${done ? 'text-accent' : 'text-content-muted'}`} />
                  <span className="min-w-0 flex-1 text-content-secondary">
                    {done ? condition.text : <PlaceLink target={condition.target}>{condition.text}</PlaceLink>}
                    {condition.note && !done && <span className="text-content-muted"> — {condition.note}</span>}
                  </span>
                  {condition.need > 1 && (
                    <span className="shrink-0 tabular-nums text-content-primary">
                      {condition.have} из {condition.need}
                    </span>
                  )}
                </li>
              );
            })}
        </ul>
      )}

      {reward && (
        <div className="flex items-start justify-between gap-2">
          {/* Награда видна и ДО достижения (AGENT_SCENARIO_IMPLEMENTATION, §7.2). */}
          <p className="min-w-0 text-content-primary">
            Награда — «{reward.name}»: <IconText>{reward.description}</IconText>
            {claimed && <span className="text-accent"> · получена</span>}
          </p>
          {canClaim && (
            <ActionButton tone="primary" className="shrink-0" onClick={() => claim(reward.id)}>
              Забрать
            </ActionButton>
          )}
        </div>
      )}
      {collectedBefore && <p className="text-accent">Уже собрана в прошлом забеге: повтор даст ещё {qpPerEnding()} QP.</p>}

      {/* Достигнутую второй раз не достичь: кнопка звала нажать себя снова и снова (bigplan 71). */}
      {met && !achieved && (
        <ActionButton tone="primary" block onClick={() => achieveEnding(id)}>
          Завершить: «{ending.name}»
        </ActionButton>
      )}

      {/* Сцена концовки — голос ИКАРа, только после того, как она достигнута (Scens/16, §6). */}
      {achieved && ending.epilogue ? (
        <p className="border-l-2 border-info/50 pl-2 italic text-content-secondary">
          <IconText>{ending.epilogue}</IconText>
        </p>
      ) : (
        <p className="text-content-muted">
          <IconText>{ending.description}</IconText>
        </p>
      )}
    </article>
  );
}
