/**
 * Последние сообщения гильдии (bigplan 77). Здесь жил второй чат: без времени, с опросом раз в десять секунд и своим
 * черновиком, а прочитанное в нём оставалось непрочитанным в «Чате». Теперь сообщения одни на оба места.
 */
import { useEffect, useRef, useState } from 'react';
import { selectOwnName, useOwnNameStore } from '../../../features/ownNameStore';
import { useChatStore } from '../../../features/chatStore';
import { PlaceLink } from '../PlaceLink';
import { ChatLine } from '../ChatLine';

const SHOWN = 3;

export function GuildChatPreview({ guildId }: { guildId: string }) {
  const messages = useChatStore((s) => s.guild);
  const unread = useChatStore((s) => s.unreadBy.guild);
  const loadGuildHistory = useChatStore((s) => s.loadGuildHistory);
  const clearUnread = useChatStore((s) => s.clearUnread);
  const askChannel = useChatStore((s) => s.askChannel);
  const ownName = useOwnNameStore(selectOwnName);
  const blockRef = useRef<HTMLElement | null>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => void loadGuildHistory(guildId), [guildId, loadGuildHistory]);

  useEffect(() => {
    const block = blockRef.current;
    if (!block) return;
    const observer = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting), { threshold: 0.6 });
    observer.observe(block);
    return () => observer.disconnect();
  }, []);

  // Прочитано то, что поместилось: новых больше, чем показано, — счётчик остаётся и зовёт в чат.
  useEffect(() => {
    if (seen && unread > 0 && unread <= SHOWN) clearUnread('guild');
  }, [seen, unread, clearUnread]);

  return (
    <section ref={blockRef} className="space-y-2 rounded-md border border-edge bg-surface-3 p-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-content-primary">
          Чат гильдии
          {unread > SHOWN && <span className="ml-2 font-normal text-accent">новых: {unread}</span>}
        </h4>
        <PlaceLink target={{ to: 'section', section: 'chat' }} onGo={() => askChannel('guild')} className="hud-touch text-xs">
          Открыть чат
        </PlaceLink>
      </div>
      {messages.length === 0 ? (
        <p className="text-xs text-content-muted">Здесь пока тихо — напишите первым.</p>
      ) : (
        <div className="space-y-1.5">
          {messages.slice(-SHOWN).map((message) => (
            <ChatLine key={message.id} message={message} ownName={ownName} clamp />
          ))}
        </div>
      )}
    </section>
  );
}
