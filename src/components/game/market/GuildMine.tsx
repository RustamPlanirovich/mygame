/**
 * «Моя гильдия»: уровень → взнос → усиления → чат → участники → выход (bigplan 73).
 *
 * Чужая закрытая гильдия, стоявшая здесь первой, — в «Найти».
 */
import { useEffect, useState } from 'react';
import { useMarketStore } from '../../../features/marketStore';
import { askConfirm } from '../../../features/confirmStore';
import { amountInText } from '../../../features/marketEscrow';
import { formatPoints } from '../../../core/systems/confirmTexts';
import { D } from '../../../core/math/format';
import { guildDepositXp, levelGains, perkTexts } from '../../../core/systems/guildRules';
import type { GuildRulesDTO, TradeGuildDTO } from '../../../core/gameTypes.market';
import { formatVolume } from '../../../utils/marketApi';
import * as guildApi from '../../../utils/guildApi';
import { Alert, Fold, Meter } from '../../ui';
import { TransferModal, type TransferPreset } from '../finance/TransferModal';
import { ToVaultButton } from '../finance/ToVaultButton';
import { GuildChatPreview } from './GuildChatPreview';
import { GuildMembers, GuildRoleLabel } from './GuildMembers';
import { GuildTreasury } from './GuildTreasury';
import { checkDeposit, depositQuestion, exactCredits, freeVaultCredits, leaveMessage } from './guildTexts';

const CARD = 'rounded-md border border-edge bg-surface-3 p-3';

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="truncate text-sm font-semibold tabular-nums text-content-primary">{value}</div>
      <div className="text-xs text-content-muted">{label}</div>
    </div>
  );
}

/** Сколько до следующего уровня и что он даст: «10 / 1 000 опыт» не говорило, зачем их набирать (bigplan 77). */
function LevelProgress({ guild, rules }: { guild: TradeGuildDTO; rules: GuildRulesDTO }) {
  const experience = Number(guild.experience);
  const from = rules.levels.find((l) => l.level === guild.level)?.experience ?? 0;
  const next = rules.levels.find((l) => l.level === guild.level + 1);
  return (
    <div className="space-y-1">
      {next && (
        <>
          <Meter value={experience - from} max={next.experience - from} />
          <p className="text-xs text-content-secondary">
            Уровень {next.level}: {levelGains(rules, next.level).join(', ')}
          </p>
        </>
      )}
      <Fold title="Что дают уровни">
        <ul className="space-y-1 text-xs">
          {rules.levels
            .filter((l) => l.level > 1)
            .map((l) => (
              <li key={l.level} className={`flex gap-2 ${l.level <= guild.level ? 'text-success' : 'text-content-secondary'}`}>
                <span className="w-24 shrink-0 tabular-nums">
                  {l.level}
                  <span className="text-content-muted"> · {formatPoints(l.experience)}</span>
                </span>
                <span className="min-w-0">{levelGains(rules, l.level).join(', ')}</span>
              </li>
            ))}
        </ul>
        <p className="mt-1 text-xs text-content-muted">
          Слева — номер уровня и сколько нужно опыта.{guild.level > 1 && ' Зелёные уже открыты.'}
        </p>
      </Fold>
    </div>
  );
}

export function GuildMine({ guild }: { guild: TradeGuildDTO }) {
  const rules = useMarketStore((s) => s.guildRules);
  const fetchMyGuild = useMarketStore((s) => s.fetchMyGuild);
  const fetchVault = useMarketStore((s) => s.fetchVault);
  const refreshMyGuild = useMarketStore((s) => s.refreshMyGuild);
  const vaultCredits = useMarketStore((s) => s.vaultCredits);
  const vaultLoadedAt = useMarketStore((s) => s.vaultLoadedAt);

  const [amountText, setAmountText] = useState('');
  const [depositDone, setDepositDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [transfer, setTransfer] = useState<TransferPreset | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      // О составе, казне и усилениях гильдия узнаёт событием, а об опыте за чужую сделку — только так.
      void refreshMyGuild();
      // Сделка могла пополнить сейф: по старому остатку форма взноса отказала бы зря.
      void fetchVault();
    }, 30_000);
    return () => clearInterval(timer);
  }, [refreshMyGuild, fetchVault]);

  const vaultFree = freeVaultCredits(vaultCredits, vaultLoadedAt);
  const deposit = checkDeposit(amountText, vaultFree);
  const xpFor = (amount: string) => (rules && guild.treasuryTotal ? guildDepositXp(guild.treasuryTotal, amount, rules.depositXp) : null);

  /** Одно действие за раз; отказ показываем словами, а не кодом сервера. */
  const act = async (action: Promise<guildApi.GuildActionResult>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const result = await action;
    setBusy(false);
    if (!result.ok) setError(result.error ?? null);
    return result.ok;
  };

  const forgetGuild = () => useMarketStore.setState({ myGuild: null });

  const handleDeposit = async () => {
    if (!deposit.amount) return;
    const amount = deposit.amount;
    setDepositDone(null);
    // Вопрос — всегда: вернуть взнос нельзя, а уходил он с одного нажатия (bigplan 73).
    if (!(await askConfirm(depositQuestion(amount, guild.name, xpFor(amount))))) return;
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
        {rules && guild.bonuses.length > 0 && (
          <p className="text-xs text-content-secondary">Уже действует: {perkTexts(guild.bonuses, rules).join(', ')}.</p>
        )}
        {rules && !guild.membershipClosed && <LevelProgress guild={guild} rules={rules} />}

        {/* Остаток сейфа — над полем: сколько можно внести, раньше узнавали из отказа. */}
        <div className="space-y-1 border-t border-edge pt-2">
          {/* Дорога из кассы была в семь нажатий и два ввода одной суммы: раздел «Рынок», сейф, назад, снова форма. */}
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-content-muted">
              Казна пополняется из сейфа биржи, а не из кассы. В сейфе{' '}
              <span className="whitespace-nowrap text-content-secondary">{vaultFree === null ? '…' : `${amountInText(vaultFree)} ₡`}</span>
            </p>
            <button type="button" className="btn hud-touch shrink-0 text-xs" onClick={() => setTransfer({ from: 'cash', to: 'vault' })}>
              Пополнить сейф…
            </button>
          </div>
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
          {deposit.wanted && vaultFree !== null && (
            <ToVaultButton need={D(deposit.wanted)} have={D(vaultFree)} onTransfer={setTransfer} />
          )}
          {depositDone && (
            <p className="text-xs text-success" role="status">
              {depositDone}
            </p>
          )}
          <p className="text-xs text-content-muted">
            Взнос не возвращается. Опыт дают в основном сделки участников с игроками не из гильдии
            {rules && ` (+${rules.tradeXp} за каждую)`}, взносы — совсем немного.
          </p>
        </div>
      </section>

      <GuildTreasury guild={guild} onChanged={() => void fetchMyGuild()} />
      <GuildChatPreview guildId={guild.id} />
      <GuildMembers guild={guild} onChanged={() => void fetchMyGuild()} onLeft={forgetGuild} />

      {/* Лидер уходит через передачу лидерства или роспуск — кнопки внизу списка участников. */}
      {guild.myRole !== 'leader' && !guild.membershipClosed && (
        <button type="button" className="btn btn-danger hud-touch" disabled={busy} onClick={() => void handleLeave()}>
          Покинуть гильдию
        </button>
      )}

      {transfer && (
        <TransferModal
          preset={transfer}
          onClose={() => setTransfer(null)}
          // Сумму уже набирали — она и осталась; иначе вносить пришли ровно переведённое.
          onDone={(amount) => {
            void fetchVault();
            setAmountText((text) => text || amount);
          }}
        />
      )}
    </div>
  );
}
