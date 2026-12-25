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
import { ChevronDown, LifeBuoy, Trash2, Users, Globe, WifiOff } from 'lucide-react';
import { selectActiveMessages, useChatStore, type ChatChannel } from '../../features/chatStore';
import { selectContactBadge, useContactStore } from '../../features/contactStore';
import { useGameStore } from '../../features/gameStore';
import { useMarketStore } from '../../features/marketStore';
import { selectOwnName, useOwnNameStore } from '../../features/ownNameStore';
import { useUiStore } from '../../features/uiStore';
import { currentChapter, selectChapterPrestige } from '../../core/constants/chapters';
import { openAdmin } from '../../features/adminWindow';
import { EmptyState, Tabs, type TabItem } from '../ui';
import { ChatLine } from './ChatLine';
import { ConfirmDialog } from './ConfirmDialog';
import { ContactPanel } from './ContactPanel';
import { MessageComposer } from './MessageComposer';
import type { ChatMessagePayload } from '../../utils/serverStream';

const MAX_LENGTH = 500;

export function ChatPanel({ streamOnline = true }: { streamOnline?: boolean }) {
  const channel = useChatStore((s) => s.channel);
  const setChannel = useChatStore((s) => s.setChannel);
  const unreadBy = useChatStore((s) => s.unreadBy);
  const contactBadge = useContactStore(selectContactBadge);
  // Ждёт ответ или вопрос — открываемся сразу на нём; пришли за каналом по ссылке — на канале.
  const [showContact, setShowContact] = useState(() => contactBadge > 0 && useChatStore.getState().asked === null);
  useEffect(() => useChatStore.getState().askChannel(null), []);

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
  const scrolledUp = useChatStore((s) => s.scrolledUp);
  const setScrolledUp = useChatStore((s) => s.setScrolledUp);
  const newBelow = useChatStore((s) => s.unreadBy[s.channel]);
  const ownName = useOwnNameStore(selectOwnName);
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

  // Открытый канал на экране — непрочитанного в нём нет (в соседнем счётчик остаётся). Листает старое — есть.
  useEffect(() => {
    if (!scrolledUp) clearUnread();
  }, [clearUnread, channel, messages.length, scrolledUp]);
  useEffect(() => () => setScrolledUp(false), [setScrolledUp]);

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
    setScrolledUp(false);
  }, [channel, setScrolledUp]);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const toNewest = () => {
    stickRef.current = true;
    setScrolledUp(false);
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  const canSend = channel === 'global' || Boolean(myGuild?.id);

  const handleSend = async () => {
    const value = text.trim();
    if (!value || value.length > MAX_LENGTH || sending) return;

    setSending(true);
    // Своё сообщение игрок хочет видеть, даже если до этого листал старые.
    toNewest();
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

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={listRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            setScrolledUp(!stickRef.current);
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
              <ChatLine
                key={m.id}
                message={m}
                ownName={ownName}
                onAuthor={canModerate ? () => openAdmin({ tab: 'players', playerId: m.playerId }) : undefined}
              >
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
              </ChatLine>
            ))
          )}
        </div>
        {/* Листаешь старое — новое приходило молча. */}
        {scrolledUp && newBelow > 0 && (
          <button
            type="button"
            className="btn-primary hud-touch absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full px-3 py-1 text-xs"
            onClick={toNewest}
          >
            Новые: {newBelow} <ChevronDown size={12} aria-hidden="true" />
          </button>
        )}
      </div>

      {error && <div className="text-[11px] text-cyber-red">{error}</div>}

      <MessageComposer
        // Свой черновик у каждого канала — и поле своё: курсор прежнего канала здесь ни при чём.
        key={channel}
        value={text}
        onChange={(next) => setDraft(channel, next)}
        onSend={() => void handleSend()}
        placeholder={canSend ? 'Сообщение…' : 'Недоступно'}
        max={MAX_LENGTH}
        countFrom={400}
        rows={2}
        busy={sending}
        disabled={!canSend}
      />

      {channel === 'global' && (
        <button type="button" className="place-link self-start text-xs" onClick={() => useUiStore.getState().openHelp({ entryId: 'contact' })}>
          Кто отвечает в чате<span aria-hidden="true"> ▸</span>
        </button>
      )}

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
