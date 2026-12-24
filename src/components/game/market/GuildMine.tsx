/**
 * «Моя гильдия»: казна → взнос → усиления → чат → участники → выход (bigplan 73).
 *
 * Чужая закрытая гильдия, стоявшая здесь первой, — в «Найти».
 */
import { useEffect, useState } from 'react';
import { useGameStore } from '../../../features/gameStore';
import { useMarketStore } from '../../../features/marketStore';
import { openGlobalMarket } from '../../../features/marketNavigation';
import { askConfirm } from '../../../features/confirmStore';
import { amountInText } from '../../../features/marketEscrow';
import { formatPoints } from '../../../core/systems/confirmTexts';
import { currentChapter, selectChapterPrestige } from '../../../core/constants/chapters';
import type { GuildBonus, TradeGuildDTO } from '../../../core/gameTypes.market';
import { formatVolume } from '../../../utils/marketApi';
import * as guildApi from '../../../utils/guildApi';
import { IconText } from '../../ui/icons';
import { Alert } from '../../ui';
import { GuildMembers, GuildRoleLabel } from './GuildMembers';
import { GuildTreasury } from './GuildTreasury';
import { checkDeposit, depositQuestion, exactCredits, freeVaultCredits, leaveMessage } from './guildTexts';

const BONUS_TEXT: Record<GuildBonus, string> = {
  trade_fee_reduction: 'комиссия биржи 1.5% вместо 2%',
  priority_orders: 'ваши заявки исполняются первыми',
  bulk_discount: 'скидка на большие объёмы',
  extended_order_time: 'заявки живут 48 ч вместо 24',
};

const CARD = 'rounded-md border border-edge bg-surface-3 p-3';

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="truncate text-sm font-semibold tabular-nums text-content-primary">{value}</div>
      <div className="text-xs text-content-muted">{label}</div>
    </div>
  );
}

export function GuildMine({ guild }: { guild: TradeGuildDTO }) {
  const fetchMyGuild = useMarketStore((s) => s.fetchMyGuild);
  const fetchVault = useMarketStore((s) => s.fetchVault);
  const refreshMyGuild = useMarketStore((s) => s.refreshMyGuild);
  const vaultCredits = useMarketStore((s) => s.vaultCredits);
  const vaultLoadedAt = useMarketStore((s) => s.vaultLoadedAt);

  const [amountText, setAmountText] = useState('');
  const [depositDone, setDepositDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => {
      // Об усилении гильдия узнаёт событием, а о чужом взносе и новом участнике — только так.
      void refreshMyGuild();
      // Сделка могла пополнить сейф: по старому остатку форма взноса отказала бы зря.
      void fetchVault();
    }, 30_000);
    return () => clearInterval(timer);
  }, [refreshMyGuild, fetchVault]);

  const vaultFree = freeVaultCredits(vaultCredits, vaultLoadedAt);
  const deposit = checkDeposit(amountText, vaultFree);

  /** Одно действие за раз; отказ показываем словами, а не кодом сервера. */
  const act = async (action: Promise<guildApi.GuildActionResult>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const result = await action;
    setBusy(false);
    if (!result.ok) setError(result.error ?? null);
    return result.ok;
  };

  const forgetGuild = () => useMarketStore.setState({ myGuild: null, guildChat: [] });

  const handleDeposit = async () => {
    if (!deposit.amount) return;
    const amount = deposit.amount;
    setDepositDone(null);
    // Вопрос — всегда: вернуть взнос нельзя, а уходил он с одного нажатия (bigplan 73).
    if (!(await askConfirm(depositQuestion(amount, guild.name)))) return;
    if (await act(guildApi.depositToTreasury(guild.id, amount))) {
      setAmountText('');
      setDepositDone(`Внесено в казну: ${exactCredits(amount)} ₡.`);
      void fetchMyGuild();
      // Взнос списан из сейфа — его остаток на «Рынке» устарел.
      void fetchVault();
    }
  };

  const handleLeave = async () => {
    const agreed = await askConfirm({
      title: `Покинуть гильдию «${guild.name}»?`,
      message: leaveMessage(guild.boosts, guild.boosts?.serverNow ?? 0),
      confirmText: 'Покинуть',
      type: 'warning',
    });
    if (agreed && (await act(guildApi.leaveGuild(guild.id)))) forgetGuild();
  };

  return (
    <div className="space-y-3">
      {error && (
        <Alert tone="danger" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      )}

      <section className={`${CARD} space-y-3`}>
        <div>
          <h3 className="break-words text-base font-semibold text-content-primary">
            {guild.name} <span className="text-content-muted">[{guild.tag}]</span>
          </h3>
          <p className="text-xs text-content-muted">
            Уровень {guild.level} · вы: <GuildRoleLabel role={guild.myRole ?? 'member'} />
          </p>
        </div>
        <div className="flex gap-3">
          <Figure label="в казне" value={`${formatVolume(guild.treasury)} ₡`} />
          <Figure
            label="опыт"
            value={
              formatPoints(Number(guild.experience)) +
              (guild.experienceForNextLevel ? ` / ${formatPoints(Number(guild.experienceForNextLevel))}` : '')
            }
          />
          <Figure label="внесли вы" value={`${formatVolume(guild.myContribution || '0')} ₡`} />
        </div>
        {guild.bonuses.length > 0 && (
          <p className="text-xs text-content-secondary">
            Бонусы гильдии: {guild.bonuses.map((bonus) => BONUS_TEXT[bonus]).filter(Boolean).join(', ')}.
          </p>
        )}

        {/* Остаток сейфа — над полем: сколько можно внести, раньше узнавали из отказа. */}
        <div className="space-y-1 border-t border-edge pt-2">
          <p className="text-xs text-content-muted">
            В сейфе биржи: {vaultFree === null ? '…' : `${amountInText(vaultFree)} ₡`} ·{' '}
            <button type="button" className="place-link" onClick={() => openGlobalMarket({ tab: 'vault' })}>
              Пополнить ▸
            </button>
          </p>
          <div className="flex gap-2">
            <input
              inputMode="decimal"
              value={amountText}
              onChange={(e) => {
                setAmountText(e.target.value);
                setDepositDone(null);
              }}
              placeholder="Сумма, ₡"
              aria-label="Сумма взноса в казну"
              className="hud-touch min-w-0 flex-1 px-3 py-1.5 text-sm"
            />
            <button
              type="button"
              className="btn btn-primary hud-touch shrink-0"
              disabled={!deposit.amount || busy}
              onClick={() => void handleDeposit()}
            >
              Внести в казну
            </button>
          </div>
          {deposit.problem && <p className="text-xs text-warning">{deposit.problem}</p>}
          {depositDone && (
            <p className="text-xs text-success" role="status">
              {depositDone}
            </p>
          )}
          <p className="text-xs text-content-muted">
            Взнос не возвращается. Опыт гильдии растёт от внесённого за всё время, траты казны его не уменьшают.
          </p>
        </div>
      </section>

      <GuildTreasury guild={guild} onChanged={() => void fetchMyGuild()} />
      <GuildChat />
      <GuildMembers guild={guild} onChanged={() => void fetchMyGuild()} onLeft={forgetGuild} />

      {/* Лидер уходит через передачу лидерства или роспуск — кнопки внизу списка участников. */}
      {guild.myRole !== 'leader' && !guild.membershipClosed && (
        <button type="button" className="btn btn-danger hud-touch" disabled={busy} onClick={() => void handleLeave()}>
          Покинуть гильдию
        </button>
      )}
    </div>
  );
}

function GuildChat() {
  const messages = useMarketStore((s) => s.guildChat);
  const fetchGuildChat = useMarketStore((s) => s.fetchGuildChat);
  const sendGuildMessage = useMarketStore((s) => s.sendGuildMessage);
  const [text, setText] = useState('');

  useEffect(() => {
    void fetchGuildChat();
    const timer = setInterval(() => void fetchGuildChat(), 10_000);
    return () => clearInterval(timer);
  }, [fetchGuildChat]);

  const send = async () => {
    if (!text.trim()) return;
    const { number: chapter } = currentChapter(selectChapterPrestige(useGameStore.getState()));
    if (await sendGuildMessage(text, chapter)) setText('');
  };

  return (
    <section className={`${CARD} space-y-2`}>
      <h4 className="text-sm font-semibold text-content-primary">Чат гильдии</h4>
      {/* Обратная колонка держит список у низа: иначе чат открывался на самых старых. */}
      <div className="flex max-h-48 min-h-16 flex-col-reverse overflow-y-auto rounded bg-surface-2 p-2">
        <div className="mb-auto space-y-1.5">
          {messages.length === 0 && <p className="text-xs text-content-muted">Здесь пока тихо.</p>}
          {messages.map((msg) => (
            <div key={msg.id} className="break-words text-sm">
              <span className="font-semibold text-info">{msg.playerName}:</span>{' '}
              <span className="text-content-primary">
                <IconText>{msg.message}</IconText>
              </span>
            </div>
          ))}
        </div>
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Сообщение гильдии"
          aria-label="Сообщение гильдии"
          maxLength={500}
          className="hud-touch min-w-0 flex-1 px-3 py-1.5 text-sm"
        />
        <button type="submit" className="btn hud-touch shrink-0" disabled={!text.trim()}>
          Отправить
        </button>
      </form>
    </section>
  );
}
