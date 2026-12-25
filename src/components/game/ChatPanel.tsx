/**
 * ЧАТ: ОБЩИЙ И ГИЛЬДЕЙСКИЙ (bigplan.md, пункты 12, 13)
 *
 * Гильдейский чат существовал в БД и в API, но UI к нему не было вообще — сообщения было
 * невозможно ни отправить, ни прочитать. Общего канала не существовало.
 *
 * Новые сообщения приходят по SSE (см. hooks/useServerStream.ts), история — обычным GET при
 * открытии панели: поток ничего не хранит и пропущенное за время разрыва не досылает.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LifeBuoy, Send, Trash2, Users, Globe, WifiOff } from 'lucide-react';
import { selectActiveMessages, useChatStore, type ChatChannel } from '../../features/chatStore';
import { selectContactBadge, useContactStore } from '../../features/contactStore';
import { useGameStore } from '../../features/gameStore';
import { useMarketStore } from '../../features/marketStore';
import { useUiStore } from '../../features/uiStore';
import { currentChapter, selectChapterPrestige } from '../../core/constants/chapters';
import { openAdmin } from '../../features/adminWindow';
import { EmptyState, Tabs, type TabItem } from '../ui';
import { ConfirmDialog } from './ConfirmDialog';
import { ContactPanel } from './ContactPanel';
import type { ChatMessagePayload } from '../../utils/serverStream';

const MAX_LENGTH = 500;

/** «14:03» — в чате важно время, а не дата: история всё равно короткая. */
function formatTime(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function ChatPanel({ streamOnline = true }: { streamOnline?: boolean }) {
  const channel = useChatStore((s) => s.channel);
  const setChannel = useChatStore((s) => s.setChannel);
  const unreadBy = useChatStore((s) => s.unreadBy);
  const contactBadge = useContactStore(selectContactBadge);
  // Ждёт ответ или вопрос — открываемся сразу на нём.
  const [showContact, setShowContact] = useState(contactBadge > 0);

  const tabs: TabItem<ChatChannel | 'contact'>[] = [
    { id: 'global', label: 'Общий', icon: <Globe size={12} />, badge: unreadBy.global || undefined },
    { id: 'guild', label: 'Гильдия', icon: <Users size={12} />, badge: unreadBy.guild || undefined },
    { id: 'contact', label: 'Связь', icon: <LifeBuoy size={12} />, badge: contactBadge || undefined },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-3 pt-3">
        <Tabs
          items={tabs}
          value={showContact ? 'contact' : channel}
          onChange={(next) => {
            setShowContact(next === 'contact');
            if (next !== 'contact') setChannel(next);
          }}
          size="sm"
        />
      </div>
      <div className="min-h-0 flex-1">
        {showContact ? <ContactPanel /> : <ChannelView streamOnline={streamOnline} />}
      </div>
    </div>
  );
}

function ChannelView({ streamOnline }: { streamOnline: boolean }) {
  const channel = useChatStore((s) => s.channel);
  const messages = useChatStore(selectActiveMessages);
  const loading = useChatStore((s) => s.loading);
  const error = useChatStore((s) => s.error);
  const loadGlobalHistory = useChatStore((s) => s.loadGlobalHistory);
  const loadGuildHistory = useChatStore((s) => s.loadGuildHistory);
  const sendGlobal = useChatStore((s) => s.sendGlobal);
  const sendGuild = useChatStore((s) => s.sendGuild);
  const clearUnread = useChatStore((s) => s.clearUnread);
  const canModerate = useChatStore((s) => s.canModerate);
  const moderate = useChatStore((s) => s.moderate);

  // Гильдия игрока: без неё вкладка «Гильдия» бессмысленна.
  const myGuild = useMarketStore((s) => s.myGuild);
  const fetchMyGuild = useMarketStore((s) => s.fetchMyGuild);

  const text = useChatStore((s) => s.drafts[s.channel]);
  const setDraft = useChatStore((s) => s.setDraft);
  const [sending, setSending] = useState(false);
  const [toDelete, setToDelete] = useState<ChatMessagePayload | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  /** Держаться ли низа списка: игрок стоит на последних сообщениях, а не читает старые. */
  const stickRef = useRef(true);

  // Открытый канал на экране — непрочитанного в нём нет (в соседнем счётчик остаётся).
  useEffect(() => {
    clearUnread();
  }, [clearUnread, channel, messages.length]);

  useEffect(() => {
    fetchMyGuild();
  }, [fetchMyGuild]);

  // История загружается при открытии и при смене канала.
  useEffect(() => {
    if (channel === 'global') loadGlobalHistory();
    else if (myGuild?.id) loadGuildHistory(myGuild.id);
  }, [channel, myGuild?.id, loadGlobalHistory, loadGuildHistory]);

  /*
   * Автоскролл вниз при новом сообщении — но только если игрок уже был внизу. Иначе чтение
   * истории прерывалось бы прыжком вниз на каждое чужое сообщение.
   *
   * Был ли он внизу, запоминаем ДО прихода сообщений (onScroll), а не меряем после: пришедшая
   * история сама отодвигала низ на тысячи пикселей, и чат открывался на самых старых
   * сообщениях (аудит 12.2026, п. 99).
   */
  useLayoutEffect(() => {
    stickRef.current = true;
  }, [channel]);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const canSend = channel === 'global' || Boolean(myGuild?.id);

  const handleSend = async () => {
    const value = text.trim();
    if (!value || sending) return;

    setSending(true);
    // Своё сообщение игрок хочет видеть, даже если до этого листал старые.
    stickRef.current = true;
    const chapter = currentChapter(selectChapterPrestige(useGameStore.getState())).number;
    const result =
      channel === 'global'
        ? await sendGlobal(value, chapter)
        : myGuild?.id
          ? await sendGuild(myGuild.id, value, chapter)
          : { ok: false as const };
    setSending(false);

    /*
     * Текст очищаем только при успехе: иначе игрок теряет написанное из-за антиспама. Очищаем в том канале, куда
     * отправляли, и только отправленное: пока сервер отвечал, могли сменить вкладку или дописать следующее.
     */
    if (result.ok) {
      const now = useChatStore.getState().drafts[channel];
      if (now.startsWith(text)) setDraft(channel, now.slice(text.length));
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-3">
      {/* Состояние канала: без этого молчащий чат не отличить от отсутствия сообщений. */}
      {!streamOnline && (
        <div className="flex items-center gap-1.5 rounded border border-cyber-orange/40 bg-cyber-orange/10 px-2 py-1 text-2xs text-cyber-orange">
          <WifiOff size={11} />
          Нет связи с сервером — новые сообщения не приходят. Переподключаемся…
        </div>
      )}

      {channel === 'guild' && !myGuild?.id && (
        <div className="flex items-center gap-2 rounded border border-cyber-border bg-cyber-bg-dark px-2 py-1.5 text-[11px] text-cyber-text-dim">
          <span className="min-w-0 flex-1">
            Этот чат — для своей гильдии, а вы пока без неё. Вступить можно в разделе «Гильдия».
          </span>
          <button
            type="button"
            className="btn btn-primary btn-xs shrink-0"
            onClick={() => useUiStore.getState().openGuild('find')}
          >
            К гильдиям
          </button>
        </div>
      )}

      <div
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="min-h-0 flex-1 space-y-1.5 overflow-y-auto rounded border border-cyber-border bg-cyber-black/40 p-2"
      >
        {loading && messages.length === 0 ? (
          <div className="text-xs text-cyber-text-dim">Загрузка…</div>
        ) : messages.length === 0 ? (
          <EmptyState
            title="Пока тихо"
            hint={channel === 'global' ? 'Напишите первым' : 'В гильдии ещё не переписывались'}
          />
        ) : (
          messages.map((m) => (
            <div key={m.id} className="group text-xs leading-snug">
              <span className="font-mono text-2xs text-cyber-text-dim">
                {formatTime(m.createdAt)}
              </span>{' '}
              {canModerate ? (
                <button
                  type="button"
                  className="place-link font-medium text-cyber-blue hover:underline"
                  title="Открыть карточку игрока"
                  onClick={() => openAdmin({ tab: 'players', playerId: m.playerId })}
                >
                  {m.playerName}
                </button>
              ) : (
                <span className="font-medium text-cyber-blue">{m.playerName}</span>
              )}
              <span className="text-cyber-text-dim">: </span>
              {/* Текст всегда как текст: сообщения приходят от других игроков. */}
              <span className="text-cyber-text break-words">{m.message}</span>
              {canModerate && (
                <button
                  type="button"
                  onClick={() => setToDelete(m)}
                  title="Удалить сообщение у всех"
                  aria-label={`Удалить сообщение игрока ${m.playerName}`}
                  className="ml-1 align-middle text-cyber-text-dim opacity-60 hover:text-cyber-red hover:opacity-100"
                >
                  <Trash2 size={11} />
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {error && <div className="text-[11px] text-cyber-red">{error}</div>}

      <div className="flex items-end gap-2">
        <textarea
          value={text}
          onChange={(e) => setDraft(channel, e.target.value.slice(0, MAX_LENGTH))}
          onKeyDown={(e) => {
            // Enter отправляет, Shift+Enter — перенос строки (сервер его всё равно вырежет,
            // но привычное поведение поля важнее).
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleSend();
            }
          }}
          placeholder={canSend ? 'Сообщение…' : 'Недоступно'}
          disabled={!canSend}
          rows={2}
          className="min-h-0 flex-1 resize-none rounded border border-cyber-border bg-cyber-bg-dark px-2 py-1.5 text-xs text-cyber-text placeholder:text-cyber-text-dim disabled:opacity-50"
        />
        <button
          type="button"
          className="btn-primary btn-xs flex items-center gap-1"
          disabled={!canSend || sending || text.trim().length === 0}
          onClick={() => void handleSend()}
        >
          <Send size={12} />
        </button>
      </div>

      <div className="flex justify-between gap-2 text-2xs text-cyber-text-dim">
        <span>{channel === 'global' && 'Кто отвечает в чате — в справке, статья «„Связь“: кто отвечает на вопросы».'}</span>
        <span className="shrink-0">{text.length}/{MAX_LENGTH}</span>
      </div>

      <ConfirmDialog
        isOpen={toDelete !== null}
        title="Удалить сообщение?"
        message={toDelete ? `${toDelete.playerName}: ${toDelete.message}\n\nИсчезнет у всех игроков; текст останется в журнале админки.` : ''}
        type="warning"
        confirmText="Удалить"
        onConfirm={() => {
          if (toDelete) void moderate(toDelete.channel, toDelete.id);
          setToDelete(null);
        }}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}
