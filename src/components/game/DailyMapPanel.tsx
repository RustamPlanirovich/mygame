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
import { formatNumber } from '../../core/math/format';
import { D } from '../../core/math/format';
import { DAILY_RUN_MS, dailySlotName } from '../../core/constants/daily';
import { getDaily, setDailyHandoff, type DailyResponse } from '../../utils/dailyApi';
import { createGameSlot, getGameSlots, switchGameSlot } from '../../utils/settingsApi';
import { GameIcon } from '../ui/icons';

function formatLeft(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function DailyMapPanel() {
  const daily = useGameStore((s) => s.daily);
  const peak = useGameStore((s) => s.prestige.runPeakValuePerSec);
  const startDailyRun = useGameStore((s) => s.startDailyRun);
  const [info, setInfo] = useState<DailyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const res = await getDaily();
      if (res.ok) setInfo(res);
      else setError(res.error ?? 'Не удалось загрузить карту дня');
    } catch (e) {
      setError(String(e));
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
  }, [load]);

  const onThisMap = info?.day !== undefined && daily.day === info.day;
  const elapsed = onThisMap ? now - daily.startedAt : 0;
  const left = DAILY_RUN_MS - elapsed;

  const start = async () => {
    if (!info?.day || info.seed === undefined) return;
    setBusy(true);
    setError(null);
    try {
      const name = dailySlotName(info.day);
      let slotId: number | null = null;
      const created = await createGameSlot(name, 'Общая раскладка дня, зачёт — пик производства за 30 минут');
      if (created.ok && created.slot) {
        slotId = created.slot.id;
      } else if (created.error === 'SLOT_NAME_EXISTS') {
        const slots = await getGameSlots();
        slotId = slots.slots?.find((s) => s.name === name)?.id ?? null;
      } else {
        setError(created.error ?? 'Не удалось создать слот');
      }
      if (slotId === null) return;
      const switched = await switchGameSlot(slotId);
      if (!switched.ok) {
        setError(switched.error ?? 'Не удалось переключить слот');
        return;
      }
      setDailyHandoff({ day: info.day, seed: info.seed });
      // Как GameSlotsManager: слот сменился — страница перезагружается, забег стартует после загрузки.
      localStorage.removeItem('gameState');
      localStorage.removeItem('currentSaveId');
      window.location.reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-3 space-y-3">
      <div>
        <h2 className="text-lg text-cyber-green uppercase tracking-wide flex items-center gap-1.5">
          <GameIcon icon="event" size={16} />
          <span>Карта дня{info?.day ? ` · ${info.day}` : ''}</span>
        </h2>
        <div className="text-[10px] text-cyber-text-dim mt-1">
          Одна раскладка на всех на сутки. Зачёт — пик производства (₡/с) за первые{' '}
          {info?.minutes ?? 30} минут забега; дальше можно играть, но в таблицу идёт только этот пик.
          Забег живёт в отдельном слоте — основная партия не трогается.
        </div>
      </div>

      {error && <div className="text-xs text-cyber-red">{error}</div>}

      {/* Мой забег */}
      <div className="cyber-panel p-2 text-xs">
        {onThisMap ? (
          daily.submittedScore !== null ? (
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-cyber-green font-semibold">Результат отправлен: {formatNumber(D(daily.submittedScore))} ₡/с</div>
                {info?.mine && <div className="text-cyber-text-dim mt-0.5">Место {info.mine.rank} из {info.participants ?? '—'}</div>}
              </div>
              {/* Мы уже в слоте карты дня — новая попытка без смены слота и перезагрузки. В таблицу пойдёт лучший. */}
              <button
                type="button"
                className="cyber-button text-[11px] py-1.5 px-3 shrink-0"
                onClick={() => info?.day && info.seed !== undefined && startDailyRun(info.day, info.seed)}
              >
                Ещё попытка
              </button>
            </div>
          ) : (
            <div>
              <div className="text-cyber-blue font-semibold">Забег идёт · осталось {formatLeft(left)}</div>
              <div className="text-cyber-text-dim mt-0.5">
                Пик сейчас: <span className="text-cyber-text">{formatNumber(peak)} ₡/с</span> — он и уйдёт в таблицу.
              </div>
            </div>
          )
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="text-cyber-text-dim">
              {info?.mine ? `Ваш результат сегодня: ${formatNumber(D(info.mine.score))} ₡/с, место ${info.mine.rank}` : 'Сегодня вы ещё не играли карту дня.'}
            </div>
            <button type="button" className="cyber-button text-[11px] py-1.5 px-3 shrink-0" disabled={busy || !info?.ok} onClick={() => void start()}>
              {busy ? '…' : info?.mine ? 'Ещё попытка' : 'Играть'}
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
