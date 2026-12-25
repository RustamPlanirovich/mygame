/** Правки игры списком «было → стало»: вопрос перед отправкой, история сохранений, журнал (bigplan 77). */
import { Modal } from '../../ui';
import { describeChange, type ConfigChanges } from '../../../core/tuning/configChanges';

export function ChangesList({ changes }: { changes: ConfigChanges }) {
  const hidden = changes.total - changes.list.length;
  return (
    <ul className="space-y-1">
      {changes.list.map((change) => {
        const text = describeChange(change);
        return (
          <li key={`${change.area}:${change.key}`} className="rounded bg-surface-raised/40 px-2 py-1.5 text-xs">
            <span className="block text-content-primary">{text.title}</span>
            <span className={`block break-words tabular-nums ${text.strong ? 'font-semibold text-warning' : 'text-content-secondary'}`}>
              {text.from} → {text.to}
              {text.strong && ' · сильное изменение'}
            </span>
            {text.place && <span className="block text-3xs text-content-faint">{text.place}</span>}
          </li>
        );
      })}
      {hidden > 0 && <li className="px-2 text-2xs text-content-faint">И ещё {hidden}</li>}
    </ul>
  );
}

/** Вопрос перед тем, как правка уйдёт всем игрокам. */
export function ConfirmChanges({
  changes,
  busy,
  onConfirm,
  onCancel,
}: {
  changes: ConfigChanges;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const strong = changes.list.filter((change) => describeChange(change).strong).length;
  return (
    <Modal
      open
      onClose={onCancel}
      title="Что изменится у всех игроков"
      subtitle={strong > 0 ? `Изменений: ${changes.total}, из них сильных: ${strong}` : `Изменений: ${changes.total}`}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn" data-autofocus onClick={onCancel}>
            Отмена
          </button>
          <button type="button" className="btn-primary" disabled={busy} onClick={onConfirm}>
            Разослать всем
          </button>
        </div>
      }
    >
      <div className="p-3">
        <ChangesList changes={changes} />
      </div>
    </Modal>
  );
}
