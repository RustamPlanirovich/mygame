/**
 * СПОР ДВУХ ВКЛАДОК (аудит 12.2026, п. 11; bigplan 77).
 *
 * Окно говорило «там» и «здесь», а какая партия где — нет: главу, здания и время игрок вспоминал сам, и ошибка стоила
 * вечера. Теперь у каждой стороны своя строка, кнопки равны, и обе обещают одно и то же — вторая партия не пропадёт.
 */
import { useEffect, useState } from 'react';
import { Modal } from '../../ui';
import { partyLine, whenText, type PartySummary } from '../../../core/i18n/saveTexts';
import { currentParty } from '../../../features/currentParty';
import { lastActionAt } from '../../../features/playerActivity';
import { loadOtherVersion, playHere, refreshHalt } from '../../../features/saveActions';
import { agoText, saveProblemText } from '../../../features/savePolicy';
import { useSaveSession, type SaveHalt } from '../../../features/saveRevision';
import { getPartySummary } from '../../../features/saveSummary';
import { useNowTicker } from '../../../hooks/useNowTicker';

/** Та вкладка могла записаться ещё раз, пока игрок думает. */
const REFRESH_MS = 15_000;

function Side({ title, party, when, action }: { title: string; party: string; when: string; action: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-md border border-edge bg-surface-3 p-3">
      <div className="flex-1">
        <div className="text-xs font-semibold uppercase tracking-wider text-content-secondary">{title}</div>
        <div className="text-sm font-semibold text-content-primary">{party}</div>
        <div className="text-xs text-content-muted">{when}</div>
      </div>
      {action}
    </div>
  );
}

export function SaveConflict({ halt, onDismiss }: { halt: SaveHalt; onDismiss: () => void }) {
  const now = useNowTicker(1000);
  const lastSavedAt = useSaveSession((s) => s.lastSavedAt);
  const [there, setThere] = useState<PartySummary>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    void refreshHalt();
    const id = window.setInterval(() => void refreshHalt(), REFRESH_MS);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let live = true;
    if (halt.saveId !== null) void getPartySummary(halt.saveId).then((party) => live && setThere(party));
    return () => {
      live = false;
    };
  }, [halt.saveId, halt.revision]);

  const acted = lastActionAt();
  /** Здесь после последней записи что-то делали: без копии оно пропало бы. */
  const unsaved = acted !== null && acted > (lastSavedAt ?? 0);

  const openThere = async () => {
    setBusy(true);
    setProblem('');
    const result = await loadOtherVersion({ keep: unsaved });
    if (result.ok) return;
    setProblem(`Партию этой вкладки отложить не вышло: ${saveProblemText(result.error)}`);
    setBusy(false);
  };
  const openAnyway = () => void loadOtherVersion({ keep: false });

  return (
    <Modal open onClose={onDismiss} title="Партия открыта в двух местах" size="md">
      <div data-save-guard className="space-y-3 p-4 text-sm">
        <p className="text-content-secondary">
          Её ведёт другая вкладка или устройство, поэтому отсюда она не записывается
          {lastSavedAt !== null && ` с ${whenText(lastSavedAt, now).replace('сегодня, ', '')}`}. Где продолжить?
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Side
            title="Здесь"
            party={partyLine(currentParty(), { full: true })}
            when={acted === null ? 'в этой вкладке ничего не нажимали' : `последнее действие ${agoText(now - acted)}`}
            action={
              <button
                type="button"
                className="btn hud-touch w-full"
                disabled={busy || halt.mustLoad}
                onClick={() => {
                  // Ответ дан — окно убираем сразу, не дожидаясь сервера: второй клик записал бы ещё раз.
                  onDismiss();
                  void playHere();
                }}
              >
                Играть здесь
              </button>
            }
          />
          <Side
            title="Там"
            party={partyLine(there, { full: true }) || 'записанная партия'}
            when={halt.updatedAt ? `записана ${whenText(halt.updatedAt, now)}` : 'записана в другом месте'}
            action={
              <button type="button" className="btn hud-touch w-full" disabled={busy} onClick={() => void openThere()}>
                Открыть ту
              </button>
            }
          />
        </div>
        {halt.mustLoad ? (
          <p className="text-xs text-warning">
            Там провели операцию с сейфом биржи, поэтому продолжить можно только ту партию: здесь эти ресурсы посчитались
            бы дважды или пропали.{unsaved && ' Сделанное здесь останется в «Сохранениях» → «Мои копии».'}
          </p>
        ) : (
          <p className="text-xs text-content-muted">
            {unsaved
              ? 'Ничего не пропадёт: вторая партия останется в «Сохранениях».'
              : 'Ничего не пропадёт: после последней записи здесь ничего не делали, а та партия останется в «Сохранениях».'}
          </p>
        )}
        {problem && (
          <div className="space-y-2">
            <p className="text-xs text-warning">{problem}</p>
            <button type="button" className="btn btn-danger hud-touch" onClick={openAnyway}>
              Открыть ту без копии
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
