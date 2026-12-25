import { useState } from 'react';
import { GameIcon } from '../ui';

interface PasswordInputProps {
  value: string;
  onChange: (value: string) => void;
  /** current-password / new-password — по нему менеджер паролей решает, подставить или сохранить. */
  autoComplete: 'current-password' | 'new-password';
  autoFocus?: boolean;
  id?: string;
}

/**
 * Поле пароля с кнопкой «показать» (bigplan 55). На телефоне опечатку в скрытом пароле не
 * видно, а это одна из причин «не могу войти».
 */
export const PasswordInput = ({ value, onChange, autoComplete, autoFocus, id }: PasswordInputProps) => {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className="min-h-11 w-full py-1.5 pl-2.5 pr-11 text-sm sm:min-h-0 sm:pr-9"
        required
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="icon-btn absolute right-0 top-1/2 h-11 w-11 -translate-y-1/2 sm:right-1 sm:h-7 sm:w-7"
        aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
        title={visible ? 'Скрыть пароль' : 'Показать пароль'}
      >
        <GameIcon icon={visible ? 'visibility_off' : 'visibility'} size={16} />
      </button>
    </div>
  );
};
