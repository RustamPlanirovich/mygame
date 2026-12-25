/**
 * ЧТО ЗНАЧИТ ЧИСЛО В ШАПКЕ — листом снизу (bigplan 77). На телефоне наведения нет, и всё, что объясняла подсказка:
 * что держит выпуск, хватит ли обороны, какие склады полны, — прочитать было нельзя. Первое касание показывает тот же
 * текст, а дорога в раздел — кнопкой на листе.
 */
import { Modal } from '../ui';

export interface ChipNoteText {
  /** Первая строка — заголовок. */
  text: string;
  /** Куда ведёт число; нет — раздел ещё закрыт, и нажатие только объясняет. */
  go?: { place: string; run: () => void };
}

export function ChipNote({ note, onClose }: { note: ChipNoteText; onClose: () => void }) {
  const [title, ...lines] = note.text.split('\n').filter(Boolean);
  return (
    <Modal open onClose={onClose} title={title} size="sm">
      <div className="space-y-3 p-4">
        {lines.length > 0 && (
          <div className="space-y-1 text-sm leading-snug text-content-secondary">
            {lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
        {note.go && (
          <button
            type="button"
            data-autofocus=""
            className="btn btn-primary min-h-11 w-full"
            onClick={() => {
              onClose();
              note.go!.run();
            }}
          >
            Открыть «{note.go.place}» ▸
          </button>
        )}
      </div>
    </Modal>
  );
}
