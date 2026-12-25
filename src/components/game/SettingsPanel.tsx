import React, { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_SETTINGS, MAP_FPS_OPTIONS } from '../../core/gameTypes.settings';
import type { GameSettings } from '../../core/gameTypes.settings';
import { useGameStore } from '../../features/gameStore';
import { askConfirm } from '../../features/confirmStore';
import { selectChapterPrestige } from '../../core/constants/chapters';
import { applySettings, getCachedSettings, loadSettingsFromServer, saveSettingsToServer } from '../../utils/settingsApi';
import { SIGNAL_CONFIG } from '../../utils/signalHelpers';
import { BASE_EVENT_INTERVAL_MAX, BASE_EVENT_INTERVAL_MIN } from '../../core/constants/randomEvents';
import { useUiStore } from '../../features/uiStore';
import { useConfirmDialog } from './ConfirmDialog';
import { Segmented, Tabs } from '../ui';
import { applyAudioSettings } from '../../hooks/useAudio';
import { HOTKEY_HELP } from '../../hooks/useHotkeys';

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
        <span className="text-sm text-content-primary">{label}</span>
        <span className="text-xs tabular-nums text-content-muted">
          {Math.round(value * 100)}%
        </span>
      </div>
      {hint && <div className="text-xs text-content-muted">{hint}</div>}
      <input
        aria-label={label}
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
] as const;

/** Ползунок шлёт десятки значений подряд: на сервер уходит то, на котором остановились. */
const SAVE_DELAY_MS = 600;

const minutes = (ms: number) => Math.round(ms / 60_000);

function Group({ title, hint, children }: { title?: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-md border border-edge bg-surface-3 p-3">
      {(title || hint) && (
        <div>
          {title && <h3 className="text-sm font-semibold text-content-primary">{title}</h3>}
          {hint && <p className="text-xs text-content-muted">{hint}</p>}
        </div>
      )}
      {children}
    </section>
  );
}

function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-sm text-content-primary">{title}</div>
        {hint && <div className="text-xs text-content-muted">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

/** Галочка во всю строку: на телефоне нажимают по подписи, а не по квадратику в 16 px. */
function Switch({
  title,
  hint,
  checked,
  disabled,
  onChange,
}: {
  title: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="hud-touch block cursor-pointer">
      <Row title={title} hint={hint}>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="h-5 w-5 shrink-0"
        />
      </Row>
    </label>
  );
}

interface Status {
  text: string;
  ok: boolean;
}

export const SettingsPanel: React.FC = () => {
  const [settings, setSettings] = useState<GameSettings>(getCachedSettings);
  const activeTab = useUiStore((state) => state.settingsTab);
  const setActiveTab = useUiStore((state) => state.setSettingsTab);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [status, setStatus] = useState<Status | null>(null);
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

  useEffect(() => {
    if (!status) return;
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
        ? { text: 'Настройки сохранены', ok: true }
        : { text: 'Настройки действуют, но на сервер не записались: измените любую ещё раз.', ok: false },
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

  const eventsEnabled = useGameStore((state) => state.randomEvents.eventsEnabled);
  const toggleRandomEvents = useGameStore((state) => state.toggleRandomEvents);
  const signalsEnabled = useGameStore((state) => state.signalInterception.signalsEnabled);
  const caught = useGameStore((state) => state.signalInterception.totalSignalsCaught);
  const missed = useGameStore((state) => state.signalInterception.totalSignalsMissed);
  const toggleSignals = useGameStore((state) => state.toggleSignals);
  const openWindow = useUiStore((state) => state.openWindow);

  const ready = loadState === 'ready';

  return (
    <>
      <ConfirmDialogComponent />
      <div className="flex h-full flex-col">
        <div className="shrink-0 px-4 pt-2">
          <Tabs items={TABS} value={activeTab} onChange={setActiveTab} />
        </div>

        <div className="min-w-0 flex-1 space-y-4 overflow-y-auto p-4">
          {activeTab === 'gameplay' && (
            <>
              <Group title="Подсказки и вопросы">
                {/*
                  Карточка цели и замок разделов — здесь, а не на самой карточке (bigplan 73): рядом с
                  «Показать где» стояла кнопка, которая разом прятала цели и открывала все разделы.
                */}
                <Row
                  title="Карточка цели на карте"
                  hint={scenarioDismissed ? 'Одной строкой, без объяснений' : 'С объяснением, зачем и где'}
                >
                  <button
                    type="button"
                    className="btn hud-touch shrink-0"
                    onClick={scenarioDismissed ? restoreScenario : dismissScenario}
                  >
                    {scenarioDismissed ? 'С объяснением' : 'Одной строкой'}
                  </button>
                </Row>
                {sectionsLocked && (
                  <Row title="Разделы открываются целями" hint="Если игра вам знакома, откройте их все сразу">
                    <button type="button" className="btn hud-touch shrink-0" onClick={() => void askUnlockAll()}>
                      Открыть все
                    </button>
                  </Row>
                )}
                <Switch
                  title="Спрашивать перед сносом"
                  checked={settings.gameplay.confirmDestruction}
                  disabled={!ready}
                  onChange={(confirmDestruction) =>
                    change({ ...settings, gameplay: { ...settings.gameplay, confirmDestruction } })
                  }
                />
              </Group>

              {/* Выключатель событий стоял в «Журнале», сигналов — в конце этой вкладки, под своей статистикой. */}
              <Group title="Что происходит само">
                <Switch
                  title="Случайные события"
                  hint={`Раз в ${minutes(BASE_EVENT_INTERVAL_MIN)}–${minutes(BASE_EVENT_INTERVAL_MAX)} мин: находки и открытия, но и пираты с авариями`}
                  checked={eventsEnabled}
                  onChange={toggleRandomEvents}
                />
                <Switch
                  title="Сигналы на карте"
                  hint={
                    `Раз в ${minutes(SIGNAL_CONFIG.BASE_FREQUENCY_MIN)}–${minutes(SIGNAL_CONFIG.BASE_FREQUENCY_MAX)} мин: успели нажать — временный бонус` +
                    (caught + missed > 0 ? `. Поймано ${caught} из ${caught + missed}` : '')
                  }
                  checked={signalsEnabled}
                  onChange={toggleSignals}
                />
              </Group>

              <Group title="Голос ИКАРа" hint="Как часто ИКАР говорит. Выключить совсем нельзя: без него теряется сюжет.">
                <div className="flex gap-1.5" role="group" aria-label="Голос ИКАРа">
                  {ICARUS_VERBOSITY_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={icarusVerbosity === option.id}
                      className={`btn hud-touch flex-1 ${icarusVerbosity === option.id ? 'btn-info' : ''}`}
                      onClick={() => setIcarusVerbosity(option.id)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-content-muted">
                  {ICARUS_VERBOSITY_OPTIONS.find((option) => option.id === icarusVerbosity)?.title}
                </p>
              </Group>

              <Group
                title="Плавность карты"
                hint="Самое большее. Пока на карте ничего не меняется, она не перерисовывается. На скорость игры не влияет."
              >
                <select
                  value={settings.graphics.targetFPS}
                  disabled={!ready}
                  aria-label="Предел кадров карты"
                  onChange={(e) => change({ ...settings, graphics: { ...settings.graphics, targetFPS: Number(e.target.value) } })}
                  className="hud-touch w-full px-2 py-1.5 text-sm"
                >
                  {MAP_FPS_OPTIONS.map((fps) => (
                    <option key={fps} value={fps}>
                      {MAP_FPS_LABELS[fps]}
                    </option>
                  ))}
                </select>
              </Group>

              <Group title="Движение на экране" hint="«Меньше» убирает мигание на карте и переходы в окнах: вместо них — ровная яркость.">
                <Segmented
                  label="Движение на экране"
                  value={settings.graphics.motion}
                  onChange={(motion) => change({ ...settings, graphics: { ...settings.graphics, motion } })}
                  items={[
                    { id: 'system', label: 'Как в системе', disabled: !ready },
                    { id: 'less', label: 'Меньше', disabled: !ready },
                  ]}
                />
              </Group>
            </>
          )}

          {/* bigplan.md, пункты 15, 16, 35 */}
          {activeTab === 'audio' && (
            <Group>
              <Switch
                title="Выключить весь звук"
                checked={settings.audio.muteAll}
                disabled={!ready}
                onChange={(muteAll) => changeAudio({ muteAll })}
              />
              {/*
                Три отдельных регулятора, а не один: музыка и звуки интерфейса нужны игрокам в разных пропорциях,
                и «выключить музыку, оставить клики» — самый частый сценарий. Общий уровень поверх них.
              */}
              <VolumeSlider
                label="Фоновая музыка"
                hint="Спокойный генеративный фон без слов"
                value={settings.audio.musicVolume}
                disabled={settings.audio.muteAll || !ready}
                onChange={(v) => changeAudio({ musicVolume: v })}
              />
              <VolumeSlider
                label="Звуки интерфейса"
                hint="Нажатие на клетку, постройка, снос, завершение работ"
                value={settings.audio.sfxVolume}
                disabled={settings.audio.muteAll || !ready}
                onChange={(v) => changeAudio({ sfxVolume: v })}
              />
              <VolumeSlider
                label="Общая громкость"
                value={settings.audio.masterVolume}
                disabled={settings.audio.muteAll || !ready}
                onChange={(v) => changeAudio({ masterVolume: v })}
              />
              <p className="text-xs text-content-muted">
                Звук включается после первого нажатия в игре — так требуют браузеры.
              </p>
            </Group>
          )}

          {activeTab === 'hotkeys' && (
            <Group hint="На компьютере. Поменять их нельзя.">
              <dl className="space-y-2">
                {HOTKEY_HELP.map(({ keys, action }) => (
                  <div key={keys} className="flex items-baseline justify-between gap-3">
                    <dt className="shrink-0 rounded border border-edge bg-surface-2 px-2 py-0.5 text-xs text-content-primary">
                      {keys}
                    </dt>
                    <dd className="text-right text-sm text-content-secondary">{action}</dd>
                  </div>
                ))}
              </dl>
            </Group>
          )}

          {/* Сброс — последней строкой: прибитый к низу раздела, он был самой заметной кнопкой «Настроек». */}
          {activeTab !== 'hotkeys' && (
            <button type="button" className="btn btn-ghost hud-touch" disabled={!ready} onClick={() => void handleReset()}>
              Сбросить настройки…
            </button>
          )}
        </div>

        <div className="shrink-0 space-y-1 border-t border-edge px-4 py-2">
          {status && (
            <p role="status" className={`text-xs ${status.ok ? 'text-success' : 'text-warning'}`}>
              {status.text}
            </p>
          )}
          {loadState === 'failed' && (
            <button type="button" onClick={() => void load()} className="btn hud-touch w-full">
              Настройки не загрузились. Повторить
            </button>
          )}
          {/* Сюда приходят и за этим, а живёт оно в других окнах. */}
          <div className="flex flex-wrap gap-x-4">
            <button type="button" className="place-link hud-touch text-sm" onClick={() => openWindow('saves')}>
              Сохранения ▸
            </button>
            <button type="button" className="place-link hud-touch text-sm" onClick={() => openWindow('profile')}>
              Пароль и вход — в «Профиле» ▸
            </button>
          </div>
        </div>
      </div>
    </>
  );
};
