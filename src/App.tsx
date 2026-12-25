import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AuthForm } from './components/auth/AuthForm';
import { BootScreen } from './components/game/save/BootScreen';
import { setSaveUser } from './features/saveRevision';
import type { SignedInUser } from './GameApp';
import { useBackButton } from './hooks/useBackButton';
import { useGameModule } from './hooks/useGameModule';
import { useHudTheme } from './hooks/useHudTheme';
import type { AdminRole } from './utils/adminApi';
import { clearResetTokenFromLocation, readResetTokenFromLocation } from './utils/authApi';
import { cleanupLegacyLocalStorage } from './utils/cleanupLocalStorage';
import { getCurrentSession, isAuthenticated, rememberSignedEmail, SESSION_UNREACHABLE } from './utils/settingsApi';

/*
 * ВХОД И ЭКРАНЫ ДО ИГРЫ. Сама игра — в GameApp, отдельным файлом (аудит 12.2026, п. 83).
 *
 * Сюда нельзя импортировать ничего, что тянет за собой игровой стор: одна такая строка возвращает
 * форме входа весь мегабайт игры, и по виду страницы этого не заметить. Сторожит App.imports.test.ts.
 */

/**
 * Экран «подождите» под заставкой: пока он на странице, заставка из index.html не уходит (main.tsx).
 * Без метки игрок видел бы заставку, потом голую строку «Загрузка…», потом игру.
 */
const UnderSplash = ({ children }: { children: ReactNode }) => <div data-under-splash>{children}</div>;

function App() {
  useBackButton();
  const [user, setUser] = useState<SignedInUser | null>(null);
  /*
   * offline — «не узнали»: сервер молчит, а токен цел. Это не «не вошёл» (аудит 12.2026, п. 116):
   * форма входа на обрыве связи подменяла собой игру, у которой всё в порядке.
   */
  const [authStatus, setAuthStatus] = useState<'checking' | 'offline' | 'done'>('checking');
  const [authBusy, setAuthBusy] = useState(false);
  /** Вход был и кончился сам: голая форма с «Начать новую игру» выглядела так, будто партии больше нет (bigplan 77). */
  const [expired, setExpired] = useState(false);
  /*
   * Ссылка сброса пароля (`/#reset=…`, bigplan 55). Форма нового пароля показывается и
   * поверх уже вошедшего игрока: ссылку могли открыть в браузере, где вход ещё жив (или чужой).
   * hashchange — на случай, если ссылку вставили в адресную строку уже открытой вкладки.
   */
  const [resetToken, setResetToken] = useState<string | null>(readResetTokenFromLocation);
  useEffect(() => {
    const onHashChange = () => {
      const token = readResetTokenFromLocation();
      if (token) setResetToken(token);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  const leaveReset = useCallback(() => {
    clearResetTokenFromLocation();
    setResetToken(null);
  }, []);

  // Очищаем устаревшие данные из localStorage при первом запуске
  useEffect(() => {
    cleanupLegacyLocalStorage();
  }, []);

  // Оформление интерфейса из редактора игры: стиль HUD и фоновое изображение (interfaceParams.ts).
  const hud = useHudTheme();

  // Проверяем авторизацию при загрузке
  const checkAuth = useCallback(async () => {
    if (isAuthenticated()) {
      setAuthBusy(true);
      const session = await getCurrentSession();
      setAuthBusy(false);
      if (session.error === SESSION_UNREACHABLE) {
        setAuthStatus('offline');
        return;
      }
      if (session.ok && session.user) {
        // Чья это вкладка — до загрузки сейва: по нему отбираются локальные снимки.
        setSaveUser(session.user.id);
        rememberSignedEmail(session.user.email);
        // role приходит из /api/auth/session и решает, показывать ли вход в админку.
        setUser({
          id: session.user.id,
          email: session.user.email,
          role: session.user.role as AdminRole | undefined,
        });
      } else {
        // Токен недействителен, он уже был удален в getCurrentSession
        setUser(null);
        setExpired(true);
      }
    }
    setAuthStatus('done');
  }, []);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  const signedOut = useCallback(() => {
    setUser(null);
    setExpired(true);
  }, []);
  const { Game, failed, busy, retry } = useGameModule(user !== null);

  /** Экран вместо игры (или поверх неё). null — на экране игра. */
  const renderScreen = (): ReactNode => {
    // Ссылка сброса пароля важнее всего остального, включая ещё не законченную проверку входа.
    if (resetToken) return <AuthForm resetToken={resetToken} onLeaveReset={leaveReset} />;

    if (!user) {
      if (authStatus === 'done') return <AuthForm expired={expired} />;
      if (authStatus === 'offline') {
        return (
          <BootScreen
            title="Нет связи с сервером"
            message="Вы не вышли из аккаунта, база цела. Проверяем снова каждые несколько секунд."
            onRetry={() => void checkAuth()}
            autoRetry
            busy={authBusy}
          />
        );
      }
      return (
        <UnderSplash>
          <BootScreen title="Загрузка..." />
        </UnderSplash>
      );
    }

    if (Game) return null;
    if (failed) {
      return (
        <BootScreen
          title="Игра не загрузилась"
          message="Не удалось скачать файлы игры — похоже, пропала связь. База цела. Пробуем снова каждые несколько секунд."
          onRetry={retry}
          autoRetry
          busy={busy}
        />
      );
    }
    return (
      <UnderSplash>
        <BootScreen title="Загрузка игры..." />
      </UnderSplash>
    );
  };

  /*
   * Игра стоит в дереве одним и тем же местом при любом экране: открыли ссылку сброса пароля поверх
   * партии и передумали — партия продолжается с той же секунды, а не загружается заново.
   */
  return (
    <>
      {renderScreen()}
      {user && Game && (
        <Game user={user} covered={resetToken !== null} background={hud.background} onSignedOut={signedOut} />
      )}
    </>
  );
}

export default App;
