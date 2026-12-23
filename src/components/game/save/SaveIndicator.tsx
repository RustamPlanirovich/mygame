/**
 * СОХРАНЕНО ЛИ — в правом конце шапки (аудит 12.2026, п. 19).
 *
 * Обрыв сети раньше не был виден вовсе: автосейвы падали в консоль, а игрок узнавал об этом после
 * перезагрузки. Пока всё в порядке — один неяркий значок; слова появляются, только когда прогресс
 * не доезжает до сервера. Клик — записать сейчас, а если дело в споре вкладок или входе, то
 * снова показать вопрос.
 */
import { useEffect, useState } from 'react';
import { Cloud, CloudOff } from 'lucide-react';
import { useGameStore } from '../../../features/gameStore';
import { agoText, saveProblemText, spanText } from '../../../features/savePolicy';
import { useSaveSession } from '../../../features/saveRevision';
import { useSaveGuard } from './saveGuardStore';

/** Один сорвавшийся автосейв — не новость: следующий через пять секунд. */
const QUIET_MS = 15_000;

export function SaveIndicator() {
  const saving = useSaveSession((s) => s.saving);
  const lastSavedAt = useSaveSession((s) => s.lastSavedAt);
  const failingSince = useSaveSession((s) => s.failingSince);
  const lastError = useSaveSession((s) => s.lastError);
  const authLost = useSaveSession((s) => s.authLost);
  const halted = useSaveSession((s) => s.halt !== null);
  const reopen = useSaveGuard((s) => s.reopen);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  const saved = lastSavedAt === null ? 'Ещё не сохранялось' : `Сохранено ${agoText(now - lastSavedAt)}`;
  const question = halted || authLost;
  const failing = failingSince !== null && now - failingSince >= QUIET_MS;

  let label: string | null = null;
  let title = `${saved}\nКлик: сохранить сейчас`;
  if (halted) {
    label = 'не сохраняется';
    title = 'Партия изменена в другом месте — эта вкладка не сохраняется\nКлик: выбрать, что оставить';
  } else if (authLost) {
    label = 'нужен вход';
    title = `Вход устарел — прогресс не сохраняется\n${saved}\nКлик: войти снова`;
  } else if (failing) {
    label = `не сохранено ${spanText(now - (lastSavedAt ?? failingSince))}`;
    title = `${saveProblemText(lastError ?? 'NETWORK')}\n${saved}\nКлик: попробовать сейчас`;
  }

  const Icon = label ? CloudOff : Cloud;
  const tone = label ? 'text-warning' : saving ? 'text-accent' : 'text-content-faint';
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={() => (question ? reopen() : void useGameStore.getState().saveGame())}
      className="hud-tool flex h-full items-center gap-1.5 px-2 text-2xs font-semibold transition-colors hover:bg-white/[0.06]"
    >
      <Icon size={14} className={`transition-colors ${tone}`} />
      {label && <span className="whitespace-nowrap text-warning">{label}</span>}
    </button>
  );
}
