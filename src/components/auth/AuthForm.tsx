import { useEffect, useState, type FormEvent } from 'react';
import { Alert } from '../ui';
import { PasswordInput } from './PasswordInput';
import { authErrorMessage } from '../../core/auth/authErrors';
import { PASSWORD_MIN_LENGTH, validateNewPassword } from '../../core/auth/passwordPolicy';
import { supportContactHref } from '../../core/auth/supportContact';
import {
  checkResetToken,
  completeSignIn,
  confirmPasswordReset,
  getRecoveryOptions,
  login,
  register,
  requestPasswordReset,
  type RecoveryOptions,
} from '../../utils/authApi';

type Mode = 'login' | 'register' | 'forgot' | 'reset';

type ResetCheck =
  | { status: 'checking' }
  | { status: 'valid'; email: string }
  | { status: 'invalid'; message: string };

interface AuthFormProps {
  /** Токен из ссылки `/#reset=…` — форма открывается сразу на вводе нового пароля. */
  resetToken?: string | null;
  /** Игрок ушёл со страницы сброса: App убирает токен из адреса и решает, что показать. */
  onLeaveReset?: () => void;
}

/** Куда писать, если письма нет. Пустой контакт — ничего не рисуем. */
const SupportContact = ({ contact, lead }: { contact: string | null | undefined; lead: string }) => {
  if (!contact) return null;
  const href = supportContactHref(contact);
  return (
    <p className="text-xs text-content-muted">
      {lead}{' '}
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="text-accent underline-offset-2 hover:underline">
          {contact}
        </a>
      ) : (
        <span className="text-content-primary">{contact}</span>
      )}
    </p>
  );
};

/*
 * Пропа onSuccess здесь нет намеренно: после успешного входа форма делает
 * window.location.reload() ради чистой инициализации сторов (completeSignIn), так что колбэк
 * в родителя всё равно не успел бы ничего изменить.
 *
 * До bigplan 55 здесь были только «Вход» и «Регистрация»: игрок, забывший пароль, не находил
 * ни сброса, ни восстановления.
 */
export const AuthForm = ({ resetToken = null, onLeaveReset }: AuthFormProps) => {
  const [mode, setMode] = useState<Mode>(resetToken ? 'reset' : 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordRepeat, setPasswordRepeat] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [recovery, setRecovery] = useState<RecoveryOptions | null>(null);
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);
  const [resetCheck, setResetCheck] = useState<ResetCheck>({ status: 'checking' });

  // Умеет ли сервер слать письма и куда писать без них — нужно форме «Забыли пароль?».
  useEffect(() => {
    let cancelled = false;
    void getRecoveryOptions().then((result) => {
      if (cancelled) return;
      setRecovery(result.ok ? result : { email: false, contact: null, passwordMinLength: PASSWORD_MIN_LENGTH });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Ссылка из письма: сразу говорим, жива ли она, а не после того, как игрок придумал пароль.
  useEffect(() => {
    if (!resetToken) return;
    let cancelled = false;
    setMode('reset');
    setResetCheck({ status: 'checking' });
    void checkResetToken(resetToken).then((result) => {
      if (cancelled) return;
      setResetCheck(
        result.ok
          ? { status: 'valid', email: result.email }
          : { status: 'invalid', message: authErrorMessage(result) },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [resetToken]);

  const switchMode = (next: Mode) => {
    if (mode === 'reset' && next !== 'reset') onLeaveReset?.();
    setMode(next);
    setError('');
    setNotice('');
    setPassword('');
    setPasswordRepeat('');
    setResetSentTo(null);
  };

  /** Новый пароль и повтор — общая проверка регистрации и сброса. */
  const newPasswordError = (ownerEmail?: string): string | null => {
    const problem = validateNewPassword(password, ownerEmail);
    if (problem) return authErrorMessage(problem);
    if (password !== passwordRepeat) return authErrorMessage('PASSWORDS_DIFFER');
    return null;
  };

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (mode === 'register') {
      const problem = newPasswordError(email);
      if (problem) {
        setError(problem);
        return;
      }
    }
    setLoading(true);
    const result = mode === 'login' ? await login(email, password) : await register(email, password);
    if (result.ok && result.token) {
      await completeSignIn(result.token);
      return;
    }
    // ok без токена вход и регистрация не возвращают — это сбой, а не отказ с понятной причиной.
    setError(authErrorMessage(result.ok ? undefined : result));
    setLoading(false);
  };

  const handleForgot = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const result = await requestPasswordReset(email);
    setLoading(false);
    if (result.ok) setResetSentTo(email.trim());
    else setError(authErrorMessage(result));
  };

  const handleReset = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetToken) return;
    setError('');
    const problem = newPasswordError();
    if (problem) {
      setError(problem);
      return;
    }
    setLoading(true);
    const result = await confirmPasswordReset(resetToken, password);
    if (result.ok && result.token) {
      await completeSignIn(result.token);
      return;
    }
    setLoading(false);
    if (result.ok) {
      // Пароль сменён, но сессию сервер не выдал (аккаунт заблокирован) — причину покажет вход.
      switchMode('login');
      setNotice('Пароль изменён. Войдите с новым паролем.');
      return;
    }
    if (result.error?.startsWith('RESET_TOKEN_')) {
      setResetCheck({ status: 'invalid', message: authErrorMessage(result) });
      return;
    }
    setError(authErrorMessage(result));
  };

  const title = {
    login: 'Вход',
    register: 'Регистрация',
    forgot: 'Восстановление доступа',
    reset: 'Новый пароль',
  }[mode];

  const errorBox = error && (
    <div className="rounded border border-danger/20 bg-danger/10 px-2.5 py-1.5 text-xs text-danger" role="alert">
      {error}
    </div>
  );

  const linkButton = 'w-full text-xs text-content-muted transition-colors hover:text-content-primary';

  return (
    <div className="modal-backdrop z-50 flex items-center justify-center">
      <div className="panel z-50 mx-4 w-full max-w-sm p-6">
        <h2 className="mb-5 text-center text-lg font-semibold">{title}</h2>

        {(mode === 'login' || mode === 'register') && (
          <form onSubmit={handleSignIn} className="space-y-3">
            {notice && <Alert tone="info">{notice}</Alert>}
            <label className="block">
              <span className="stat-label mb-1 block">Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete={mode === 'login' ? 'username' : 'email'}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="w-full px-2.5 py-1.5 text-sm"
                required
              />
            </label>

            <label className="block">
              <span className="stat-label mb-1 flex items-baseline justify-between">
                <span>Пароль</span>
                {mode === 'register' && (
                  <span className="text-3xs normal-case tracking-normal text-content-faint">
                    не короче {PASSWORD_MIN_LENGTH} символов
                  </span>
                )}
              </span>
              <PasswordInput
                value={password}
                onChange={setPassword}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              />
            </label>

            {mode === 'register' && (
              <label className="block">
                <span className="stat-label mb-1 block">Повторите пароль</span>
                <PasswordInput value={passwordRepeat} onChange={setPasswordRepeat} autoComplete="new-password" />
              </label>
            )}

            {errorBox}

            <button type="submit" disabled={loading} className="btn-primary btn-block mt-1">
              {loading ? 'Загрузка...' : mode === 'login' ? 'Войти' : 'Зарегистрироваться'}
            </button>

            {mode === 'login' && (
              <button type="button" onClick={() => switchMode('forgot')} className={linkButton}>
                Забыли пароль?
              </button>
            )}

            <button
              type="button"
              onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
              className={linkButton}
            >
              {mode === 'login' ? 'Нет аккаунта? Зарегистрируйтесь' : 'Уже есть аккаунт? Войдите'}
            </button>
          </form>
        )}

        {mode === 'forgot' && (
          <div className="space-y-3">
            {recovery === null ? (
              <p className="text-center text-xs text-content-muted">Загрузка…</p>
            ) : resetSentTo ? (
              <>
                <Alert tone="info" title="Проверьте почту">
                  Если аккаунт с адресом {resetSentTo} существует, на него уже отправлено письмо со
                  ссылкой. Ссылка действует 1 час. Письма нет несколько минут — загляните в «Спам».
                </Alert>
                <button type="button" onClick={() => setResetSentTo(null)} className={linkButton}>
                  Отправить ещё раз или на другой адрес
                </button>
                <SupportContact contact={recovery.contact} lead="Письмо так и не пришло? Напишите администрации:" />
              </>
            ) : recovery.email ? (
              <form onSubmit={handleForgot} className="space-y-3">
                <p className="text-xs text-content-muted">
                  Введите e-mail, с которым регистрировались. Пришлём ссылку, по которой можно задать
                  новый пароль.
                </p>
                <label className="block">
                  <span className="stat-label mb-1 block">Email</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoFocus
                    className="w-full px-2.5 py-1.5 text-sm"
                    required
                  />
                </label>
                {errorBox}
                <button type="submit" disabled={loading} className="btn-primary btn-block">
                  {loading ? 'Отправляем…' : 'Отправить ссылку'}
                </button>
                <SupportContact contact={recovery.contact} lead="Нет доступа к почте? Напишите администрации:" />
              </form>
            ) : (
              <>
                <Alert tone="warning" title="Письмом восстановить пока нельзя">
                  Отправка писем на сервере ещё не настроена. Напишите администрации: вам пришлют
                  одноразовую ссылку, по которой вы сами зададите новый пароль.
                </Alert>
                <SupportContact contact={recovery.contact} lead="Связаться:" />
              </>
            )}
            <button type="button" onClick={() => switchMode('login')} className={linkButton}>
              Вернуться ко входу
            </button>
          </div>
        )}

        {mode === 'reset' && (
          <div className="space-y-3">
            {resetCheck.status === 'checking' && (
              <p className="text-center text-xs text-content-muted">Проверяем ссылку…</p>
            )}
            {resetCheck.status === 'invalid' && (
              <>
                <Alert tone="danger">{resetCheck.message}</Alert>
                <button type="button" onClick={() => switchMode('forgot')} className="btn-primary btn-block">
                  Запросить новую ссылку
                </button>
              </>
            )}
            {resetCheck.status === 'valid' && (
              <form onSubmit={handleReset} className="space-y-3">
                <p className="text-xs text-content-muted">
                  Аккаунт: <span className="font-mono text-content-primary">{resetCheck.email}</span>
                </p>
                {/* Скрытое поле с адресом — менеджер паролей сохранит новый пароль к нужному аккаунту. */}
                <input type="text" value={resetCheck.email} autoComplete="username" readOnly hidden />
                <label className="block">
                  <span className="stat-label mb-1 flex items-baseline justify-between">
                    <span>Новый пароль</span>
                    <span className="text-3xs normal-case tracking-normal text-content-faint">
                      не короче {PASSWORD_MIN_LENGTH} символов
                    </span>
                  </span>
                  <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" autoFocus />
                </label>
                <label className="block">
                  <span className="stat-label mb-1 block">Повторите пароль</span>
                  <PasswordInput value={passwordRepeat} onChange={setPasswordRepeat} autoComplete="new-password" />
                </label>
                {errorBox}
                <button type="submit" disabled={loading} className="btn-primary btn-block">
                  {loading ? 'Сохраняем…' : 'Сохранить и войти'}
                </button>
                <p className="text-3xs text-content-faint">
                  После смены пароля вход на всех остальных устройствах завершится.
                </p>
              </form>
            )}
            <button type="button" onClick={() => switchMode('login')} className={linkButton}>
              Вернуться ко входу
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
