import { useState, useEffect } from 'react';
import {
  getCurrentSession,
  logout,
  loadSettingsFromServer,
  saveSettingsToServer,
  loadCurrentSaveIdFromServer,
  getGameSlots,
} from '../../utils/settingsApi';
import { useGameStore } from '../../features/gameStore';
import { DEFAULT_SETTINGS } from '../../core/gameTypes.settings';
import type { GameSettings } from '../../core/gameTypes.settings';
import { Save, LogOut, User, Mail, Shield, Clock, Gamepad2, Settings, HelpCircle } from 'lucide-react';
import { Tabs } from '../ui';
import { useUiStore } from '../../features/uiStore';
import { ProfileStats } from './ProfileStats';
import { AccountSecurity } from '../auth/AccountSecurity';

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

export const ProfilePanel = ({
  onShowSaveManager,
  onShowGameSlots,
  onClose,
  onShowHelp,
  onOpenAdmin,
}: ProfilePanelProps) => {
  const [tab, setTab] = useState<ProfileTab>('account');
  const openSection = useUiStore((s) => s.open);
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [isSaving, setIsSaving] = useState(false);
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

  // Загружаем информацию о сессии и настройки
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

        const loadedSettings = await loadSettingsFromServer();
        setSettings(loadedSettings);
      } catch (error) {
        console.error('Ошибка загрузки данных:', error);
      }
    };

    loadData();
  }, []);

  /*
   * Активное сохранение считаем пересечением двух источников: указатель
   * users.current_save_id (куда пишет автосохранение) и список сейвов ТЕКУЩЕГО слота.
   * Указатель привязан к пользователю, а не к слоту, поэтому он может указывать
   * в никуда — тогда честнее сказать «не определено», чем показать чужую игру.
   */
  useEffect(() => {
    let cancelled = false;

    const loadActiveSave = async () => {
      try {
        const [currentSaveId, savesResult, slotsResult] = await Promise.all([
          loadCurrentSaveIdFromServer(),
          getSavesList(),
          getGameSlots(),
        ]);
        if (cancelled) return;

        const saves: ActiveSaveInfo['save'][] = savesResult.ok && Array.isArray(savesResult.saves)
          ? savesResult.saves
          : [];
        const slotName = slotsResult.ok
          ? slotsResult.slots?.find(slot => slot.id === slotsResult.currentSlotId)?.name ?? null
          : null;

        setActiveSave({
          slotName,
          save: saves.find(save => save?.id === currentSaveId) ?? null,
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
  }, [getSavesList]);

  const handleSaveSettings = async () => {
    setIsSaving(true);
    try {
      await saveSettingsToServer(settings);
    } finally {
      setIsSaving(false);
    }
  };

  const handleLogout = async () => {
    /*
     * Прогресс сбрасываем на сервер ДО выхода: `logout` убивает токен, после него записать
     * уже нечем. Раньше выхода-с-сохранением не было вообще, и всё сделанное после последнего
     * автосейва (таймер на 30 секунд) пропадало — «внёс изменения, вышел, вошёл, изменений
     * нет». Ошибку записи глотаем: не сохранившийся прогресс не повод запереть игрока в
     * аккаунте, а saveGame сам показывает уведомление, если сервер отказал.
     */
    try {
      await saveGame();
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
        
        {sessionInfo && (
          <div className="space-y-2 text-sm">
            <div className="flex items-center gap-2 text-cyan-400">
              <Mail className="w-4 h-4" />
              <span className="text-cyber-text-dim">Email:</span>
              <span className="font-mono">{sessionInfo.email}</span>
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
                ? 'Новая игра — сохранений ещё нет'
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

      {/* Настройки игры */}
      <div className="bg-cyber-darker border border-cyber-gray rounded-lg p-4 space-y-4">
        <h3 className="text-base font-bold text-cyber-green">Настройки игры</h3>
        
        {/* Графика */}
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-cyan-400">Графика</h4>
          
          <div className="space-y-2 text-sm">
            <label className="flex items-center justify-between">
              <span className="text-cyber-text-dim">Target FPS:</span>
              <select
                value={settings?.graphics?.targetFPS ?? 60}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    graphics: {
                      ...settings.graphics,
                      targetFPS: Number(e.target.value),
                    },
                  });
                }}
                className="bg-cyber-dark border border-cyber-gray rounded px-2 py-1"
              >
                <option value={30}>30 FPS</option>
                <option value={60}>60 FPS</option>
                <option value={120}>120 FPS</option>
              </select>
            </label>

            <label className="flex items-center justify-between">
              <span className="text-cyber-text-dim">Качество эффектов:</span>
              <select
                value={settings?.graphics?.quality ?? 'high'}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    graphics: {
                      ...settings.graphics,
                      quality: e.target.value as 'low' | 'medium' | 'high',
                    },
                  });
                }}
                className="bg-cyber-dark border border-cyber-gray rounded px-2 py-1"
              >
                <option value="low">Низкое</option>
                <option value="medium">Среднее</option>
                <option value="high">Высокое</option>
              </select>
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings?.graphics?.particleEffects ?? true}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    graphics: {
                      ...settings.graphics,
                      particleEffects: e.target.checked,
                    },
                  });
                }}
                className="rounded"
              />
              <span className="text-cyber-text-dim">Частицы</span>
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings?.graphics?.showAnimations ?? true}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    graphics: {
                      ...settings.graphics,
                      showAnimations: e.target.checked,
                    },
                  });
                }}
                className="rounded"
              />
              <span className="text-cyber-text-dim">Анимации</span>
            </label>
          </div>
        </div>

        {/* Звук */}
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-cyan-400">Звук</h4>
          
          <div className="space-y-2 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!settings?.audio?.muteAll}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    audio: {
                      ...settings.audio,
                      muteAll: !e.target.checked,
                    },
                  });
                }}
                className="rounded"
              />
              <span className="text-cyber-text-dim">Звук включен</span>
            </label>

            <label className="flex items-center justify-between">
              <span className="text-cyber-text-dim">Громкость музыки:</span>
              <input
                type="range"
                min="0"
                max="100"
                value={(settings?.audio?.musicVolume ?? 0.5) * 100}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    audio: {
                      ...settings.audio,
                      musicVolume: Number(e.target.value) / 100,
                    },
                  });
                }}
                className="w-24"
              />
              <span className="text-cyber-text-dim w-8 text-right">
                {Math.round((settings?.audio?.musicVolume ?? 0.5) * 100)}%
              </span>
            </label>

            <label className="flex items-center justify-between">
              <span className="text-cyber-text-dim">Громкость эффектов:</span>
              <input
                type="range"
                min="0"
                max="100"
                value={(settings?.audio?.sfxVolume ?? 0.7) * 100}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    audio: {
                      ...settings.audio,
                      sfxVolume: Number(e.target.value) / 100,
                    },
                  });
                }}
                className="w-24"
              />
              <span className="text-cyber-text-dim w-8 text-right">
                {Math.round((settings?.audio?.sfxVolume ?? 0.7) * 100)}%
              </span>
            </label>
          </div>
        </div>

        {/* Игровой процесс */}
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-cyan-400">Игровой процесс</h4>
          
          <div className="space-y-2 text-sm">
            <label className="flex items-center justify-between">
              <span className="text-cyber-text-dim">Скорость игры:</span>
              <select
                value={settings?.gameplay?.gameSpeed ?? 1}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    gameplay: {
                      ...settings.gameplay,
                      gameSpeed: Number(e.target.value),
                    },
                  });
                }}
                className="bg-cyber-dark border border-cyber-gray rounded px-2 py-1"
              >
                <option value={0.5}>0.5x</option>
                <option value={1}>1x</option>
                <option value={2}>2x</option>
                <option value={4}>4x</option>
              </select>
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings?.gameplay?.autosaveEnabled ?? true}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    gameplay: {
                      ...settings.gameplay,
                      autosaveEnabled: e.target.checked,
                    },
                  });
                }}
                className="rounded"
              />
              <span className="text-cyber-text-dim">Автосохранение</span>
            </label>

            <label className="flex items-center justify-between">
              <span className="text-cyber-text-dim">Интервал автосохранения:</span>
              <select
                value={settings?.gameplay?.autosaveInterval ?? 30}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    gameplay: {
                      ...settings.gameplay,
                      autosaveInterval: Number(e.target.value),
                    },
                  });
                }}
                className="bg-cyber-dark border border-cyber-gray rounded px-2 py-1"
              >
                <option value={30}>30 сек</option>
                <option value={60}>1 мин</option>
                <option value={120}>2 мин</option>
                <option value={300}>5 мин</option>
              </select>
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings?.gameplay?.pauseOnBlur ?? false}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    gameplay: {
                      ...settings.gameplay,
                      pauseOnBlur: e.target.checked,
                    },
                  });
                }}
                className="rounded"
              />
              <span className="text-cyber-text-dim">Пауза при потере фокуса</span>
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings?.gameplay?.confirmBuilding ?? false}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    gameplay: {
                      ...settings.gameplay,
                      confirmBuilding: e.target.checked,
                    },
                  });
                }}
                className="rounded"
              />
              <span className="text-cyber-text-dim">Подтверждение постройки</span>
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings?.gameplay?.confirmDestruction ?? true}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    gameplay: {
                      ...settings.gameplay,
                      confirmDestruction: e.target.checked,
                    },
                  });
                }}
                className="rounded"
              />
              <span className="text-cyber-text-dim">Подтверждение сноса</span>
            </label>
          </div>
        </div>

        {/* Дополнительные графические настройки */}
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-cyan-400">Визуализация</h4>
          
          <div className="space-y-2 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings?.graphics?.showGrid ?? true}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    graphics: {
                      ...settings.graphics,
                      showGrid: e.target.checked,
                    },
                  });
                }}
                className="rounded"
              />
              <span className="text-cyber-text-dim">Показывать сетку</span>
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings?.graphics?.showProximityHints ?? true}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    graphics: {
                      ...settings.graphics,
                      showProximityHints: e.target.checked,
                    },
                  });
                }}
                className="rounded"
              />
              <span className="text-cyber-text-dim">Подсказки синергии</span>
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings?.graphics?.showEnergyGrid ?? true}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    graphics: {
                      ...settings.graphics,
                      showEnergyGrid: e.target.checked,
                    },
                  });
                }}
                className="rounded"
              />
              <span className="text-cyber-text-dim">Энергетическая сеть</span>
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings?.graphics?.showLogisticsGrid ?? true}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    graphics: {
                      ...settings.graphics,
                      showLogisticsGrid: e.target.checked,
                    },
                  });
                }}
                className="rounded"
              />
              <span className="text-cyber-text-dim">Логистическая сеть</span>
            </label>
          </div>
        </div>

        {/* Интерфейс */}
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-cyan-400">Интерфейс</h4>
          
          <div className="space-y-2 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings?.ui?.showMinimap ?? true}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    ui: {
                      ...settings.ui,
                      showMinimap: e.target.checked,
                    },
                  });
                }}
                className="rounded"
              />
              <span className="text-cyber-text-dim">Мини-карта</span>
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings?.ui?.showDashboard ?? true}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    ui: {
                      ...settings.ui,
                      showDashboard: e.target.checked,
                    },
                  });
                }}
                className="rounded"
              />
              <span className="text-cyber-text-dim">Dashboard</span>
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings?.ui?.compactMode ?? false}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    ui: {
                      ...settings.ui,
                      compactMode: e.target.checked,
                    },
                  });
                }}
                className="rounded"
              />
              <span className="text-cyber-text-dim">Компактный режим</span>
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings?.ui?.notificationsEnabled ?? true}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    ui: {
                      ...settings.ui,
                      notificationsEnabled: e.target.checked,
                    },
                  });
                }}
                className="rounded"
              />
              <span className="text-cyber-text-dim">Уведомления</span>
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings?.ui?.showTooltips ?? true}
                onChange={(e) => {
                  setSettings({
                    ...settings,
                    ui: {
                      ...settings.ui,
                      showTooltips: e.target.checked,
                    },
                  });
                }}
                className="rounded"
              />
              <span className="text-cyber-text-dim">Подсказки</span>
            </label>

            <label className="flex items-center justify-between">
              <span className="text-cyber-text-dim">Задержка подсказок:</span>
              <span className="text-cyber-text-dim">{settings?.ui?.tooltipDelay ?? 300}мс</span>
            </label>
            <input
              type="range"
              min="0"
              max="1000"
              step="100"
              value={settings?.ui?.tooltipDelay ?? 300}
              onChange={(e) => {
                setSettings({
                  ...settings,
                  ui: {
                    ...settings.ui,
                    tooltipDelay: Number(e.target.value),
                  },
                });
              }}
              className="w-full"
            />
          </div>
        </div>

        {/* Кнопка сохранения настроек */}
        <button
          onClick={handleSaveSettings}
          disabled={isSaving}
          className="w-full bg-green-600 hover:bg-green-700 disabled:bg-gray-600 text-white font-semibold py-2 px-4 rounded transition-colors"
        >
          {isSaving ? 'Сохранение...' : 'Сохранить настройки'}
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
