/**
 * УСИЛЕНИЯ ЗА КАЗНУ (docs/GUILD_TREASURY_PLAN.md). Цены, сила и сроки приходят с сервера; здесь они
 * только показаны. Журнал видят все: спор «кто всё потратил» решается им, а не словом лидера.
 */

import { useEffect, useState } from 'react';
import type { GuildBoostKind, TradeGuildDTO } from '../../../core/gameTypes.market';
import { GUILD_BOOST_INFO, GUILD_BOOST_KINDS, guildBoostStrengthText } from '../../../core/systems/guildBoosts';
import { D } from '../../../core/math/format';
import { formatTimeLeft } from '../../../features/marketEscrow';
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
  if (!guild.boosts) return null;
  return <Boosts guild={guild} boosts={guild.boosts} onChanged={onChanged} />;
}

function Boosts({
  guild,
  boosts,
  onChanged,
}: {
  guild: TradeGuildDTO;
  boosts: NonNullable<TradeGuildDTO['boosts']>;
  onChanged: () => void;
}) {
  const now = useServerNow(boosts.serverNow);
  const [pending, setPending] = useState<GuildBoostKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSpend = guild.myRole === 'leader' || guild.myRole === 'officer';
  const live = boosts.active.filter((b) => b.endsAt > now);
  const liveKinds = new Set(live.map((b) => b.kind));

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
    const until = queue.length > 0 ? Math.max(...queue.map((b) => b.endsAt)) : null;
    const running = queue.find((b) => b.startsAt <= now);
    const blocked =
      until === null && liveKinds.size >= boosts.slots ? 'Нет свободного места'
      : until !== null && until + boosts.hours * HOUR_MS > now + boosts.maxHours * HOUR_MS ? `Запас — до ${boosts.maxHours} ч`
      : D(guild.treasury).lt(offer.price) ? 'Не хватает казны'
      : null;
    const shortage = treasuryShortage(guild.treasury, offer.price);
    return [{ kind, offer, until, running, blocked, shortage, info: GUILD_BOOST_INFO[kind] }];
  });
  const chosen = cards.find((c) => c.kind === pending);

  return (
    <div className="bg-gray-800 rounded-lg p-4 space-y-3">
      <div>
        <h4 className="font-bold flex items-center gap-2">
          <GameIcon icon="⚡" /> Усиления за казну
        </h4>
        <p className="mt-1 text-xs text-gray-400">
          Действуют на всех участников {boosts.hours} ч. Одновременно — {boosts.slots} из {GUILD_BOOST_KINDS.length}, больше
          откроет уровень гильдии. Активных участников: {boosts.activeMembers}. Каждая покупка поднимает цены, сутки без
          покупок — опускают.
        </p>
      </div>

      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {/* В столбик и на ПК: ширину задаёт панель, а не экран, и в три колонки текст не помещался. */}
      <div className="space-y-2">
        {cards.map(({ kind, offer, until, running, blocked, shortage, info }) => (
          <div
            key={kind}
            className={`flex flex-wrap items-center justify-between gap-3 rounded-lg bg-gray-700 p-3 ${running ? 'ring-1 ring-green-500' : ''}`}
          >
            <div className="min-w-0 flex-1 basis-48">
              <div className="font-medium flex items-center gap-2">
                <GameIcon icon={info.icon} /> {info.title}
              </div>
              <p className="mt-1 text-sm text-gray-200">{info.effect(guildBoostStrengthText(offer.strength))}</p>
              <p className="text-xs text-gray-400">{info.about}</p>
              {until !== null && (
                <p className="mt-1 text-xs text-green-400">
                  Действует ещё {formatTimeLeft(until, now)}
                  {running && running.strength !== offer.strength && `, сила ${guildBoostStrengthText(running.strength)}`}
                </p>
              )}
              {/* Видно всем, а не только офицеру: столько гильдии и осталось внести. */}
              {shortage && <p className="mt-1 text-xs text-yellow-400">{shortage}</p>}
              {running && !running.forMe && (
                <p className="mt-1 text-xs text-yellow-400">Куплено до вашего вступления — на вас не действует</p>
              )}
            </div>
            <div className="text-right">
              <div className="text-sm text-gray-300">{formatVolume(offer.price)} ₡</div>
              {canSpend && (
                <button
                  onClick={() => setPending(kind)}
                  disabled={busy || blocked !== null}
                  className="mt-1 rounded-lg bg-purple-600 px-3 py-2 text-sm font-medium hover:bg-purple-500 disabled:bg-gray-600 disabled:text-gray-300"
                >
                  {blocked ?? (until === null ? 'Включить' : 'Продлить')}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      {!canSpend && (
        <p className="text-xs text-gray-400">
          Включить усиление может лидер или офицер. Нужно какое-то из них — попросите в чате гильдии.
        </p>
      )}

      {boosts.log.length > 0 && (
        <details className="border-t border-gray-700 pt-2 text-sm">
          <summary className="cursor-pointer text-gray-400">Журнал трат казны</summary>
          <ul className="mt-2 space-y-1">
            {boosts.log.map((entry, index) => (
              <li key={`${entry.at}-${index}`} className="text-gray-300">
                <span className="text-xs text-gray-500">{dateText(entry.at)} · </span>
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
              `${chosen.info.effect(guildBoostStrengthText(chosen.offer.strength))}.`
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
