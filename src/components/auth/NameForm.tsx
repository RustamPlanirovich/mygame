import { useState, type FormEvent, type ReactNode } from 'react';
import { NAME_PLACEHOLDER, NAME_PRIVACY, nameTooLong, renameRule, renameWait } from '../../core/auth/playerName';
import { askConfirm } from '../../features/confirmStore';
import { useOwnNameStore } from '../../features/ownNameStore';

interface NameFieldProps {
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}

/** Поле имени. `off` — чтобы браузер не подставил сюда настоящие имя и фамилию: ровно их мы и прячем. */
export const NameField = ({ value, onChange, autoFocus }: NameFieldProps) => {
  const tooLong = nameTooLong(value);
  return (
    <>
      <input
        type="text"
        name="game-name"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={NAME_PLACEHOLDER}
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        aria-invalid={tooLong !== null}
        className="min-h-11 w-full px-2.5 py-1.5 text-sm sm:min-h-0"
      />
      {tooLong && <span className="mt-1 block text-xs text-danger" role="alert">{tooLong}</span>}
    </>
  );
};

/** Выбрать или сменить имя: «Профиль» и предложение тем, кто играл до того, как имена появились (bigplan 73). */
export const NameForm = ({ initial, renameDays, onSaved, children }: {
  initial: string;
  renameDays: number;
  onSaved: () => void;
  /** Вторая кнопка — «Отмена» или «Оставить так». */
  children?: ReactNode;
}) => {
  const save = useOwnNameStore((s) => s.save);
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // Опечатку в имени видят все и целую неделю: показываем его ещё раз до записи.
    const wait = renameWait(renameDays);
    if (wait && !(await askConfirm({ title: `Вас будут видеть как «${name.trim()}»`, message: wait, confirmText: 'Сохранить' }))) return;
    setBusy(true);
    const problem = await save(name);
    setBusy(false);
    setError(problem);
    if (!problem) onSaved();
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-2">
      <label className="block">
        <span className="stat-label mb-1 block">Имя в игре</span>
        <NameField value={name} onChange={setName} autoFocus />
      </label>
      <p className="text-xs text-content-muted">{NAME_PRIVACY} {renameRule(renameDays)}</p>
      {error && <p className="text-xs text-danger" role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || name.trim() === '' || nameTooLong(name) !== null} className="btn-primary min-h-11 px-4 py-3 sm:min-h-0 sm:py-1.5">
          {busy ? 'Сохраняем…' : 'Сохранить'}
        </button>
        {children}
      </div>
    </form>
  );
};
