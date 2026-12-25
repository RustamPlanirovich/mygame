/**
 * «ВЫШЛО ОБНОВЛЕНИЕ» — спокойное предложение в шапке (bigplan 77).
 *
 * Само страницу не обновляет: игрок может быть посреди боя или стройки. Старая вкладка продолжает играть и сохранять,
 * пока партию не запишет новая версия, — поэтому здесь предложение, а не требование.
 */
import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { ConfirmDialog } from '../ConfirmDialog';
import { useSaveSession } from '../../../features/saveRevision';
import { useBuildWatch } from '../../../utils/buildWatch';
import { notify } from '../../../utils/notifications';
import { saveAndReload } from '../../../utils/reloadPage';

export function UpdateOffer() {
  const outdated = useBuildWatch((s) => s.outdated);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  // Запись остановлена или нужен вход — сохранить перед обновлением не выйдет, об этом говорит своё окно (SaveGuard).
  const blocked = useSaveSession((s) => s.halt !== null || s.authLost);
  if (!outdated || blocked) return null;

  const update = async () => {
    setAsking(false);
    setBusy(true);
    if (await saveAndReload()) return;
    setBusy(false);
    notify.warning('Сохранить игру не вышло, поэтому страница не обновлена. Попробуйте через минуту.', 7_000);
  };

  return (
    <>
      <button
        type="button"
        disabled={busy}
        title="Вышла новая версия игры. Клик: сохранить и обновить"
        aria-label="Вышло обновление"
        onClick={() => setAsking(true)}
        className="hud-tool flex h-full items-center gap-1.5 px-2 text-2xs font-semibold text-accent transition-colors hover:bg-white/[0.06]"
      >
        <RefreshCw size={14} className={busy ? 'animate-spin' : undefined} />
        <span className="whitespace-nowrap">
          {busy ? 'Сохраняю…' : (
            <>
              <span className="hidden sm:inline">Вышло обновление ▸</span>
              <span className="sm:hidden">Обновление</span>
            </>
          )}
        </span>
      </button>
      {asking && (
        <ConfirmDialog
          isOpen
          title="Вышло обновление"
          message="Игра сохранится, и страница откроется заново — это несколько секунд. Можно и позже: пока эта вкладка работает как прежде."
          confirmText="Сохранить и обновить"
          cancelText="Позже"
          onConfirm={() => void update()}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  );
}
