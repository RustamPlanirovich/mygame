/**
 * Строка чата — одна на «Чат» и «Гильдию» (bigplan 77). Своё подписано «Вы», обращённое к игроку — с полосой слева:
 * все имена были одного цвета, и свой вопрос с ответом на него искали глазами, помня свой номер.
 */
import type { ReactNode } from 'react';
import { mentionsName } from '../../core/i18n/mentions';
import { clockText } from '../../core/i18n/saveTexts';
import type { ChatMessagePayload } from '../../utils/serverStream';
import { getUserId } from '../../utils/settingsApi';

export function ChatLine({
  message,
  ownName,
  onAuthor,
  clamp = false,
  children,
}: {
  message: ChatMessagePayload;
  ownName: string | undefined;
  /** Модератору имя открывает карточку игрока. */
  onAuthor?: () => void;
  /** Длинное — в две строки: рядом с другими блоками место не для простыни. */
  clamp?: boolean;
  /** Кнопки после текста. */
  children?: ReactNode;
}) {
  const mine = message.playerId === getUserId();
  const toMe = !mine && mentionsName(message.message, ownName);
  const name = mine ? 'Вы' : message.playerName;
  const tone = mine ? 'text-accent' : 'text-cyber-blue';
  return (
    <div className={`text-xs leading-snug ${toMe ? 'border-l-2 border-accent bg-accent/10 pl-1.5' : ''} ${clamp ? 'line-clamp-2' : ''}`}>
      <span className="font-mono text-2xs text-cyber-text-dim">{clockText(message.createdAt, Date.now())}</span>{' '}
      {onAuthor ? (
        <button type="button" className={`place-link font-medium ${tone} hover:underline`} title="Открыть карточку игрока" onClick={onAuthor}>
          {name}
        </button>
      ) : (
        <span className={`font-medium ${tone}`}>{name}</span>
      )}
      <span className="text-cyber-text-dim">: </span>
      {/* Текст всегда как текст: сообщения приходят от других игроков. */}
      <span className="break-words text-cyber-text">{message.message}</span>
      {children}
    </div>
  );
}
