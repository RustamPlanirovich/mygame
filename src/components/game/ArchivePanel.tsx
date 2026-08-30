/**
 * ЖУРНАЛ АРХИВА (Scens/15-Новый-сценарий.md, §2, канал 2).
 *
 * Основной сюжет игры живёт здесь — и раздел НЕОБЯЗАТЕЛЬНЫЙ. Игрок, пришедший за цифрами,
 * никогда сюда не заходит и ничего не теряет в механике; игрок, пришедший за историей,
 * читает подряд. Именно это и есть замена одиннадцати блокирующих слайдов обучения,
 * которых не прочитал никто.
 *
 * Раздела нет, пока не восстановлен первый фрагмент: пустой журнал сообщал бы, что игрок
 * что-то пропустил, хотя пропустить ещё нечего.
 */

import { useGameStore } from '../../features/gameStore';
import { ARCHIVE_FRAGMENTS, archiveFragment } from '../../core/icarus/archive';

export function ArchivePanel() {
  const unlocked = useGameStore((s) => s.icarus.archive);

  if (unlocked.length === 0) return null;

  return (
    <div className="p-2">
      <p className="mb-2 px-1 font-mono text-[10px] tabular-nums text-cyber-text-dim">
        Восстановлено {unlocked.length} из {ARCHIVE_FRAGMENTS.length}
      </p>

      <div className="flex flex-col gap-1.5">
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
    </div>
  );
}
