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
  kickMember,
  memberActions,
  promoteMember,
  type GuildActionResult,
  type GuildRole,
} from '../../../utils/guildApi';
import { formatVolume } from '../../../utils/marketApi';
import { Alert } from '../../ui';
import { GameIcon } from '../../ui/icons';
import { ConfirmDialog } from '../ConfirmDialog';

const ROLE: Record<GuildRole, { icon: string; label: string }> = {
  leader: { icon: '👑', label: 'Лидер' },
  officer: { icon: '⚔️', label: 'Офицер' },
  member: { icon: '👤', label: 'Участник' },
};

export function GuildRoleLabel({ role }: { role: GuildRole }) {
  return (
    <span className="inline-flex items-center gap-1">
      <GameIcon icon={ROLE[role].icon} size={14} />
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

  const load = useCallback(async () => {
    const result = await fetchGuildMembers(guild.id);
    if (result.error) setError(result.error);
    else setMembers(result.members);
  }, [guild.id]);

  // memberCount в зависимостях: кто-то вступил или вышел — список устарел.
  useEffect(() => {
    void load();
  }, [load, guild.memberCount, guild.myRole]);

  const run = async (action: Pending) => {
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
    // И после отказа: «роль уже изменилась» значит, что список на экране старый.
    void load();
    onChanged();
  };

  const isLeader = guild.myRole === 'leader';

  return (
    <div className="bg-gray-800 rounded-lg p-4">
      <h4 className="font-bold mb-3 flex items-center gap-2">
        <GameIcon icon="👥" />
        <span>Участники</span>
        <span className="text-sm font-normal text-gray-400">
          {members?.length ?? guild.memberCount ?? 0}/{guild.maxMembers}
        </span>
      </h4>

      {error && (
        <div className="mb-2">
          <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>
        </div>
      )}

      {members === null ? (
        <div className="py-4 text-center text-sm text-gray-400">{error ? 'Список не загрузился' : 'Загрузка…'}</div>
      ) : (
        <ul className="space-y-2">
          {members.map((m) => {
            const can = memberActions(guild.myRole, m.role, m.playerId === myId);
            return (
              <li key={m.playerId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-700 p-2">
                <div className="min-w-0">
                  <div className="truncate font-medium">
                    {m.playerName}
                    {m.playerId === myId && <span className="text-gray-400"> (вы)</span>}
                  </div>
                  <div className="text-xs text-gray-400">
                    <GuildRoleLabel role={m.role} /> • вклад {formatVolume(m.contribution)} ₡
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {can.promote && (
                    <button
                      type="button"
                      className="btn btn-xs"
                      disabled={busy}
                      onClick={() => setPending({
                        title: 'Сделать офицером?',
                        message: `${m.playerName} сможет исключать рядовых участников и назначать офицеров.`,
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
                      className="btn btn-xs"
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
                      className="btn btn-xs"
                      disabled={busy}
                      onClick={() => setPending({
                        title: 'Понизить до участника?',
                        message: `${m.playerName} больше не сможет исключать участников.`,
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
                      className="btn btn-danger btn-xs"
                      disabled={busy}
                      onClick={() => setPending({
                        title: 'Исключить из гильдии?',
                        message: `${m.playerName} потеряет бонусы гильдии и доступ к её чату. Внесённое в казну не возвращается.`,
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

      {isLeader && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-gray-700 pt-3">
          <span className="text-xs text-gray-400">
            Чтобы уйти самому, передайте лидерство офицеру.
          </span>
          <button
            type="button"
            className="btn btn-danger btn-xs"
            disabled={busy}
            onClick={() => setPending({
              title: `Распустить «${guild.name}»?`,
              message: `Гильдия исчезнет для всех участников вместе с уровнем, чатом и казной (${formatVolume(guild.treasury)} ₡). Казна никому не возвращается. Отменить это нельзя.`,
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
        type="warning"
        confirmText={pending?.confirmText}
        onConfirm={() => {
          if (pending) void run(pending);
        }}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}
