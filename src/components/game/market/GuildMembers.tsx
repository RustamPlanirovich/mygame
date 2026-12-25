/**
 * СОСТАВ ГИЛЬДИИ (аудит 12.2026, п. 53).
 *
 * Роли, исключение и передача лидерства в API были, а экрана к ним не было: лидер не мог ни
 * навести порядок, ни уйти — выход ему закрыт, пока в гильдии есть кто-то ещё.
 */

import { useCallback, useEffect, useState } from 'react';
import type { GuildMemberDTO, TradeGuildDTO } from '../../../core/gameTypes.market';
import { getUserId } from '../../../utils/settingsApi';
import {
  demoteMember,
  disbandGuild,
  fetchGuildMembers,
  guildRoom,
  kickMember,
  memberActions,
  promoteMember,
  setRecruiting,
  type GuildActionResult,
  type GuildRole,
} from '../../../utils/guildApi';
import { formatVolume } from '../../../utils/marketApi';
import { useMarketStore } from '../../../features/marketStore';
import { notify } from '../../../utils/notifications';
import { Alert, Switch } from '../../ui';
import { GameIcon } from '../../ui/icons';
import { ConfirmDialog } from '../ConfirmDialog';
import { disbandMessage, inviteText } from './guildTexts';

const ROLE: Record<GuildRole, { icon: string; label: string }> = {
  leader: { icon: '👑', label: 'Лидер' },
  officer: { icon: '⚔️', label: 'Офицер' },
  member: { icon: '👤', label: 'Участник' },
};

export function GuildRoleLabel({ role }: { role: GuildRole }) {
  return (
    <span className="whitespace-nowrap">
      <GameIcon icon={ROLE[role].icon} size={14} className="mr-1 align-text-bottom" />
      {ROLE[role].label}
    </span>
  );
}

/** Действие, которое ждёт подтверждения. */
interface Pending {
  title: string;
  message: string;
  confirmText: string;
  run: () => Promise<GuildActionResult>;
  /** Гильдии после этого у игрока нет. */
  leaves?: boolean;
}

export function GuildMembers({
  guild,
  onChanged,
  onLeft,
}: {
  guild: TradeGuildDTO;
  /** Роли поменялись — в том числе, возможно, своя. */
  onChanged: () => void;
  /** Гильдии больше нет. */
  onLeft: () => void;
}) {
  const [members, setMembers] = useState<GuildMemberDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const myId = getUserId();
  const kickHours = useMarketStore((s) => s.guildRules?.kickHours ?? 0);

  const load = useCallback(async () => {
    const result = await fetchGuildMembers(guild.id);
    if (result.error) setError(result.error);
    else setMembers(result.members);
  }, [guild.id]);

  // Гильдию перечитали — значит, в ней что-то сменилось: состав, роль, вклад или чьё-то имя.
  useEffect(() => {
    void load();
  }, [load, guild]);

  const run = async (action: Pick<Pending, 'run' | 'leaves'>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await action.run();
    setBusy(false);
    if (result.ok && action.leaves) {
      onLeft();
      return;
    }
    if (!result.ok) setError(result.error ?? null);
    // И после отказа: «роль уже изменилась» значит, что список на экране старый. Он перечитается вслед за гильдией.
    onChanged();
  };

  const isLeader = guild.myRole === 'leader';
  const alone = (guild.memberCount ?? 0) <= 1;

  const invite = async () => {
    try {
      await navigator.clipboard.writeText(inviteText(guild));
      notify.success('Приглашение скопировано');
    } catch {
      setError('Браузер не дал скопировать. Отправьте другу тег гильдии — по нему её найдут.');
    }
  };

  return (
    <div className="rounded-md border border-edge bg-surface-3 p-3">
      <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold text-content-primary">
        <span>Участники</span>
        <span className="font-normal text-content-muted">{guildRoom(guild).text}</span>
      </h4>

      {error && (
        <div className="mb-2">
          <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>
        </div>
      )}

      {members === null ? (
        <div className="py-4 text-center text-sm text-content-muted">{error ? 'Список не загрузился' : 'Загрузка…'}</div>
      ) : (
        <ul className="space-y-2">
          {members.map((m) => {
            const can = memberActions(guild.myRole, m.role, m.playerId === myId);
            return (
              <li key={m.playerId} className="flex flex-wrap items-center justify-between gap-2 rounded bg-surface-2 p-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-content-primary">
                    {m.playerName}
                    {m.playerId === myId && <span className="text-content-muted"> (вы)</span>}
                  </div>
                  <div className="text-xs text-content-muted">
                    <GuildRoleLabel role={m.role} /> · вклад {formatVolume(m.contribution)} ₡
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {can.promote && (
                    <button
                      type="button"
                      className="btn hud-touch"
                      disabled={busy}
                      onClick={() => setPending({
                        title: 'Сделать офицером?',
                        message: `${m.playerName} сможет тратить казну на усиления, исключать рядовых участников и назначать офицеров.`,
                        confirmText: 'Сделать офицером',
                        run: () => promoteMember(guild.id, m.playerId, 'member'),
                      })}
                    >
                      Сделать офицером
                    </button>
                  )}
                  {can.transfer && (
                    <button
                      type="button"
                      className="btn hud-touch"
                      disabled={busy}
                      onClick={() => setPending({
                        title: 'Передать лидерство?',
                        message: `Лидером станет ${m.playerName}, а вы — офицером. Вернуть лидерство сможет только новый лидер.`,
                        confirmText: 'Передать',
                        run: () => promoteMember(guild.id, m.playerId, 'officer'),
                      })}
                    >
                      Передать лидерство
                    </button>
                  )}
                  {can.demote && (
                    <button
                      type="button"
                      className="btn hud-touch"
                      disabled={busy}
                      onClick={() => setPending({
                        title: 'Понизить до участника?',
                        message: `${m.playerName} больше не сможет тратить казну и исключать участников.`,
                        confirmText: 'Понизить',
                        run: () => demoteMember(guild.id, m.playerId),
                      })}
                    >
                      Понизить
                    </button>
                  )}
                  {can.kick && (
                    <button
                      type="button"
                      className="btn btn-danger hud-touch"
                      disabled={busy}
                      onClick={() => setPending({
                        title: 'Исключить из гильдии?',
                        message: `${m.playerName} потеряет бонусы гильдии и доступ к её чату. Внесённое в казну не возвращается.${kickHours > 0 ? ` Вернуться можно будет только через ${kickHours} ч.` : ''}`,
                        confirmText: 'Исключить',
                        run: () => kickMember(guild.id, m.playerId),
                      })}
                    >
                      Исключить
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {alone && !guild.membershipClosed && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 flex-1 basis-48 text-xs text-content-secondary">
            Позовите других: «Гильдия» → «Найти» → <b className="text-content-primary">{guild.tag}</b>. Чем больше активных, тем
            сильнее усиления.
          </p>
          <button type="button" className="btn hud-touch shrink-0" onClick={() => void invite()}>
            Скопировать приглашение
          </button>
        </div>
      )}

      {isLeader && (
        <Switch
          className="mt-3 border-t border-edge pt-3"
          checked={guild.recruiting !== false}
          disabled={busy}
          onChange={(open) => void run({ run: () => setRecruiting(guild.id, open) })}
          hint={guild.recruiting === false ? 'В списке гильдий стоит «набор закрыт»' : 'Вступить может любой, одним нажатием'}
        >
          Принимать новых участников
        </Switch>
      )}

      {isLeader && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-edge pt-3">
          {/* Одному передавать некому: выход один — роспуск. */}
          {!alone && <span className="text-xs text-content-muted">Чтобы уйти самому, передайте лидерство офицеру.</span>}
          <button
            type="button"
            className="btn btn-danger hud-touch"
            disabled={busy}
            onClick={() => setPending({
              title: `Распустить «${guild.name}»?`,
              message: disbandMessage(guild.treasury, guild.boosts, guild.boosts?.serverNow ?? 0),
              confirmText: 'Распустить навсегда',
              run: () => disbandGuild(guild.id),
              leaves: true,
            })}
          >
            Распустить гильдию
          </button>
        </div>
      )}

      <ConfirmDialog
        isOpen={pending !== null}
        title={pending?.title ?? ''}
        message={pending?.message ?? ''}
        type={pending?.leaves ? 'alert' : 'warning'}
        confirmText={pending?.confirmText}
        onConfirm={() => {
          if (pending) void run(pending);
        }}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}
