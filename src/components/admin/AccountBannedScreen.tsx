/**
 * «АККАУНТ ЗАБЛОКИРОВАН» — для того, кого заблокировали во время игры (аудит 12.2026, п. 181).
 *
 * До него игрок продолжал играть: автосейв молча получал отказ, и всё сделанное после блокировки
 * пропадало без единого слова. Экран закрывает игру целиком и не закрывается — играть дальше
 * бессмысленно, прогресс уже не запишется.
 */

import { createPortal } from 'react-dom';
import { Ban } from 'lucide-react';
import { useServerNoticeStore } from '../../features/serverNoticeStore';
import { formatAbsolute } from '../../utils/adminFormat';
import { logout } from '../../utils/settingsApi';

export function AccountBannedScreen() {
  const ban = useServerNoticeStore((s) => s.ban);
  if (!ban) return null;

  const leave = () => {
    void logout().finally(() => window.location.reload());
  };

  // Портал и слой выше модальных окон: блокировка могла застать игрока в открытом окне.
  return createPortal(
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="account-banned-title"
      className="fixed inset-0 flex items-center justify-center p-4"
      style={{ zIndex: 1000, background: 'rgba(0, 0, 0, 0.88)' }}
    >
      <div className="panel w-full max-w-md space-y-3 p-5 text-sm text-content-secondary">
        <h2 id="account-banned-title" className="flex items-center gap-2 text-base font-semibold text-danger">
          <Ban size={18} aria-hidden="true" />
          Аккаунт заблокирован
        </h2>
        <p className="whitespace-pre-wrap break-words">
          Причина: {ban.reason?.trim() || 'администратор её не указал'}
        </p>
        <p>
          Срок: {ban.permanent || !ban.until ? 'бессрочно' : `до ${formatAbsolute(ban.until)}`}
        </p>
        <p className="text-xs text-content-faint">
          Партия сохранена на момент последней записи. То, что произошло после блокировки, не запишется.
        </p>
        <button type="button" onClick={leave} className="btn btn-block" autoFocus>
          Выйти из аккаунта
        </button>
      </div>
    </div>,
    document.body,
  );
}
