import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Save, Download, Upload, RefreshCw, Trash2, Settings as SettingsIcon } from 'lucide-react';
import { DEFAULT_SETTINGS, MAP_FPS_OPTIONS } from '../../core/gameTypes.settings';
import type { GameSettings } from '../../core/gameTypes.settings';
import { useGameStore } from '../../features/gameStore';
import { askConfirm } from '../../features/confirmStore';
import { selectChapterPrestige } from '../../core/constants/chapters';
import { SignalStats } from './SignalOverlay';
import { applySettings, getCachedSettings, loadSettingsFromServer, saveSettingsToServer } from '../../utils/settingsApi';
import { useConfirmDialog, useAlertDialog } from './ConfirmDialog';
import { IconText } from '../ui/icons';
import { applyAudioSettings } from '../../hooks/useAudio';
import { HOTKEY_HELP } from '../../hooks/useHotkeys';
import { deleteManualCopies, exportSaveText, importSaveText, openSaveCopy } from '../../features/saveActions';
import { saveProblemText } from '../../features/savePolicy';

/** Ползунок громкости 0..1 с подписью в процентах. */
function VolumeSlider({
  label,
  hint,
  value,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <div className={disabled ? 'opacity-50' : undefined}>
      <div className="flex items-center justify-between">
        <label className="text-sm text-cyber-text">{label}</label>
        <span className="text-xs font-mono tabular-nums text-cyber-text-dim">
          {Math.round(value * 100)}%
        </span>
      </div>
      {hint && <div className="text-xs text-cyber-text-dim">{hint}</div>}
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(value * 100)}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        className="w-full mt-1"
      />
    </div>
  );
}

/** Три позиции плотности речи ИКАРа — те же, что IcarusVerbosity. */
const ICARUS_VERBOSITY_OPTIONS: { id: 'all' | 'new' | 'critical'; label: string; title: string }[] = [
  { id: 'all', label: 'Всё', title: 'Все реплики, включая атмосферные' },
  { id: 'new', label: 'Новое', title: 'Объяснения механик и важное' },
  { id: 'critical', label: 'Важное', title: 'Только то, без чего непонятно, что происходит' },
];

const MAP_FPS_LABELS: Record<(typeof MAP_FPS_OPTIONS)[number], string> = {
  30: 'До 30 кадров в секунду — бережёт батарею',
  60: 'До 60 кадров в секунду',
  120: 'До 120 кадров в секунду — для быстрых экранов',
};

const TABS = [
  { id: 'gameplay', label: 'Игра' },
  { id: 'audio', label: 'Звук' },
  { id: 'hotkeys', label: 'Клавиши' },
  { id: 'saves', label: 'Сохранения' },
] as const;

/** Ползунок шлёт десятки значений подряд: на сервер уходит то, на котором остановились. */
const SAVE_DELAY_MS = 600;

interface Status {
  text: string;
  tone: 'info' | 'good' | 'bad';
}

const STATUS_CLASS: Record<Status['tone'], string> = {
  info: 'text-cyber-text',
  good: 'text-cyber-green bg-cyber-green/10',
  bad: 'text-cyber-red bg-cyber-red/10',
};

export const SettingsPanel: React.FC = () => {
  const [settings, setSettings] = useState<GameSettings>(getCachedSettings);
  const [activeTab, setActiveTab] = useState<(typeof TABS)[number]['id']>('gameplay');
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [status, setStatus] = useState<Status | null>(null);
  const saveGame = useGameStore(state => state.saveGame);
  const scenarioDismissed = useGameStore(state => state.scenario.dismissed);
  const restoreScenario = useGameStore(state => state.restoreScenario);
  const dismissScenario = useGameStore(state => state.dismissScenario);
  const unlockAllSections = useGameStore(state => state.unlockAllSections);
  // Замок есть только у первого забега: дальше разделы открывает глава, и предлагать нечего.
  const sectionsLocked = useGameStore((state) => selectChapterPrestige(state) === 0 && !state.scenario.unlockedAll);
  const askUnlockAll = async () => {
    const agreed = await askConfirm({
      title: 'Открыть все разделы?',
      message:
        'Все разделы первой главы появятся в меню сразу, без объяснений. Обратно они не закроются. Цели на карте останутся.',
      confirmText: 'Открыть все',
    });
    if (agreed) unlockAllSections();
  };
  // Плотность речи ИКАРа живёт в сейве (она часть его «личности» и переживает престиж), а
  // переключатель переехал сюда с плашки на карте (Scens/17, §3.4): его трогают раз за игру.
  const icarusVerbosity = useGameStore(state => state.icarus.verbosity);
  const setIcarusVerbosity = useGameStore(state => state.setIcarusVerbosity);
  
  const { confirm: showConfirm, DialogComponent: ConfirmDialogComponent } = useConfirmDialog();
  const { showAlert, showSuccess, AlertComponent } = useAlertDialog();

  useEffect(() => {
    if (!status || status.tone === 'info') return;
    const timer = window.setTimeout(() => setStatus(null), 5000);
    return () => window.clearTimeout(timer);
  }, [status]);

  const load = useCallback(async () => {
    setLoadState('loading');
    const loaded = await loadSettingsFromServer();
    if (loaded) setSettings(loaded);
    setLoadState(loaded ? 'ready' : 'failed');
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  /*
   * НАСТРОЙКА ДЕЙСТВУЕТ СРАЗУ И ЗАПИСЫВАЕТСЯ САМА (аудит 12.2026, п. 70). Была кнопка «Сохранить
   * настройки»: звук менялся до неё, остальное после, и кто закрывал раздел без неё, терял выбор.
   */
  const unsavedRef = useRef<GameSettings | null>(null);
  const timerRef = useRef<number>();

  const flush = useCallback(async () => {
    window.clearTimeout(timerRef.current);
    const next = unsavedRef.current;
    if (!next) return;
    unsavedRef.current = null;
    const result = await saveSettingsToServer(next);
    setStatus(
      result.ok
        ? { text: '✓ Настройки сохранены', tone: 'good' }
        : { text: 'Настройки действуют, но на сервер не записались: измените любую ещё раз.', tone: 'bad' },
    );
  }, []);
  // Раздел закрыли раньше, чем вышла задержка: запись всё равно уходит.
  useEffect(() => () => void flush(), [flush]);

  const change = (next: GameSettings) => {
    setSettings(next);
    applySettings(next);
    if (next.audio !== settings.audio) applyAudioSettings(next.audio);
    unsavedRef.current = next;
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
  };
  const changeAudio = (patch: Partial<GameSettings['audio']>) =>
    change({ ...settings, audio: { ...settings.audio, ...patch } });

  const handleReset = async () => {
    const confirmed = await showConfirm({
      title: 'Сброс настроек',
      message: 'Вернуть звук, предел кадров карты и вопрос перед сносом к значениям по умолчанию?',
      type: 'warning',
      confirmText: 'Сбросить',
      cancelText: 'Отмена',
    });
    if (confirmed) change(DEFAULT_SETTINGS);
  };

  const handleSaveNow = async () => {
    setStatus({ text: 'Сохранение...', tone: 'info' });
    const result = await saveGame();
    setStatus(
      result.ok
        ? { text: '✓ Игра сохранена', tone: 'good' }
        : { text: `Ошибка: ${saveProblemText(result.error)}`, tone: 'bad' },
    );
  };

  const handleExportSave = () => {
    const save = exportSaveText();
    if (!save) {
      showAlert('База ещё не загружена.', 'Экспорт');
      return;
    }
    
    const blob = new Blob([save], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    // Двоеточия из ISO-даты в именах файлов Windows не принимает.
    a.download = `yggdrasil_${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportSave = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) void importFile(file);
    };
    input.click();
  };

  const importFile = async (file: File) => {
    const imported = await importSaveText(await file.text());
    if (!imported.ok) {
      showAlert(saveProblemText(imported.error), 'Импорт не удался');
      return;
    }
    const open = await showConfirm({
      title: 'Сохранение добавлено',
      message:
        `Оно лежит в сохранениях этой игры под именем «${imported.name}».\n\n` +
        'Открыть его сейчас? Нынешняя партия уйдёт в историю сохранений.',
      type: 'warning',
      confirmText: 'Открыть',
      cancelText: 'Позже',
    });
    if (!open) return;
    const result = await openSaveCopy(imported.saveId, showConfirm);
    if (result.ok) showSuccess('Открыта партия из файла.', 'Импорт');
    else if (result.error !== 'CANCELLED') showAlert(result.message ?? saveProblemText(result.error), 'Сохранение не открылось');
  };

  const handleDeleteSave = async () => {
    const confirmed = await showConfirm({
      title: 'Удаление сохранений',
      message:
        'Удалить все ручные сохранения этой игры? Это действие нельзя отменить!\n\n' +
        'Сама партия останется. Удалить её или начать новую — «Мои игры» в профиле.',
      type: 'alert',
      confirmText: 'Удалить',
      cancelText: 'Отмена',
    });
    if (!confirmed) return;
    const result = await deleteManualCopies();
    if (!result.ok) {
      showAlert(`${saveProblemText(result.error ?? 'NETWORK')} Удалено: ${result.deleted}.`, 'Удаление не закончено');
    } else if (result.deleted === 0) {
      showAlert('Ручных сохранений у этой игры нет.', 'Удаление');
    } else {
      showSuccess(`Удалено сохранений: ${result.deleted}.`, 'Удаление');
    }
  };

  return (
    <>
      <ConfirmDialogComponent />
      <AlertComponent />
      <div className="h-full flex flex-col bg-cyber-darker">
      <div className="shrink-0 p-4 border-b border-cyber-gray bg-cyber-dark">
        <h2 className="text-lg font-bold text-cyber-green flex items-center gap-2">
          <SettingsIcon size={20} />
          <span>Настройки</span>
        </h2>
      </div>

      {/*
        Tabs. Своя прокрутка у ряда вкладок (аудит 12.2026, п. 186): четыре подписи шире панели, и
        без неё ряд растягивал вбок всё содержимое раздела.
      */}
      <div className="flex min-w-0 shrink-0 overflow-x-auto border-b border-cyber-gray bg-cyber-dark/50">
        {TABS.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex-1 whitespace-nowrap px-2.5 py-2 text-xs font-medium transition-colors ${
              activeTab === tab.id
                ? 'bg-cyber-darker text-cyber-green border-b-2 border-cyber-green'
                : 'text-cyber-text-dim hover:text-cyber-text'
            }`}
          >
            <IconText>{tab.label}</IconText>
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="min-w-0 flex-1 overflow-y-auto p-4">
        {/* Gameplay Settings */}
        {activeTab === 'gameplay' && (
          <div className="space-y-4">
            <div className="bg-cyber-dark p-4 rounded-lg border border-cyber-gray">
              <h3 className="text-sm font-bold text-cyber-blue mb-1">Голос ИКАРа</h3>
              <p className="mb-3 text-xs text-cyber-text-dim">
                Как часто ИКАР говорит. Выключить совсем нельзя: без него теряется сюжет.
              </p>
              <div className="flex gap-1.5">
                {ICARUS_VERBOSITY_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    title={option.title}
                    className={`flex-1 rounded border px-2 py-1.5 text-xs transition-colors ${
                      icarusVerbosity === option.id
                        ? 'border-cyber-blue bg-cyber-blue/20 text-cyber-blue'
                        : 'border-cyber-gray text-cyber-text-dim hover:text-cyber-text'
                    }`}
                    onClick={() => setIcarusVerbosity(option.id)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-cyber-dark p-4 rounded-lg border border-cyber-gray">
              <h3 className="text-sm font-bold text-cyber-blue mb-3">Подсказки и вопросы</h3>

              <div className="space-y-3">
                {/*
                  Карточка цели и замок разделов — здесь, а не на самой карточке (bigplan 73): рядом с
                  «Показать где» стояла кнопка, которая разом прятала цели и открывала все разделы.
                */}
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm text-cyber-text">Карточка цели на карте</div>
                    <div className="text-xs text-cyber-text-dim">
                      {scenarioDismissed ? 'Одной строкой, без объяснений' : 'С объяснением, зачем и где'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-xs shrink-0"
                    onClick={scenarioDismissed ? restoreScenario : dismissScenario}
                  >
                    {scenarioDismissed ? 'С объяснением' : 'Одной строкой'}
                  </button>
                </div>

                {sectionsLocked && (
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm text-cyber-text">Разделы открываются целями</div>
                      <div className="text-xs text-cyber-text-dim">Если игра вам знакома, откройте их все сразу</div>
                    </div>
                    <button type="button" className="btn btn-xs shrink-0" onClick={() => void askUnlockAll()}>
                      Открыть все
                    </button>
                  </div>
                )}

                <label className="flex items-center justify-between">
                  <span className="text-sm text-cyber-text">Спрашивать перед сносом</span>
                  <input
                    type="checkbox"
                    checked={settings.gameplay.confirmDestruction}
                    disabled={loadState !== 'ready'}
                    onChange={(e) =>
                      change({ ...settings, gameplay: { ...settings.gameplay, confirmDestruction: e.target.checked } })
                    }
                    className="w-4 h-4"
                  />
                </label>
              </div>
            </div>

            <div className="bg-cyber-dark p-4 rounded-lg border border-cyber-gray">
              <h3 className="text-sm font-bold text-cyber-blue mb-1">Плавность карты</h3>
              <p className="mb-3 text-xs text-cyber-text-dim">
                Самое большее. Пока на карте ничего не меняется, она не перерисовывается вовсе. На скорость
                самой игры это не влияет.
              </p>
              <select
                value={settings.graphics.targetFPS}
                disabled={loadState !== 'ready'}
                aria-label="Предел кадров карты"
                onChange={(e) => change({ ...settings, graphics: { targetFPS: Number(e.target.value) } })}
                className="w-full bg-cyber-darker border border-cyber-gray rounded px-2 py-1 text-sm text-cyber-text"
              >
                {MAP_FPS_OPTIONS.map((fps) => (
                  <option key={fps} value={fps}>
                    {MAP_FPS_LABELS[fps]}
                  </option>
                ))}
              </select>
            </div>

            {/* Signal Interception Stats */}
            <SignalStats />
          </div>
        )}

        {/* Audio Settings (bigplan.md, пункты 15, 16, 35) */}
        {activeTab === 'audio' && (
          <div className="space-y-4">
            <div className="bg-cyber-dark p-4 rounded-lg border border-cyber-gray">
              <h3 className="text-sm font-bold text-cyber-blue mb-3">Звук</h3>

              <div className="space-y-4">
                <label className="flex items-center justify-between">
                  <span className="text-sm text-cyber-text">Выключить весь звук</span>
                  <input
                    type="checkbox"
                    checked={settings.audio.muteAll}
                    disabled={loadState !== 'ready'}
                    onChange={(e) => changeAudio({ muteAll: e.target.checked })}
                    className="w-4 h-4"
                  />
                </label>

                {/*
                  Три отдельных регулятора, а не один: музыка и звуки интерфейса нужны игрокам
                  в разных пропорциях, и «выключить музыку, оставить клики» — самый частый
                  сценарий. Общий уровень поверх них.
                */}
                <VolumeSlider
                  label="Фоновая музыка"
                  hint="Спокойный генеративный фон без слов"
                  value={settings.audio.musicVolume}
                  disabled={settings.audio.muteAll || loadState !== 'ready'}
                  onChange={(v) => changeAudio({ musicVolume: v })}
                />

                <VolumeSlider
                  label="Звуки интерфейса"
                  hint="Нажатие на клетку, постройка, снос, завершение работ"
                  value={settings.audio.sfxVolume}
                  disabled={settings.audio.muteAll || loadState !== 'ready'}
                  onChange={(v) => changeAudio({ sfxVolume: v })}
                />

                <VolumeSlider
                  label="Общая громкость"
                  value={settings.audio.masterVolume}
                  disabled={settings.audio.muteAll || loadState !== 'ready'}
                  onChange={(v) => changeAudio({ masterVolume: v })}
                />

                <p className="text-xs text-cyber-text-dim">
                  Звук включается после первого клика в игре — так требуют браузеры: до
                  взаимодействия страница не имеет права ничего проигрывать.
                </p>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'hotkeys' && (
          <div className="bg-cyber-dark p-4 rounded-lg border border-cyber-gray">
            <h3 className="text-sm font-bold text-cyber-blue mb-1">Клавиши и мышь</h3>
            <p className="text-xs text-cyber-text-dim mb-3">На компьютере. Поменять их нельзя.</p>
            <dl className="space-y-2">
              {HOTKEY_HELP.map(({ keys, action }) => (
                <div key={keys} className="flex items-baseline justify-between gap-3">
                  <dt className="shrink-0 rounded border border-cyber-gray bg-cyber-black px-2 py-0.5 text-xs text-cyber-green">
                    {keys}
                  </dt>
                  <dd className="text-right text-sm text-cyber-text">{action}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        {/* Saves Management */}
        {activeTab === 'saves' && (
          <div className="space-y-4">
            <div className="bg-cyber-dark p-4 rounded-lg border border-cyber-gray">
              <h3 className="text-sm font-bold text-cyber-blue mb-3">Управление сохранениями</h3>
              
              <div className="space-y-3">
                <button
                  onClick={() => void handleSaveNow()}
                  className="cyber-button w-full py-2 text-sm flex items-center justify-center gap-2"
                >
                  <Save size={16} />
                  Сохранить игру
                </button>

                <button
                  onClick={handleExportSave}
                  className="cyber-button w-full py-2 text-sm flex items-center justify-center gap-2 bg-transparent border-cyber-blue text-cyber-blue"
                >
                  <Download size={16} />
                  Экспортировать сохранение
                </button>

                <button
                  onClick={handleImportSave}
                  className="cyber-button w-full py-2 text-sm flex items-center justify-center gap-2 bg-transparent border-cyber-purple text-cyber-purple"
                >
                  <Upload size={16} />
                  Импортировать сохранение
                </button>

                <button
                  onClick={handleDeleteSave}
                  className="cyber-button w-full py-2 text-sm flex items-center justify-center gap-2 bg-transparent border-cyber-red text-cyber-red hover:bg-cyber-red"
                >
                  <Trash2 size={16} />
                  Удалить ручные сохранения
                </button>
              </div>

              <div className="mt-4 pt-4 border-t border-cyber-gray">
                <p className="text-xs text-cyber-text-dim">
                  Партия хранится на сервере и сохраняется сама каждые 30 секунд — играть можно с любого
                  устройства. Экспорт — копия в файл на этом компьютере. Другие игры — «Мои игры» в профиле.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {(status || loadState === 'failed' || activeTab === 'gameplay' || activeTab === 'audio') && (
        <div className="shrink-0 space-y-2 p-4 border-t border-cyber-gray bg-cyber-dark">
          {status && (
            <div role="status" className={`text-xs text-center py-1 rounded ${STATUS_CLASS[status.tone]}`}>
              <IconText>{status.text}</IconText>
            </div>
          )}
          {loadState === 'failed' ? (
            <button type="button" onClick={() => void load()} className="btn w-full">
              Настройки не загрузились. Повторить
            </button>
          ) : (
            (activeTab === 'gameplay' || activeTab === 'audio') && (
              <button
                type="button"
                onClick={() => void handleReset()}
                disabled={loadState !== 'ready'}
                className="btn flex w-full items-center justify-center gap-2"
              >
                <RefreshCw size={14} />
                Сбросить настройки
              </button>
            )
          )}
        </div>
      )}
    </div>
    </>
  );
};
