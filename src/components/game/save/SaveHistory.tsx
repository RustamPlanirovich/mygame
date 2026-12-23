/**
 * Прежние версии сохранения (аудит 12.2026, п. 121 — сторона игрока).
 *
 * Сервер складывает версию в историю перед каждой опасной заменой («Играть здесь», открытая копия,
 * перезапись) и раз в час при автосейве. Возвращается она отдельной копией: текущую партию кнопка
 * не трогает, поэтому подтверждения не спрашивает.
 */
import { useState } from 'react';
import { saveProblemText } from '../../../features/savePolicy';
import { getSaveHistory, restoreSaveVersion, type SaveVersion } from '../../../features/saveTransport';

const REASON_LABEL: Record<string, string> = {
  autosave: 'автосохранение',
  takeover: 'заменена другой партией',
  overwrite: 'перезаписана вручную',
};

const whenText = (iso: string) =>
  new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function SaveHistory({ saveId, onRestored }: { saveId: number; onRestored: () => void }) {
  /** null — список закрыт. */
  const [versions, setVersions] = useState<SaveVersion[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const toggle = async () => {
    setNote('');
    if (versions) {
      setVersions(null);
      return;
    }
    setBusy(true);
    const result = await getSaveHistory(saveId);
    setBusy(false);
    if (result.ok) setVersions(result.history);
    else setNote(saveProblemText(result.error));
  };

  const restore = async (version: SaveVersion) => {
    setBusy(true);
    const result = await restoreSaveVersion(version.id);
    setBusy(false);
    setNote(result.ok ? `Готово: копия «${result.name}» добавлена в ваши сохранения.` : saveProblemText(result.error));
    if (result.ok) onRestored();
  };

  return (
    <div className="mt-1 text-xs">
      <button
        type="button"
        onClick={() => void toggle()}
        disabled={busy}
        aria-expanded={versions !== null}
        className="text-content-muted underline-offset-2 hover:text-accent hover:underline disabled:opacity-60"
      >
        Прежние версии
      </button>
      {note && <p className="mt-1 text-content-muted" role="status">{note}</p>}
      {versions?.length === 0 && <p className="mt-1 text-content-faint">Пока нет: версия откладывается раз в час игры.</p>}
      {versions && versions.length > 0 && (
        <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto">
          {versions.map((version) => (
            <li key={version.id} className="flex items-center justify-between gap-2">
              <span className="text-content-muted">
                {whenText(version.savedAt)}
                {REASON_LABEL[version.reason] && ` · ${REASON_LABEL[version.reason]}`}
              </span>
              <button
                type="button"
                onClick={() => void restore(version)}
                disabled={busy}
                className="shrink-0 text-accent underline-offset-2 hover:underline disabled:opacity-60"
              >
                Вернуть копией
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
