/**
 * Прежние версии записанной партии (аудит 12.2026, п. 121; bigplan 73).
 *
 * Сервер складывает версию в историю перед каждой опасной заменой («Играть здесь», открытая копия, перезапись) и раз в
 * час при автосейве. Открытие было двухходовым: «Вернуть копией», потом найти копию в списке и загрузить, — семь
 * нажатий до партии часовой давности. Порядок на сервере прежний, просто оба шага теперь за одной кнопкой.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { NO_VERSIONS_TEXT, partyLine, versionNote, whenText, type PartySummary } from '../../../core/i18n/saveTexts';
import { agoText, saveProblemText } from '../../../features/savePolicy';
import { getVersionsSummary } from '../../../features/saveSummary';
import { getSaveHistory, type SaveVersion } from '../../../features/saveTransport';
import { SkeletonRows } from '../../ui';
import { SaveRow } from './SaveRow';

/** Сколько версий видно сразу: за вчерашней приходят реже, чем за той, что была час назад. */
const PREVIEW = 3;
const DAY_MS = 86_400_000;

export function SaveVersions({
  saveId,
  revision,
  now,
  busy,
  onOpen,
  onKeep,
}: {
  saveId: number;
  /** Меняется — список перечитывается: появилась новая версия. */
  revision: number;
  now: number;
  busy: boolean;
  /** `label` — «сегодня, 20:05 · Глава 3 · 34 здания»: вопрос обязан назвать, куда уходим. */
  onOpen: (version: SaveVersion, label: string) => void;
  onKeep: (version: SaveVersion) => void;
}) {
  const [versions, setVersions] = useState<SaveVersion[] | null>(null);
  const [summaries, setSummaries] = useState<Record<number, PartySummary>>({});
  const [problem, setProblem] = useState('');
  const [all, setAll] = useState(false);
  /** Чей ответ ещё нужен: список успевают закрыть и открыть раньше, чем пришёл прежний. */
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = ++asked.current;
    const result = await getSaveHistory(saveId);
    if (mine !== asked.current) return;
    if (!result.ok) {
      setProblem(saveProblemText(result.error));
      setVersions((was) => was ?? []);
      return;
    }
    setProblem('');
    setVersions(result.history);
    if (result.history.length === 0) return;
    const found = await getVersionsSummary(saveId, PREVIEW);
    if (mine === asked.current) setSummaries((was) => ({ ...was, ...found }));
  }, [saveId]);

  const forget = useCallback(() => void asked.current++, []);
  useEffect(() => {
    void load();
    return forget;
  }, [load, forget, revision]);

  if (versions === null) return <SkeletonRows rows={2} />;
  if (problem) return <p className="text-xs text-warning">{problem}</p>;
  if (versions.length === 0) {
    return (
      <p className="text-xs text-content-muted">
        {NO_VERSIONS_TEXT}
      </p>
    );
  }

  const showAll = () => {
    setAll(true);
    // Сводка стоит серверу распаковки каждой версии, поэтому остальные — только теперь.
    void getVersionsSummary(saveId, versions.length).then((found) => setSummaries((was) => ({ ...was, ...found })));
  };

  return (
    <div className="space-y-1.5">
      {(all ? versions : versions.slice(0, PREVIEW)).map((version) => {
        const when = whenText(version.savedAt, now);
        const party = partyLine(summaries[version.id]);
        // «25 мин назад» — рядом со временем: вспоминают не час, а «перед тем, как я всё снёс» (bigplan 77).
        const age = now - Date.parse(version.savedAt);
        return (
          <SaveRow
            key={version.id}
            title={age < DAY_MS ? `${when} · ${agoText(age)}` : when}
            meta={[partyLine(summaries[version.id], { full: true }), versionNote(version.reason, version.detail)].filter(Boolean).join(' · ')}
            action={
              <button
                type="button"
                className="btn hud-touch shrink-0"
                disabled={busy}
                aria-label={`Открыть версию: ${when}`}
                onClick={() => onOpen(version, [when, party].filter(Boolean).join(' · '))}
              >
                Открыть
              </button>
            }
            more={(close) => (
              <button
                type="button"
                className="btn hud-touch"
                disabled={busy}
                onClick={() => {
                  close();
                  onKeep(version);
                }}
              >
                Положить в «Мои копии», не открывая
              </button>
            )}
          />
        );
      })}
      {!all && versions.length > PREVIEW && (
        <button type="button" className="btn btn-ghost hud-touch" onClick={showAll}>
          Показать все ({versions.length})
        </button>
      )}
    </div>
  );
}
