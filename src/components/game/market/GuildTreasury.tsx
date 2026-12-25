/**
 * УСИЛЕНИЯ ЗА КАЗНУ (docs/GUILD_TREASURY_PLAN.md). Цены, сила и сроки приходят с сервера; здесь они
 * только показаны. Журнал видят все: спор «кто всё потратил» решается им, а не словом лидера.
 */

import { useEffect, useState } from 'react';
import type { GuildBoostKind, GuildRulesDTO, TradeGuildDTO } from '../../../core/gameTypes.market';
import { GUILD_BOOST_INFO, GUILD_BOOST_KINDS, guildBoostStrengthText } from '../../../core/systems/guildBoosts';
import { boostPowerText, boostSlotsText } from '../../../core/systems/guildRules';
import { D } from '../../../core/math/format';
import { formatTimeLeft } from '../../../features/marketEscrow';
import { useMarketStore } from '../../../features/marketStore';
import { buyBoost } from '../../../utils/guildApi';
import { formatVolume } from '../../../utils/marketApi';
import { Alert } from '../../ui';
import { GameIcon } from '../../ui/icons';
import { ConfirmDialog } from '../ConfirmDialog';
import { treasuryShortage } from './guildTexts';

const HOUR_MS = 60 * 60 * 1000;

const dateText = (at: number) =>
  new Date(at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Часы сервера: сроки усилений — по ним. Таймер в минутах, поэтому и обновляется редко. */
function useServerNow(serverNow: number): number {
  const [state, setState] = useState(() => ({ serverNow, shift: Date.now() - serverNow, now: Date.now() }));
  if (state.serverNow !== serverNow) setState({ serverNow, shift: Date.now() - serverNow, now: Date.now() });
  useEffect(() => {
    const timer = setInterval(() => setState((s) => ({ ...s, now: Date.now() })), 15_000);
    return () => clearInterval(timer);
  }, []);
  return state.now - state.shift;
}

export function GuildTreasury({ guild, onChanged }: { guild: TradeGuildDTO; onChanged: () => void }) {
  const rules = useMarketStore((s) => s.guildRules?.boosts);
  if (!guild.boosts) return null;
  return <Boosts guild={guild} boosts={guild.boosts} rules={rules} onChanged={onChanged} />;
}

function Boosts({
  guild,
  boosts,
  rules,
  onChanged,
}: {
  guild: TradeGuildDTO;
  boosts: NonNullable<TradeGuildDTO['boosts']>;
  rules: GuildRulesDTO['boosts'] | undefined;
  onChanged: () => void;
}) {
  const now = useServerNow(boosts.serverNow);
  const [pending, setPending] = useState<GuildBoostKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSpend = guild.myRole === 'leader' || guild.myRole === 'officer';
  const live = boosts.active.filter((b) => b.endsAt > now);
  const liveKinds = new Set(live.map((b) => b.kind));
  const lastEnd = (kind: GuildBoostKind) => Math.max(...live.filter((b) => b.kind === kind).map((b) => b.endsAt));
  /** Когда освободится место: ближайший конец среди занявших. */
  const freeAt = Math.min(...[...liveKinds].map(lastEnd));

  const buy = async (kind: GuildBoostKind, price: string) => {
    setBusy(true);
    setError(null);
    const result = await buyBoost(guild.id, kind, price);
    setBusy(false);
    if (!result.ok) setError(result.error ?? null);
    // И после отказа: чаще всего он значит, что цена или казна на экране устарели.
    onChanged();
  };

  const cards = GUILD_BOOST_KINDS.flatMap((kind) => {
    const offer = boosts.offers.find((o) => o.kind === kind);
    if (!offer) return [];
    const queue = live.filter((b) => b.kind === kind);
    const until = queue.length > 0 ? lastEnd(kind) : null;
    const running = queue.find((b) => b.startsAt <= now);
    const taken = until === null && liveKinds.size >= boosts.slots;
    const blocked =
      taken ? (boosts.slots === 1 ? 'Уже действует другое' : 'Уже действуют другие')
      : until !== null && until + boosts.hours * HOUR_MS > now + boosts.maxHours * HOUR_MS ? `Запас — до ${boosts.maxHours} ч`
      : D(guild.treasury).lt(offer.price) ? 'Не хватает казны'
      : null;
    const shortage = treasuryShortage(guild.treasury, offer.price);
    // Включили без нас, а продлили уже при нас: своё начнётся, когда кончится чужое.
    const mine = queue.find((b) => b.forMe);
    return [{ kind, offer, until, running, mine, taken, blocked, shortage, info: GUILD_BOOST_INFO[kind] }];
  });
  const chosen = cards.find((c) => c.kind === pending);

  return (
    <div className="space-y-3 rounded-md border border-edge bg-surface-3 p-3">
      <div>
        <h4 className="text-sm font-semibold text-content-primary">
          Усиления за казну
        </h4>
        <div className="mt-1 space-y-0.5 text-xs text-content-muted">
          <p>Действуют {boosts.hours} ч на всех, кто был в гильдии в момент покупки.</p>
          {rules && <p>{boostSlotsText(rules, guild.level)}</p>}
          {rules && <p>{boostPowerText(rules, boosts.activeMembers)}</p>}
        </div>
      </div>

      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {/* В столбик и на ПК: ширину задаёт панель, а не экран, и в три колонки текст не помещался. */}
      <div className="space-y-2">
        {cards.map(({ kind, offer, until, running, mine, taken, blocked, shortage, info }) => (
          <div
            key={kind}
            // Зелёная рамка — «работает у вас»: куплено без вас — серая.
            className={`flex items-start justify-between gap-3 rounded bg-surface-2 p-2 ${running ? `ring-1 ${running.forMe ? 'ring-success' : 'ring-edge-strong'}` : ''}`}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-content-primary">
                <GameIcon icon={info.icon} /> {info.title}
              </div>
              {running && !running.forMe && (
                <p className="mt-1 text-xs text-warning">
                  На вас не действует: куплено до вашего вступления
                  {mine && `. Ваше начнётся через ${formatTimeLeft(mine.startsAt, now)}`}
                </p>
              )}
              {/* У действующего — сколько работает сейчас: крупно стояла сила следующей покупки (bigplan 77). */}
              <p className="mt-1 text-sm text-content-primary">{info.effect(guildBoostStrengthText((running ?? offer).strength))}</p>
              <p className="text-xs text-content-muted">{info.about}</p>
              {until !== null && (
                <p className={`mt-1 text-xs ${mine ? 'text-success' : 'text-content-muted'}`}>Действует ещё {formatTimeLeft(until, now)}</p>
              )}
              {/* Видно всем, а не только офицеру: столько гильдии и осталось внести. */}
              {shortage && <p className="mt-1 text-xs text-warning">{shortage}</p>}
            </div>
            {/* Своя колонка: с длинной подписью цена и кнопка падали под текст, и карточки стояли вразнобой. */}
            <div className="w-28 shrink-0 text-right">
              <div className="text-sm text-content-secondary">{formatVolume(offer.price)} ₡</div>
              {canSpend && (
                <button
                  type="button"
                  onClick={() => setPending(kind)}
                  disabled={busy || blocked !== null}
                  className="btn hud-touch mt-1 w-full whitespace-normal"
                >
                  {blocked ?? (until === null ? 'Включить' : 'Продлить')}
                </button>
              )}
              {taken && <p className="mt-1 text-xs text-content-muted">освободится через {formatTimeLeft(freeAt, now)}</p>}
              {running && (
                <p className="mt-1 text-xs text-content-muted">
                  следующие {boosts.hours === 24 ? 'сутки' : `${boosts.hours} ч`}: {info.unit(guildBoostStrengthText(offer.strength))}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
      {!canSpend && (
        <p className="text-xs text-content-muted">
          Включить усиление может лидер или офицер. Нужно какое-то из них — попросите в чате гильдии.
        </p>
      )}

      {boosts.log.length > 0 && (
        <details className="border-t border-edge pt-2 text-sm">
          <summary className="cursor-pointer text-content-muted">Журнал трат казны</summary>
          <ul className="mt-2 space-y-1">
            {boosts.log.map((entry, index) => (
              <li key={`${entry.at}-${index}`} className="text-content-secondary">
                <span className="text-xs text-content-muted">{dateText(entry.at)} · </span>
                {entry.buyerName}: «{GUILD_BOOST_INFO[entry.kind]?.title ?? 'Усиление'}» за {formatVolume(entry.price)} ₡
              </li>
            ))}
          </ul>
        </details>
      )}

      <ConfirmDialog
        isOpen={chosen !== undefined}
        title={chosen ? `${chosen.until === null ? 'Включить' : 'Продлить'} усиление «${chosen.info.title}»?` : ''}
        message={
          chosen
            ? `Из казны уйдёт ${formatVolume(chosen.offer.price)} ₡. На ${boosts.hours} ч у всех участников: ` +
              `${chosen.info.effect(guildBoostStrengthText(chosen.offer.strength)).replace(/\.?$/, '.')}` +
              (rules && rules.priceGrowth > 1
                ? ` После покупки цена всех усилений вырастет в ${guildBoostStrengthText(rules.priceGrowth)} раза, сутки без покупок её опускают.`
                : '')
            : ''
        }
        confirmText="Потратить"
        onConfirm={() => {
          if (chosen) void buy(chosen.kind, chosen.offer.price);
          setPending(null);
        }}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}
