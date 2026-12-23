/**
 * Вход поверх идущей партии (аудит 12.2026, п. 20).
 *
 * Сессия живёт месяц, и после её конца игра продолжалась, молча ничего не сохраняя. Обычная форма
 * входа перезагружает страницу — вместе с несохранённым. Здесь меняется только токен.
 */
import { useState, type FormEvent } from 'react';
import { Alert, Modal } from '../../ui';
import { PasswordInput } from '../../auth/PasswordInput';
import { authErrorMessage } from '../../../core/auth/authErrors';
import { snapshotWorkingSave, useGameStore } from '../../../features/gameStore';
import { closeSaveSession, patchSaveSession } from '../../../features/saveRevision';
import { login } from '../../../utils/authApi';
import { removeAuthToken, setAuthToken } from '../../../utils/settingsApi';

export function ReloginDialog({ email, onLater }: { email: string; onLater: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const result = await login(email, password);
    if (result.ok && result.token) {
      setAuthToken(result.token);
      patchSaveSession({ authLost: false });
      await useGameStore.getState().saveGame();
      return;
    }
    setError(authErrorMessage(result.ok ? undefined : result));
    setBusy(false);
  };

  /** Полная форма входа: другой аккаунт, сброс пароля. Партия ждёт хозяина в локальном снимке. */
  const toSignIn = () => {
    snapshotWorkingSave();
    closeSaveSession();
    removeAuthToken();
    window.location.reload();
  };

  return (
    <Modal
      open
      onClose={onLater}
      dismissOnBackdrop={false}
      size="sm"
      title="Войдите снова"
      subtitle="Вход устарел. Партия на экране цела, но не сохраняется."
    >
      <form onSubmit={(e) => void submit(e)} className="space-y-3 p-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="text-sm text-content-secondary">{email}</div>
        <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" autoFocus />
        <button type="submit" disabled={busy || !password} className="btn-primary w-full">
          {busy ? 'Вход…' : 'Войти и сохранить'}
        </button>
        <button type="button" onClick={toSignIn} className="btn w-full">
          Другой аккаунт или забыли пароль
        </button>
      </form>
    </Modal>
  );
}
