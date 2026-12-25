/**
 * ЖУРНАЛ: что случилось, что сказал ИКАР, что восстановлено из архива (Scens/15, §2; Scens/17, §3.4).
 *
 * Было два раздела — «События» и «Архив», и оба читали не так: в «Архиве» искали старое сохранение, в
 * «Событиях» — журнал станции (bigplan 73). Теперь это один «Журнал»; первой вкладкой — всё, что мелькнуло плашкой
 * или случилось без игрока (bigplan 77).
 *
 * Основной сюжет игры живёт в «Архиве» — и раздел НЕОБЯЗАТЕЛЬНЫЙ. Игрок, пришедший за цифрами,
 * никогда сюда не заходит и ничего не теряет в механике; игрок, пришедший за историей, читает
 * подряд. Именно это и есть замена одиннадцати блокирующих слайдов обучения, которых не прочитал
 * никто. «Реплики» — всё, что ИКАР говорил: плашка на карте — одна строка, и прозвучавшее, пока
 * игрок смотрел в другую сторону, раньше терялось за её лимитом.
 */

import { useGameStore } from '../../features/gameStore';
import { ARCHIVE_FRAGMENTS, archiveFragment, archiveRemaining } from '../../core/icarus/archive';
import { spokenBy } from '../../core/icarus/icarus';
import { clockText } from '../../core/i18n/saveTexts';
import { Tabs } from '../ui';
import { useUiStore, type JournalTabId } from '../../features/uiStore';
import { IcarusAdvice } from './IcarusLog';
import { missedCount } from '../../core/systems/noticeLog';
import { NoticeLog } from './NoticeLog';
import { PlaceLink } from './PlaceLink';

/** Клетка, о которой речь: «жила кончается: клетка (4, 7)». Её здание снесли — вести уже некуда. */
function tileOf(text: string, tiles: Record<string, unknown>): string | null {
  const found = /клетка \((\d+), (\d+)\)/.exec(text);
  const key = found && `${found[1]},${found[2]}`;
  return key && tiles[key] ? key : null;
}

export function JournalPanel() {
  const unlocked = useGameStore((s) => s.icarus.archive);
  const log = useGameStore((s) => s.icarus.log);
  const hasNotices = useGameStore((s) => s.galaxies.notifications.length > 0);
  const missed = useGameStore((s) => missedCount(s.galaxies.notifications));
  const tiles = useGameStore((s) => s.grid.tiles);
  // Ссылка называет вкладку сама; пришли из меню — открываем сообщения, а пока их не было — реплики.
  const asked = useUiStore((s) => s.journalTab);
  const setTab = useUiStore((s) => s.setJournalTab);
  const tab: JournalTabId = asked ?? (hasNotices ? 'messages' : 'lines');

  const remaining = archiveRemaining(unlocked);
  const now = Date.now();

  const tabs = [
    { id: 'messages' as const, label: 'Сообщения', badge: missed > 0 ? missed : undefined },
    { id: 'lines' as const, label: 'Реплики' },
    { id: 'fragments' as const, label: 'Архив', badge: `${unlocked.length}/${ARCHIVE_FRAGMENTS.length}` },
  ];

  return (
    <div className="p-2">
      <Tabs items={tabs} value={tab} onChange={setTab} className="mb-2" />

      {tab === 'messages' ? (
        <NoticeLog />
      ) : tab === 'lines' ? (
        <div className="flex flex-col gap-1">
          {log.length === 0 && (
            <p className="px-1 text-xs text-content-muted">ИКАР ещё ничего не сказал.</p>
          )}
          {/* Свежие — сверху: сюда приходят за тем, что только что пропустили. */}
          {[...log].reverse().map((entry) => {
            const { name, text } = spokenBy(entry);
            const tile = tileOf(text, tiles);
            return (
            <div key={`${entry.id}_${entry.at}`} className="rounded-md border border-edge bg-surface-3 px-2 py-1.5">
              <div className="flex items-baseline gap-2">
                <span className={`text-xs font-semibold ${name === 'ИКАР' ? 'text-info' : 'text-warning'}`}>
                  {name}
                </span>
                <span className="ml-auto text-xs tabular-nums text-content-muted">
                  {entry.at ? clockText(entry.at, now) : ''}
                </span>
              </div>
              <p className="mt-0.5 text-sm leading-snug text-content-primary">{text}</p>
              {/* Та же ссылка «туда, о чём речь», что и в логе на карте. */}
              <div className="mt-1 empty:hidden">
                <IcarusAdvice lineId={entry.id} />
                {tile && (
                  <span className="text-xs">
                    <PlaceLink target={{ to: 'tile', key: tile }}>Показать</PlaceLink>
                  </span>
                )}
              </div>
            </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {unlocked.length === 0 && (
            <p className="px-1 text-xs text-content-muted">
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
              <div key={id} className="rounded-md border border-edge bg-surface-3 p-2">
                <div className="text-sm font-semibold text-info">{fragment.title}</div>
                <p className="mt-1 text-sm leading-snug text-content-secondary">{fragment.text}</p>
              </div>
            );
          })}
          {unlocked.length > 0 && remaining.length > 0 && (
            <p className="px-1 text-xs text-content-muted">
              Осталось {ARCHIVE_FRAGMENTS.length - unlocked.length}: {remaining.join(', ')}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
