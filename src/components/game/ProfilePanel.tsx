import { useState, useEffect } from 'react';
import { getCurrentSession, logout } from '../../utils/settingsApi';
import { askConfirm } from '../../features/confirmStore';
import { keepProgressBeforeLeaving } from '../../features/saveActions';
import { saveStop } from '../../features/saveStop';
import { Save, LogOut, Shield, Settings, HelpCircle, LifeBuoy } from 'lucide-react';
import { Tabs } from '../ui';
import { useUiStore } from '../../features/uiStore';
import { useSaveSession } from '../../features/saveRevision';
import { agoText } from '../../features/savePolicy';
import { useNowTicker } from '../../hooks/useNowTicker';
import { ProfileStats } from './ProfileStats';
import { AccountSecurity } from '../auth/AccountSecurity';
import { NameForm } from '../auth/NameForm';
import { nextChangeLabel } from '../../core/auth/playerName';
import { useOwnNameStore } from '../../features/ownNameStore';

interface ProfilePanelProps {
  onShowSaveManager: () => void;
  onClose: () => void;
  /** Справка — модалка уровня App (F1); профиль лишь зовёт её. */
  onShowHelp: () => void;
  /** Вход в админку — только персоналу; кнопка переехала сюда из шапки (Scens/17, §3.1). */
  onOpenAdmin?: () => void;
}

type ProfileTab = 'account' | 'stats';

const PROFILE_TABS = [
  { id: 'account' as const, label: 'Аккаунт' },
  { id: 'stats' as const, label: 'Статистика' },
];

/**
 * «Имя в игре» — под ним игрока видят остальные (bigplan 73). До этого другим показывалось начало почты, и нигде,
 * включая эту страницу, об этом не говорилось.
 */
function OwnNameRow() {
  const own = useOwnNameStore((s) => s.own);
  const load = useOwnNameStore((s) => s.load);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    void load();
  }, [load]);

  if (own && editing) {
    const close = () => setEditing(false);
    return (
      <NameForm initial={own.chosen ? own.name : ''} renameDays={own.renameDays} onSaved={close}>
        <button type="button" className="btn min-h-11 px-4 py-3 sm:min-h-0 sm:py-1.5" onClick={close}>Отмена</button>
      </NameForm>
    );
  }
  return (
    <div className="text-sm">
      <div className="flex items-center gap-2">
        <span className="text-content-muted">Имя в игре:</span>
        <span className="min-w-0 break-words font-semibold text-content-primary">{own?.name ?? '…'}</span>
        <button
          type="button"
          className="btn ml-auto min-h-11 shrink-0 px-3 py-3 text-xs sm:min-h-0 sm:py-1.5"
          disabled={!own || own.nextChangeAt !== null}
          onClick={() => setEditing(true)}
        >
          Изменить
        </button>
      </div>
      {/* Причина серой кнопки — рядом с ней, а не отказом после нажатия. */}
      <p className="text-xs text-content-muted">
        Его видят другие игроки.{own?.nextChangeAt && ` Сменить снова можно ${nextChangeLabel(own.nextChangeAt)}.`}
      </p>
    </div>
  );
}

/** Отдельным компонентом: «N с назад» перерисовывает раз в секунду только эту строку. */
function SavesRow({ onOpen }: { onOpen: () => void }) {
  const now = useNowTicker(1000);
  const savedAt = useSaveSession((s) => s.lastSavedAt);
  const failing = useSaveSession((s) => s.failingSince !== null);
  const stop = saveStop(useSaveSession(), now);
  return (
    <section className="flex items-center gap-3 rounded-md border border-edge bg-surface-3 p-3">
      <div className="min-w-0 flex-1 text-sm">
        <div className="text-content-primary">
          {savedAt === null ? 'Партия ещё не записана' : `Партия записана ${agoText(now - savedAt)}`}
        </div>
        <p className={`text-xs ${stop || failing ? 'text-warning' : 'text-content-muted'}`}>
          {stop ? stop.text : failing ? 'Последняя запись не прошла — откройте «Сохранения».' : 'Вернуться назад, копии, другие игры, файл.'}
        </p>
      </div>
      <button type="button" className="btn btn-primary hud-touch shrink-0" onClick={onOpen}>
        <Save className="h-4 w-4" /> Сохранения
      </button>
    </section>
  );
}

export const ProfilePanel = ({
  onShowSaveManager,
  onClose,
  onShowHelp,
  onOpenAdmin,
}: ProfilePanelProps) => {
  const [tab, setTab] = useState<ProfileTab>('account');
  const openSection = useUiStore((s) => s.open);
  const [sessionInfo, setSessionInfo] = useState<{
    email: string;
    createdAt: string;
    lastActivityAt: string;
  } | null>(null);

  useEffect(() => {
    const loadData = async () => {
      try {
        const session = await getCurrentSession();
        if (session.ok && session.user) {
          setSessionInfo({
            email: session.user.email,
            createdAt: session.user.created_at || session.user.createdAt,
            lastActivityAt: session.user.last_activity_at || session.user.lastActivityAt,
          });
        }
      } catch (error) {
        console.error('Ошибка загрузки данных:', error);
      }
    };

    loadData();
  }, []);

  const handleLogout = async () => {
    /*
     * Прогресс сбрасываем на сервер ДО выхода: `logout` убивает токен, после него записать
     * уже нечем. Раньше выхода-с-сохранением не было вообще, и всё сделанное после последнего
     * автосейва (таймер на 30 секунд) пропадало — «внёс изменения, вышел, вошёл, изменений
     * нет». При сбое сервера она остаётся локальным снимком и вернётся при следующем входе с этого же
     * браузера (features/saveTransport.ts).
     */
    // Не записалось — спрашиваем, а не выходим молча: сделанное здесь иначе пропадало без слова (bigplan 77).
    if (!(await keepProgressBeforeLeaving(askConfirm))) return;

    try {
      await logout();
      onClose();
      window.location.reload();
    } catch (error) {
      console.error('Ошибка при выходе:', error);
      onClose();
      window.location.reload();
    }
  };

  return (
    <div>
      <div className="px-4 pt-3">
        <Tabs items={PROFILE_TABS} value={tab} onChange={setTab} />
      </div>
      {tab === 'stats' ? (
        <ProfileStats onNavigate={onClose} />
      ) : (
        <div className="space-y-3 p-4">
          <section className="space-y-2 rounded-md border border-edge bg-surface-3 p-3">
            <OwnNameRow />
            {sessionInfo && (
              <div className="text-sm">
                <span className="text-content-muted">Почта: </span>
                <span className="break-words text-content-primary">{sessionInfo.email}</span>
                {/* Не «только вы»: её видит и администрация — по почте она находит счёт. */}
                <p className="text-xs text-content-muted">
                  Другие игроки не видят. Вы с нами с {new Date(sessionInfo.createdAt).toLocaleDateString('ru-RU')}.
                </p>
              </div>
            )}
          </section>

          {/* «Мои игры» и «Управление сохранениями» были двумя блоками и двумя окнами про одно (bigplan 73). */}
          <SavesRow onOpen={onShowSaveManager} />

          {/* Смена пароля и устройства со входом (bigplan 55) */}
          <AccountSecurity email={sessionInfo?.email} />

          {/*
            Настройки, справка и «Связь» продублированы здесь (Scens/17, §3.7): в профиль идут, когда
            «что-то не так», и искать их в меню разделов в этот момент — лишний круг.
          */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn hud-touch"
              onClick={() => {
                openSection('settings');
                onClose();
              }}
            >
              <Settings className="h-4 w-4" /> Настройки
            </button>
            <button
              type="button"
              className="btn hud-touch"
              onClick={() => {
                onClose();
                onShowHelp();
              }}
            >
              <HelpCircle className="h-4 w-4" /> Справка
            </button>
            {/* «Сломалось, написать разработчику» первым делом ищут здесь, а не в меню разделов (bigplan 77). */}
            <button
              type="button"
              className="btn hud-touch"
              onClick={() => {
                openSection('contact');
                onClose();
              }}
            >
              <LifeBuoy className="h-4 w-4" /> Связь
            </button>
            {onOpenAdmin && (
              <button
                type="button"
                className="btn hud-touch text-warning"
                onClick={() => {
                  onClose();
                  onOpenAdmin();
                }}
              >
                <Shield className="h-4 w-4" /> Админ-панель
              </button>
            )}
          </div>

          <button type="button" onClick={() => void handleLogout()} className="btn hud-touch">
            <LogOut className="h-4 w-4" /> Выйти из аккаунта
          </button>
        </div>
      )}
    </div>
  );
};
