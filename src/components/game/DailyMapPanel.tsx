/**
 * КАРТА ДНЯ (Scens/19, этап 7).
 *
 * Одна раскладка на всех на сутки, зачёт — пик производства (то же число, что в шапке и в
 * престиже) за первые 30 минут забега. Мультиплеерный азарт без PvP и ставок: сравнивают
 * раскладку базы, а не кошельки.
 *
 * Забег идёт в отдельном слоте «Карта дня YYYY-MM-DD», чтобы основной сейв не пострадал:
 * создаём (или находим) слот → переключаемся → перезагрузка (как в GameSlotsManager) → после
 * загрузки App.tsx читает метку и запускает startDailyRun с seed дня.
 */
import { useCallback, useEffect, useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { D, formatCountdown, formatNumber } from '../../core/math/format';
import { DAILY_RUN_MINUTES, dailyDateText, dailyRunPhase, dailySlotName, pickMainSlot } from '../../core/constants/daily';
import { getDaily, setDailyHandoff, type DailyResponse } from '../../utils/dailyApi';
import { createGameSlot, getGameSlots, switchGameSlot } from '../../utils/settingsApi';
import { GameIcon } from '../ui/icons';
import { keepProgressBeforeLeaving, leaveForAnotherGame } from '../../features/saveActions';
import { getSaveSlotId } from '../../features/saveRevision';
import { SLOT_ERROR_TEXT, serverErrorText } from '../../core/i18n/serverError';
import { useConfirmDialog } from './ConfirmDialog';

export function DailyMapPanel() {
  const daily = useGameStore((s) => s.daily);
  const peak = useGameStore((s) => s.prestige.runPeakValuePerSec);
  const startDailyRun = useGameStore((s) => s.startDailyRun);
  const { confirm: showConfirm, DialogComponent: ConfirmDialogComponent } = useConfirmDialog();
  const [info, setInfo] = useState<DailyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const res = await getDaily();
      if (res.ok) setInfo(res);
      else setError(serverErrorText(res, 'Не удалось загрузить карту дня'));
    } catch {
      setError('Нет связи с сервером.');
    }
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    // Таблица обновляется раз в минуту: результаты приходят по одному за полчаса.
    const reload = setInterval(() => void load(), 60_000);
    return () => {
      clearInterval(id);
      clearInterval(reload);
    };
    // Счёт отправлен — таблицу перечитываем сразу: иначе в ней минуту нет своей же строки.
  }, [load, daily.submittedScore]);

  // Забег — по самой партии: часы и пик видны и без ответа сервера.
  const { phase, leftMs } = dailyRunPhase(daily, now);
  // Забег прошлого дня: сегодняшняя карта уже другая.
  const isToday = daily.day !== null && (info?.day === undefined || info.day === daily.day);

  const start = async () => {
    if (!info?.day || info.seed === undefined) return;
    setBusy(true);
    setError(null);
    try {
      // Создание слота сразу переключает аккаунт на него, поэтому основная партия — раньше (п. 22 аудита).
      if (!(await keepProgressBeforeLeaving(showConfirm))) return;
      const name = dailySlotName(info.day);
      let slotId: number | null = null;
      const created = await createGameSlot(name, 'Общая раскладка дня, зачёт — пик производства за 30 минут');
      if (created.ok && created.slot) {
        slotId = created.slot.id;
      } else if (created.error === 'SLOT_NAME_EXISTS') {
        const slots = await getGameSlots();
        slotId = slots.slots?.find((s) => s.name === name)?.id ?? null;
      } else {
        setError(serverErrorText(created, 'Не удалось создать игру', SLOT_ERROR_TEXT));
      }
      if (slotId === null) return;
      const switched = await switchGameSlot(slotId);
      if (!switched.ok) {
        setError(serverErrorText(switched, 'Не удалось открыть игру', SLOT_ERROR_TEXT));
        return;
      }
      setDailyHandoff({ day: info.day, seed: info.seed });
      // Как GameSlotsManager: слот сменился — страница перезагружается, забег стартует после загрузки.
      leaveForAnotherGame();
    } finally {
      setBusy(false);
    }
  };

  /*
   * Обратный путь из забега. Раньше его не было: «Ещё попытка» перезапускает забег в том же
   * слоте, и вернуться к своей базе можно было только через Профиль → «Управление играми».
   */
  const backToMain = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await getGameSlots();
      if (!res.ok || !res.slots) {
        setError(serverErrorText(res, 'Не удалось получить список игр', SLOT_ERROR_TEXT));
        return;
      }
      const main = pickMainSlot(res.slots, getSaveSlotId() ?? res.currentSlotId);
      if (!main) {
        setError('Обычной игры нет — создайте её: Профиль → «Управление играми»');
        return;
      }
      // До переключения: без записи отметка «результат отправлен» могла не дожить до автосейва,
      // и при возврате в забег счёт ушёл бы повторно.
      if (!(await keepProgressBeforeLeaving(showConfirm))) return;
      const switched = await switchGameSlot(main.id);
      if (!switched.ok) {
        setError(serverErrorText(switched, 'Не удалось открыть игру', SLOT_ERROR_TEXT));
        return;
      }
      // Как GameSlotsManager: после смены слота состояние собирается заново перезагрузкой.
      leaveForAnotherGame();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-3 space-y-3">
      <ConfirmDialogComponent />
      <div>
        <h2 className="text-lg text-cyber-green uppercase tracking-wide flex items-center gap-1.5">
          <GameIcon icon="event" size={16} />
          <span>Карта дня{info?.day ? ` · ${dailyDateText(info.day)}` : ''}</span>
        </h2>
        <div className="text-[10px] text-cyber-text-dim mt-1">
          Одна раскладка на всех на сутки. Зачёт — пик производства (₡/с) за первые{' '}
          {info?.minutes ?? DAILY_RUN_MINUTES} минут забега; дальше можно играть, но в таблицу идёт только этот пик.
          Забег живёт в отдельном слоте — основная партия не трогается.
        </div>
      </div>

      {error && <div className="text-xs text-cyber-red">{error}</div>}

      {/* Мой забег */}
      <div className="cyber-panel p-2 text-xs">
        {phase === 'running' && (
          <div>
            <div className="text-cyber-blue font-semibold">Забег идёт · осталось {formatCountdown(leftMs)}</div>
            <div className="text-cyber-text-dim mt-0.5">
              Пик сейчас: <span className="text-cyber-text">{formatNumber(peak)} ₡/с</span> — он и уйдёт в таблицу.
            </div>
          </div>
        )}
        {phase === 'sending' && (
          <div>
            <div className="text-cyber-blue font-semibold">Время вышло · отправляем результат</div>
            <div className="text-cyber-text-dim mt-0.5">
              Пик забега: <span className="text-cyber-text">{formatNumber(peak)} ₡/с</span>. Нет связи — отправим, когда появится.
            </div>
          </div>
        )}
        {phase === 'done' && isToday && (
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-cyber-green font-semibold">Забег окончен: пик {formatNumber(D(daily.submittedScore ?? 0))} ₡/с</div>
              {info?.mine && (
                <div className="text-cyber-text-dim mt-0.5">
                  Лучший за день: {formatNumber(D(info.mine.score))} ₡/с, место {info.mine.rank} из {info.participants ?? '—'}
                </div>
              )}
            </div>
            {/* Мы уже в слоте карты дня — новая попытка без смены слота и перезагрузки. В таблицу пойдёт лучший. */}
            <button
              type="button"
              className="cyber-button text-[11px] py-1.5 px-3 shrink-0"
              disabled={busy || info?.seed === undefined}
              onClick={() => info?.day && info.seed !== undefined && startDailyRun(info.day, info.seed)}
            >
              Ещё попытка
            </button>
          </div>
        )}
        {(phase === 'none' || (phase === 'done' && !isToday)) && (
          <div className="flex items-center justify-between gap-2">
            <div className="text-cyber-text-dim">
              {daily.day !== null && `Это забег за ${dailyDateText(daily.day)}, он окончен. `}
              {info?.mine
                ? `Ваш результат сегодня: ${formatNumber(D(info.mine.score))} ₡/с, место ${info.mine.rank}`
                : 'Сегодня вы ещё не играли карту дня.'}
            </div>
            <button type="button" className="cyber-button text-[11px] py-1.5 px-3 shrink-0" disabled={busy || !info?.ok} onClick={() => void start()}>
              {busy ? '…' : info?.mine ? 'Ещё попытка' : 'Играть'}
            </button>
          </div>
        )}
        {/*
          Дорога домой — с первой секунды забега (bigplan 71): она появлялась только после
          отправленного счёта, и передумавший оставался в чужой игре на полчаса.
        */}
        {phase !== 'none' && (
          <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-cyber-gray/40">
            <div className="text-cyber-text-dim">
              {phase === 'running'
                ? 'Часы забега идут и без вас. Он останется в «Мои игры»: вернётесь сегодня — отправим лучший пик.'
                : 'Забег останется в «Мои игры» — к нему можно вернуться.'}
            </div>
            <button type="button" className="cyber-button text-[11px] py-1.5 px-3 shrink-0" disabled={busy} onClick={() => void backToMain()}>
              {busy ? '…' : 'В основную игру'}
            </button>
          </div>
        )}
      </div>

      {/* Таблица */}
      <div>
        <div className="text-xs font-bold text-cyber-text mb-1">
          Топ дня <span className="text-cyber-text-dim font-normal">· участников: {info?.participants ?? 0}</span>
        </div>
        {info?.top && info.top.length > 0 ? (
          <table className="w-full text-xs tabular-nums">
            <tbody>
              {info.top.map((row) => (
                <tr key={row.playerId} className={`border-b border-cyber-gray/40 ${row.mine ? 'text-cyber-green' : 'text-cyber-text'}`}>
                  <td className="py-1 pr-2 w-6 text-cyber-text-dim">{row.rank}</td>
                  <td className="py-1 pr-2 truncate">{row.playerName}</td>
                  <td className="py-1 text-right">{formatNumber(D(row.score))} ₡/с</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="text-[10px] text-cyber-text-dim">Пока никто не отправил результат. Первый — ваш.</div>
        )}
      </div>
    </div>
  );
}
