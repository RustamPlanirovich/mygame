import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { KeyRound, MonitorSmartphone } from 'lucide-react';
import { Alert } from '../ui';
import { PasswordInput } from './PasswordInput';
import { authErrorMessage } from '../../core/auth/authErrors';
import { PASSWORD_MIN_LENGTH, validateNewPassword } from '../../core/auth/passwordPolicy';
import { describeUserAgent } from '../../core/auth/userAgent';
import {
  changePassword,
  endSession,
  listSessions,
  logoutOtherSessions,
  type SessionInfo,
} from '../../utils/authApi';

const formatWhen = (value: string) =>
  new Date(value).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

/**
 * Безопасность аккаунта в профиле (bigplan 55): смена пароля и устройства, где выполнен вход.
 * До этого пункта сменить пароль мог только администратор, а увидеть свои сессии — никто.
 */
export const AccountSecurity = ({ email }: { email?: string }) => {
  const [formOpen, setFormOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [sessionsError, setSessionsError] = useState('');

  const reloadSessions = useCallback(async () => {
    const result = await listSessions();
    if (result.ok) {
      setSessions(result.sessions);
      setSessionsError('');
    } else {
      setSessionsError(authErrorMessage(result));
    }
  }, []);

  useEffect(() => {
    void reloadSessions();
  }, [reloadSessions]);

  const closeForm = () => {
    setFormOpen(false);
    setCurrent('');
    setNext('');
    setRepeat('');
    setError('');
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const problem = validateNewPassword(next, email);
    if (problem) {
      setError(authErrorMessage(problem));
      return;
    }
    if (next !== repeat) {
      setError(authErrorMessage('PASSWORDS_DIFFER'));
      return;
    }
    setBusy(true);
    const result = await changePassword(current, next);
    setBusy(false);
    if (!result.ok) {
      setError(authErrorMessage(result));
      return;
    }
    closeForm();
    setNotice(
      result.sessionsRevoked > 0
        ? `Пароль изменён. Вход на других устройствах завершён: ${result.sessionsRevoked}.`
        : 'Пароль изменён.',
    );
    void reloadSessions();
  };

  const handleEndSession = async (id: number) => {
    setBusy(true);
    const result = await endSession(id);
    setBusy(false);
    if (!result.ok) setSessionsError(authErrorMessage(result));
    void reloadSessions();
  };

  const handleLogoutOthers = async () => {
    setBusy(true);
    const result = await logoutOtherSessions();
    setBusy(false);
    if (result.ok) setNotice(`Вход на других устройствах завершён: ${result.sessionsRevoked}.`);
    else setSessionsError(authErrorMessage(result));
    void reloadSessions();
  };

  const others = sessions?.filter((s) => !s.current).length ?? 0;

  return (
    <div className="space-y-3 rounded-md border border-edge bg-surface-3 p-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-content-primary">
        <KeyRound className="h-4 w-4" />
        Пароль и вход
      </h3>

      {notice && (
        <Alert tone="info" onDismiss={() => setNotice('')}>
          {notice}
        </Alert>
      )}

      {formOpen ? (
        <form onSubmit={handleChangePassword} className="space-y-2">
          <label className="block">
            <span className="stat-label mb-1 block">Текущий пароль</span>
            <PasswordInput value={current} onChange={setCurrent} autoComplete="current-password" autoFocus />
          </label>
          <label className="block">
            <span className="stat-label mb-1 flex items-baseline justify-between">
              <span>Новый пароль</span>
              <span className="text-xs normal-case tracking-normal text-content-muted">
                не короче {PASSWORD_MIN_LENGTH} символов
              </span>
            </span>
            <PasswordInput value={next} onChange={setNext} autoComplete="new-password" />
          </label>
          <label className="block">
            <span className="stat-label mb-1 block">Повторите новый пароль</span>
            <PasswordInput value={repeat} onChange={setRepeat} autoComplete="new-password" />
          </label>
          {error && <Alert tone="danger">{error}</Alert>}
          <p className="text-xs text-content-muted">
            Это устройство останется в игре, на остальных вход завершится.
          </p>
          <div className="flex gap-2">
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? 'Сохраняем…' : 'Сменить пароль'}
            </button>
            <button type="button" className="btn-ghost" onClick={closeForm}>
              Отмена
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="btn hud-touch" onClick={() => setFormOpen(true)}>
          <KeyRound className="h-3.5 w-3.5" /> Сменить пароль
        </button>
      )}

      <div className="space-y-2 border-t border-edge pt-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-sm text-content-primary">
            <MonitorSmartphone className="h-4 w-4" /> Где выполнен вход
          </span>
          {others > 0 && (
            <button type="button" className="btn hud-touch" disabled={busy} onClick={() => void handleLogoutOthers()}>
              Выйти на других устройствах
            </button>
          )}
        </div>

        {sessionsError && <Alert tone="danger">{sessionsError}</Alert>}
        {sessions === null && !sessionsError && (
          <p className="text-xs text-content-muted">Загрузка…</p>
        )}
        {sessions?.map((session) => (
          <div
            key={session.id}
            className="flex items-center justify-between gap-2 rounded border border-edge bg-surface-2 px-3 py-2"
          >
            <div className="min-w-0 text-xs">
              <div className="flex items-center gap-2 text-content-primary">
                <span className="truncate">{describeUserAgent(session.user_agent)}</span>
                {session.current && (
                  <span className="badge shrink-0">
                    это устройство
                  </span>
                )}
              </div>
              <div className="text-content-muted">
                {session.ip_address ? `${session.ip_address} · ` : ''}активность {formatWhen(session.last_activity_at)}
              </div>
            </div>
            {!session.current && (
              <button
                type="button"
                className="btn btn-ghost hud-touch shrink-0"
                disabled={busy}
                onClick={() => void handleEndSession(session.id)}
              >
                Завершить
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
