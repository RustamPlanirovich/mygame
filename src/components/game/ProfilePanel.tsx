import { useState, useEffect } from 'react';
import {
  getCurrentSession,
  logout,
  getGameSlots,
} from '../../utils/settingsApi';
import { useGameStore } from '../../features/gameStore';
import { Save, LogOut, User, Mail, Shield, Clock, Gamepad2, Settings, HelpCircle } from 'lucide-react';
import { Tabs } from '../ui';
import { useUiStore } from '../../features/uiStore';
import { getSaveSession, useSaveSession } from '../../features/saveRevision';
import { ProfileStats } from './ProfileStats';
import { AccountSecurity } from '../auth/AccountSecurity';
import { NameForm } from '../auth/NameForm';
import { nextChangeLabel } from '../../core/auth/playerName';
import { useOwnNameStore } from '../../features/ownNameStore';

/**
 * Куда сейчас пишется прогресс. Игрок видел только кнопку «Управление сохранениями»
 * и не мог ответить на простой вопрос «в каком сохранении я нахожусь» — а сейвов на
 * слот несколько (ручные + до трёх автосохранений), и после загрузки чужого сейва
 * активным становится он.
 */
interface ActiveSaveInfo {
  slotName: string | null;
  save: {
    id: number;
    name: string;
    save_type: 'manual' | 'auto';
    updated_at: string;
  } | null;
  savesCount: number;
}

interface ProfilePanelProps {
  onShowSaveManager: () => void;
  onShowGameSlots: () => void;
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
        <User className="h-4 w-4 shrink-0 text-cyber-green" />
        <span className="text-cyber-text-dim">Имя в игре:</span>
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
      <p className="text-xs text-cyber-text-dim">
        Его видят другие игроки.{own?.nextChangeAt && ` Сменить снова можно ${nextChangeLabel(own.nextChangeAt)}.`}
      </p>
    </div>
  );
}

export const ProfilePanel = ({
  onShowSaveManager,
  onShowGameSlots,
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
  // null — ещё грузим; сама панель монтируется заново на каждое открытие профиля,
  // так что отдельного обновления по событию не нужно.
  const [activeSave, setActiveSave] = useState<ActiveSaveInfo | null>(null);

  const getSavesList = useGameStore(state => state.getSavesList);
  const saveGame = useGameStore(state => state.saveGame);
  // Первая запись новой игры приходит уже при открытом профиле: без этого в нём так и стояло бы «ещё нет».
  const savedId = useSaveSession(state => state.saveId);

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

  /*
   * Слот и рабочая строка — из памяти ЭТОЙ вкладки (аудит 12.2026, п. 12). Указатели на сервере
   * одни на весь аккаунт: после переключения игры в соседней вкладке профиль показывал бы её.
   */
  useEffect(() => {
    let cancelled = false;

    const loadActiveSave = async () => {
      try {
        const { saveId, slotId } = getSaveSession();
        const [savesResult, slotsResult] = await Promise.all([
          getSavesList(),
          getGameSlots(),
        ]);
        if (cancelled) return;

        const saves: ActiveSaveInfo['save'][] = savesResult.ok && Array.isArray(savesResult.saves)
          ? savesResult.saves
          : [];
        const slotName = slotsResult.ok
          ? slotsResult.slots?.find(slot => slot.id === slotId)?.name ?? null
          : null;

        setActiveSave({
          slotName,
          save: saves.find(save => save?.id === saveId) ?? null,
          savesCount: saves.length,
        });
      } catch (error) {
        console.error('Ошибка определения активного сохранения:', error);
        if (!cancelled) setActiveSave({ slotName: null, save: null, savesCount: 0 });
      }
    };

    loadActiveSave();
    return () => {
      cancelled = true;
    };
  }, [getSavesList, savedId]);

  const handleLogout = async () => {
    /*
     * Прогресс сбрасываем на сервер ДО выхода: `logout` убивает токен, после него записать
     * уже нечем. Раньше выхода-с-сохранением не было вообще, и всё сделанное после последнего
     * автосейва (таймер на 30 секунд) пропадало — «внёс изменения, вышел, вошёл, изменений
     * нет». Ошибку записи глотаем: не сохранившийся прогресс не повод запереть игрока в
     * аккаунте — при сбое сервера он остаётся локальным снимком и вернётся при следующем входе
     * с этого же браузера (features/saveTransport.ts).
     */
    try {
      await saveGame('leave');
    } catch (error) {
      console.error('Не удалось сохранить прогресс перед выходом:', error);
    }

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

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div>
      <div className="px-4 pt-3">
        <Tabs items={PROFILE_TABS} value={tab} onChange={setTab} size="sm" />
      </div>
      {tab === 'stats' ? (
        <ProfileStats onNavigate={onClose} />
      ) : (
    <div className="p-4 space-y-6">
      {/*
        Настройки и справка продублированы здесь (Scens/17, §3.7): в профиль идут, когда
        «что-то не так», и искать их в меню разделов в этот момент — лишний круг.
      */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn flex items-center gap-1.5"
          onClick={() => {
            openSection('settings');
            onClose();
          }}
        >
          <Settings className="h-3.5 w-3.5" /> Настройки
        </button>
        <button
          type="button"
          className="btn flex items-center gap-1.5"
          onClick={() => {
            onClose();
            onShowHelp();
          }}
        >
          <HelpCircle className="h-3.5 w-3.5" /> Справка
        </button>
        {onOpenAdmin && (
          <button
            type="button"
            className="btn flex items-center gap-1.5 text-warning"
            onClick={() => {
              onClose();
              onOpenAdmin();
            }}
          >
            <Shield className="h-3.5 w-3.5" /> Админ-панель
          </button>
        )}
      </div>

      {/* Информация о пользователе */}
      <div className="bg-cyber-darker border border-cyber-gray rounded-lg p-4 space-y-3">
        <h3 className="text-lg font-bold text-cyber-green flex items-center gap-2">
          <User className="w-5 h-5" />
          Профиль пользователя
        </h3>

        <OwnNameRow />

        {sessionInfo && (
          <div className="space-y-2 text-sm">
            <div className="flex items-center gap-2 text-cyan-400">
              <Mail className="w-4 h-4" />
              <span className="text-cyber-text-dim">Email:</span>
              <span className="min-w-0 break-words font-mono">{sessionInfo.email}</span>
              {/* Не «только вы»: её видит и администрация — по почте она находит счёт. */}
              <span className="text-xs text-cyber-text-dim">другие игроки не видят</span>
            </div>
            
            <div className="flex items-center gap-2 text-green-400">
              <Shield className="w-4 h-4" />
              <span className="text-cyber-text-dim">Создано:</span>
              <span className="font-mono text-xs">{formatDate(sessionInfo.createdAt)}</span>
            </div>
            
            <div className="flex items-center gap-2 text-yellow-400">
              <Clock className="w-4 h-4" />
              <span className="text-cyber-text-dim">Активность:</span>
              <span className="font-mono text-xs">{formatDate(sessionInfo.lastActivityAt)}</span>
            </div>
          </div>
        )}
      </div>

      {/* Смена пароля и устройства со входом (bigplan 55) */}
      <AccountSecurity email={sessionInfo?.email} />

      {/* Мои игры */}
      <div className="bg-cyber-darker border border-green-500/30 rounded-lg p-4 space-y-3">
        <h3 className="text-base font-bold text-green-400 flex items-center gap-2">
          <Gamepad2 className="w-4 h-4" />
          Мои игры
        </h3>
        <p className="text-xs text-cyber-text-dim">
          Создавайте несколько игр для тестирования различных стратегий.
        </p>
        <button
          onClick={onShowGameSlots}
          className="w-full bg-green-600 hover:bg-green-700 text-white font-semibold py-2 px-4 rounded transition-colors flex items-center justify-center gap-2"
        >
          <Gamepad2 className="w-4 h-4" />
          Управление играми
        </button>
      </div>

      {/* Управление сохранениями */}
      <div className="bg-cyber-darker border border-cyber-gray rounded-lg p-4 space-y-3">
        <h3 className="text-base font-bold text-cyber-green">Сохранения</h3>

        {/* Где именно сейчас идёт игра: слот + конкретный сейв, в который пишет автосохранение */}
        {activeSave === null ? (
          <div className="bg-cyber-dark border border-cyber-gray rounded p-3 text-xs text-cyber-text-dim">
            Определяем текущее сохранение…
          </div>
        ) : activeSave.save ? (
          <div className="bg-cyber-dark border border-cyan-500/30 rounded p-3 space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-xs text-cyber-text-dim">Сейчас играете в:</span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded ${
                  activeSave.save.save_type === 'auto'
                    ? 'bg-gray-700 text-gray-300'
                    : 'bg-cyan-600 text-white'
                }`}
              >
                {activeSave.save.save_type === 'auto' ? 'Автосохранение' : 'Ручное'}
              </span>
            </div>
            <div className="font-bold text-white text-sm truncate" title={activeSave.save.name}>
              {activeSave.save.name}
            </div>
            <div className="text-xs text-cyber-text-dim">
              {activeSave.slotName && <>Игра: {activeSave.slotName} • </>}
              Записано: {formatDate(activeSave.save.updated_at)}
            </div>
          </div>
        ) : (
          <div className="bg-cyber-dark border border-cyber-gray rounded p-3 space-y-1">
            <div className="text-xs text-cyber-text-dim">Сейчас играете в:</div>
            <div className="text-sm text-yellow-400">
              {activeSave.savesCount === 0
                ? 'Новая игра: ручных копий ещё нет, автосохранение включено'
                : 'Сохранение не выбрано — прогресс уйдёт в новое'}
            </div>
            {activeSave.slotName && (
              <div className="text-xs text-cyber-text-dim">Игра: {activeSave.slotName}</div>
            )}
          </div>
        )}

        <button
          onClick={onShowSaveManager}
          className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 px-4 rounded transition-colors flex items-center justify-center gap-2"
        >
          <Save className="w-4 h-4" />
          Управление сохранениями
        </button>
      </div>

      {/* Выход */}
      <div className="bg-cyber-darker border border-red-500/30 rounded-lg p-4">
        <button
          onClick={handleLogout}
          className="w-full bg-red-600 hover:bg-red-700 text-white font-semibold py-2 px-4 rounded transition-colors flex items-center justify-center gap-2"
        >
          <LogOut className="w-4 h-4" />
          Выйти из аккаунта
        </button>
      </div>
    </div>
      )}
    </div>
  );
};
