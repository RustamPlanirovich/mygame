import { useEffect, useState, type FormEvent } from 'react';
import { Alert } from '../ui';
import { NameField } from './NameForm';
import { PasswordInput } from './PasswordInput';
import { authErrorMessage } from '../../core/auth/authErrors';
import { PASSWORD_MIN_LENGTH, validateNewPassword } from '../../core/auth/passwordPolicy';
import { NAME_PRIVACY, renameRule } from '../../core/auth/playerName';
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
import { signedEmail } from '../../utils/settingsApi';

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
  /** Вход кончился сам (месяц без игры, сменили пароль, завершили сеанс), а не игрок вышел. */
  expired?: boolean;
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
 *
 * Название и строка об игре — над окном (bigplan 73): новичок видел тёмный экран и слово «Вход», а название и о чём
 * игра узнавал на заставке, то есть уже после входа.
 */
export const AuthForm = ({ resetToken = null, onLeaveReset, expired = false }: AuthFormProps) => {
  const [mode, setMode] = useState<Mode>(resetToken ? 'reset' : 'login');
  const [known] = useState(signedEmail);
  const [email, setEmail] = useState(known);
  const [gameName, setGameName] = useState('');
  const [password, setPassword] = useState('');
  const [passwordRepeat, setPasswordRepeat] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(expired ? 'Вход завершён — войдите снова. Ваша партия на сервере.' : '');
  const [loading, setLoading] = useState(false);
  /** null — ещё спрашиваем; 'unknown' — сервер не ответил, и что он умеет, неизвестно. */
  const [recovery, setRecovery] = useState<RecoveryOptions | 'unknown' | null>(null);
  const [recoveryAttempt, setRecoveryAttempt] = useState(0);
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);
  const [resetCheck, setResetCheck] = useState<ResetCheck>({ status: 'checking' });

  // Умеет ли сервер слать письма и куда писать без них — нужно форме «Забыли пароль?».
  useEffect(() => {
    let cancelled = false;
    void getRecoveryOptions().then((result) => {
      if (cancelled) return;
      // Обрыв связи — не «писем не отправляем»: раньше форма говорила второе в обоих случаях.
      setRecovery(result.ok ? result : 'unknown');
    });
    return () => {
      cancelled = true;
    };
  }, [recoveryAttempt]);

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
    const result = mode === 'login' ? await login(email, password) : await register(email, password, gameName);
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

  // Нажимаемое — не ниже 44 px: строка в 16 px на телефоне доставалась не с первого раза.
  const linkButton = 'w-full py-3.5 text-xs text-content-muted transition-colors hover:text-content-primary sm:py-2.5';
  const field = 'min-h-11 w-full px-2.5 py-1.5 text-sm sm:min-h-0';

  return (
    // По центру — полями auto, а не justify-center: с клавиатурой телефона верх высокой формы уезжал бы за экран.
    <div className="modal-backdrop z-50 flex flex-col items-center overflow-y-auto p-4">
      <header className="mb-4 mt-auto max-w-sm text-center">
        <h1 className="text-xl font-semibold tracking-wide text-content-primary">PROTOCOL: YGGDRASIL</h1>
        <p className="mt-1 text-sm text-accent">Космическая стратегия о заводе</p>
        <p className="mt-1 text-xs text-content-muted">
          Стройте базу, она работает и без вас. Играть можно в браузере и с телефона.
        </p>
      </header>
      <div className="panel mb-auto w-full max-w-sm p-6">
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
                className={field}
                required
              />
            </label>

            {mode === 'register' && (
              <label className="block">
                <span className="stat-label mb-1 block">Имя в игре</span>
                <NameField value={gameName} onChange={setGameName} />
                <span className="mt-1 block text-xs text-content-muted">
                  {NAME_PRIVACY} {renameRule((recovery !== 'unknown' && recovery?.renameDays) || 7)} Оставите пустым — будете
                  «Игрок-…» с номером.
                </span>
              </label>
            )}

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

            <button type="submit" disabled={loading} className="btn-primary btn-lg btn-block mt-1">
              {loading ? 'Загрузка...' : mode === 'login' ? 'Войти' : 'Зарегистрироваться'}
            </button>

            {mode === 'login' ? (
              <>
                {/*
                  Новичку нужна кнопка, а не бледная строка под «Забыли пароль?» (bigplan 73). Но тому, кто здесь уже
                  играл, «новая игра» обещала бы ещё одну партию, а даёт пустой аккаунт (bigplan 77).
                */}
                <button type="button" onClick={() => switchMode('register')} className="btn btn-lg btn-block">
                  {expired || known ? 'Создать аккаунт' : 'Начать новую игру'}
                </button>
                <button type="button" onClick={() => switchMode('forgot')} className={linkButton}>
                  Забыли пароль?
                </button>
              </>
            ) : (
              <button type="button" onClick={() => switchMode('login')} className={linkButton}>
                Уже есть аккаунт? Войдите
              </button>
            )}
          </form>
        )}

        {mode === 'forgot' && (
          <div className="space-y-3">
            {recovery === null ? (
              <p className="text-center text-xs text-content-muted">Загрузка…</p>
            ) : recovery === 'unknown' ? (
              <>
                <Alert tone="warning">{authErrorMessage('NETWORK')}</Alert>
                <button
                  type="button"
                  onClick={() => {
                    setRecovery(null);
                    setRecoveryAttempt((n) => n + 1);
                  }}
                  className="btn-primary btn-lg btn-block"
                >
                  Повторить
                </button>
              </>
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
                    className={field}
                    required
                  />
                </label>
                {errorBox}
                <button type="submit" disabled={loading} className="btn-primary btn-lg btn-block">
                  {loading ? 'Отправляем…' : 'Отправить ссылку'}
                </button>
                <SupportContact contact={recovery.contact} lead="Нет доступа к почте? Напишите администрации:" />
              </form>
            ) : (
              <>
                <Alert tone="warning" title="Письмом восстановить нельзя: сервер их не отправляет">
                  Аккаунт и база на месте. Новый пароль вы зададите сами по одноразовой ссылке — её создаёт
                  администратор.
                </Alert>
                {recovery.contact ? (
                  <SupportContact contact={recovery.contact} lead="Попросите ссылку здесь:" />
                ) : (
                  /* Раньше — «напишите администрации» и ни слова куда. Адреса нет, но путь есть (bigplan 73). */
                  <div className="space-y-1.5 text-xs text-content-muted">
                    <p className="text-content-primary">Как получить ссылку:</p>
                    <p>1. Игра ещё открыта в другом браузере или на другом устройстве? Напишите оттуда: «Чат» → «Связь».</p>
                    <p>2. Нигде не открыта — попросите того, кто дал вам адрес игры, передать это администратору.</p>
                    <p>Назовите e-mail, с которым регистрировались.</p>
                  </div>
                )}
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
                <button type="button" onClick={() => switchMode('forgot')} className="btn-primary btn-lg btn-block">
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
                <button type="submit" disabled={loading} className="btn-primary btn-lg btn-block">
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
