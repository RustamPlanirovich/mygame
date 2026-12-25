/** ИКАР напоминает о невыданных наградах, и сумма в реплике — та, что придёт (bigplan 71). */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import { STARTER_QUESTS, questReward, readyQuestRewards } from '../constants/quests';
import { isAdviceSettled } from './icarus';
import { ICARUS_LINES } from './lines';

const S = () => useGameStore.getState();
const line = ICARUS_LINES.find((l) => l.id === 'quests_ready')!;
/** Выполнено `n` поручений, наград не забрано; «Поручения» открыты шагом «Исследования». */
const complete = (n: number, open = true) =>
  useGameStore.setState((s) => ({
    quests: { ...s.quests, activeQuests: STARTER_QUESTS.map((q, i) => ({ ...q, isCompleted: i < n })) },
    scenario: { ...s.scenario, completedIds: open ? ['energy', 'mining', 'chains'] : [] },
  }));

beforeEach(() => S().resetGame());

describe('напоминание о «Поручениях»', () => {
  it('звучит, когда ждут две награды, и называет их сумму', () => {
    complete(3);
    expect(line.when(S())).toBe(true);
    const sum = STARTER_QUESTS.slice(0, 3).reduce((total, q) => total + (questReward(q).credits ?? 0), 0);
    expect(readyQuestRewards(S().quests.activeQuests)).toMatchObject({ count: 3, credits: sum });
    const text = line.dynamicText!(S()).replace(/\s/g, ' ');
    expect(text).toContain('лежат 3 награды, вместе 1 800 ₡');

    expect(isAdviceSettled('quests_ready', S())).toBe(false);
    const before = S().currency.credits;
    for (const q of S().quests.activeQuests) if (q.isCompleted) S().claimQuestReward(q.id);
    expect(S().currency.credits.sub(before).toNumber()).toBe(sum);
    expect(line.when(S())).toBe(false);
    // Забраны все — звать больше незачем: кнопка вела в пустой список (bigplan 77).
    expect(isAdviceSettled('quests_ready', S())).toBe(true);
  });

  it('молчит об одной награде и о закрытом разделе', () => {
    complete(1);
    expect(line.when(S())).toBe(false);
    complete(3, false);
    expect(line.when(S())).toBe(false);
  });
});
