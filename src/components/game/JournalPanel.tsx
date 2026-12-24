/**
 * ЖУРНАЛ: что случилось, что сказал ИКАР, что восстановлено из архива (Scens/15, §2; Scens/17, §3.4).
 *
 * Было два раздела — «События» и «Архив», и оба читали не так: в «Архиве» искали старое сохранение, в
 * «Событиях» — журнал станции (bigplan 73). Теперь это один «Журнал» с тремя вкладками.
 *
 * Основной сюжет игры живёт в «Архиве» — и раздел НЕОБЯЗАТЕЛЬНЫЙ. Игрок, пришедший за цифрами,
 * никогда сюда не заходит и ничего не теряет в механике; игрок, пришедший за историей, читает
 * подряд. Именно это и есть замена одиннадцати блокирующих слайдов обучения, которых не прочитал
 * никто. «Реплики» — всё, что ИКАР говорил: плашка на карте — одна строка, и прозвучавшее, пока
 * игрок смотрел в другую сторону, раньше терялось за её лимитом.
 */

import { useGameStore } from '../../features/gameStore';
import { ARCHIVE_FRAGMENTS, archiveFragment } from '../../core/icarus/archive';
import { Tabs } from '../ui';
import { useUiStore, type JournalTabId } from '../../features/uiStore';
import { IcarusAdvice } from './IcarusLog';
import { RandomEventsPanel } from './RandomEventsPanel';

/*
 * Кто говорит. В прологе есть реплики носителя — они записаны с тире («— Кто здесь?») и без
 * автора, как и реплики ИКАРа: на плашке их отличает тире, а здесь, где у каждой строки есть
 * подпись, «ИКАР» над словами игрока был бы враньём.
 */
function speakerOf(entry: { text: string; speaker?: string }): string {
  if (entry.speaker) return entry.speaker;
  return entry.text.trimStart().startsWith('—') ? 'Вы' : 'ИКАР';
}

function formatTime(at: number): string {
  if (!at) return '';
  return new Date(at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

export function JournalPanel() {
  const unlocked = useGameStore((s) => s.icarus.archive);
  const log = useGameStore((s) => s.icarus.log);
  const hasEvents = useGameStore((s) => s.randomEvents.eventHistory.length > 0);
  // Ссылка называет вкладку сама; пришли из меню — открываем события, а пока их не было — реплики.
  const asked = useUiStore((s) => s.journalTab);
  const setTab = useUiStore((s) => s.setJournalTab);
  const tab: JournalTabId = asked ?? (hasEvents ? 'events' : 'lines');

  const tabs = [
    { id: 'events' as const, label: 'События' },
    { id: 'lines' as const, label: 'Реплики' },
    { id: 'fragments' as const, label: 'Архив', badge: `${unlocked.length}/${ARCHIVE_FRAGMENTS.length}` },
  ];

  return (
    <div className="p-2">
      <Tabs items={tabs} value={tab} onChange={setTab} size="sm" className="mb-2" />

      {tab === 'events' ? (
        <RandomEventsPanel />
      ) : tab === 'lines' ? (
        <div className="flex flex-col gap-1">
          {log.length === 0 && (
            <p className="px-1 text-[11px] text-cyber-text-dim">ИКАР ещё ничего не сказал.</p>
          )}
          {/* Свежие — сверху: сюда приходят за тем, что только что пропустили. */}
          {[...log].reverse().map((entry) => (
            <div key={`${entry.id}_${entry.at}`} className="rounded border border-cyber-border bg-cyber-darker px-2 py-1.5">
              <div className="flex items-baseline gap-2">
                <span className={`text-[10px] ${speakerOf(entry) === 'ИКАР' ? 'text-cyber-blue' : 'text-cyber-yellow'}`}>
                  {speakerOf(entry)}
                </span>
                <span className="ml-auto font-mono text-[10px] tabular-nums text-cyber-text-dim">
                  {formatTime(entry.at)}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-cyber-text">{entry.text}</p>
              {/* Та же ссылка «туда, о чём речь», что и в логе на карте. */}
              <div className="mt-1 empty:hidden">
                <IcarusAdvice lineId={entry.id} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {unlocked.length === 0 && (
            <p className="px-1 text-[11px] text-cyber-text-dim">
              Ни одного фрагмента пока не восстановлено: архив читается по мере того, как растёт станция.
            </p>
          )}
          {/*
            Порядок — в котором фрагменты пришли игроку, а не в котором объявлены: условия
            привязаны к вехам, и у разных игроков вехи наступают в разном порядке.
          */}
          {unlocked.map((id) => {
            const fragment = archiveFragment(id);
            if (!fragment) return null;
            return (
              <div key={id} className="rounded border border-cyber-border bg-cyber-darker p-2">
                <div className="text-[11px] text-cyber-blue">{fragment.title}</div>
                <p className="mt-1 text-[11px] leading-snug text-cyber-text-dim">{fragment.text}</p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
