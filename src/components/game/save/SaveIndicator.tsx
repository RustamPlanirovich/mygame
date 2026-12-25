/**
 * СОХРАНЕНО ЛИ — в правом конце шапки (аудит 12.2026, п. 19).
 *
 * Обрыв сети раньше не был виден вовсе: автосейвы падали в консоль, а игрок узнавал об этом после
 * перезагрузки. Пока всё в порядке — один неяркий значок; слова появляются, только когда прогресс
 * не доезжает до сервера. Клик — записать сейчас, а если дело в споре вкладок или входе, то
 * снова показать вопрос.
 */
import { useEffect, useRef, useState } from 'react';
import { Cloud, CloudOff } from 'lucide-react';
import { useGameStore } from '../../../features/gameStore';
import { OFFLINE_HINT, saveStatus } from '../../../features/saveStatus';
import { useSaveSession } from '../../../features/saveRevision';
import { browserOffline } from '../../../utils/connection';
import { notify } from '../../../utils/notifications';
import { useSaveGuard } from './saveGuardStore';
import { UpdateOffer } from './UpdateOffer';

export function SaveIndicator() {
  const saving = useSaveSession((s) => s.saving);
  const lastSavedAt = useSaveSession((s) => s.lastSavedAt);
  const failingSince = useSaveSession((s) => s.failingSince);
  const lastError = useSaveSession((s) => s.lastError);
  const authLost = useSaveSession((s) => s.authLost);
  const halt = useSaveSession((s) => s.halt);
  const reopen = useSaveGuard((s) => s.reopen);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const id = window.setInterval(refresh, 5000);
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
    };
  }, []);

  const { label, title, click, offline } = saveStatus({ lastSavedAt, failingSince, lastError, authLost, halt }, now, browserOffline());

  // Беду видели — о её конце тоже говорим: иначе игрок не знает, можно ли уже закрывать вкладку (bigplan 77).
  const lostAt = useRef<number | null>(null);
  useEffect(() => {
    if (offline) lostAt.current ??= Date.now();
    else if (lostAt.current !== null && failingSince === null && lastSavedAt !== null && lastSavedAt >= lostAt.current) {
      lostAt.current = null;
      notify.success('Связь вернулась, игра сохранена');
    }
  }, [offline, failingSince, lastSavedAt]);

  const onClick = async () => {
    if (click === 'question') return reopen();
    const result = await useGameStore.getState().saveGame();
    // Нажал и ничего не увидел — нажмёт ещё раз, а потом обновит страницу.
    if (!result.ok && (browserOffline() || result.error === 'NETWORK')) notify.info(OFFLINE_HINT, 7_000);
  };

  const Icon = label ? CloudOff : Cloud;
  const tone = label ? 'text-warning' : saving ? 'text-accent' : 'text-content-faint';
  return (
    <>
      <UpdateOffer />
      <button
        type="button"
        title={title}
        aria-label={title}
        onClick={() => void onClick()}
        className="hud-tool flex h-full items-center gap-1.5 px-2 text-2xs font-semibold transition-colors hover:bg-white/[0.06]"
      >
        <Icon size={14} className={`transition-colors ${tone}`} />
        {label && <span className="whitespace-nowrap text-warning">{label}</span>}
      </button>
    </>
  );
}
