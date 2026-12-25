/**
 * ВТОРОЕ НАЖАТИЕ ПО ИНЕРЦИИ (bigplan 77): кнопка, которая тратит невозвратное, полсекунды после нажатия молчит.
 * Обычный двойной щелчок покупал за QP два уровня вместо одного.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/** Двойной щелчок — до полусекунды; кто нажимает нарочно, задержки не заметит. */
const GUARD_MS = 600;

export function useClickGuard(ms = GUARD_MS): [boolean, (action: () => void) => () => void] {
  const [guarded, setGuarded] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const guard = useCallback(
    (action: () => void) => () => {
      setGuarded(true);
      timer.current = setTimeout(() => setGuarded(false), ms);
      action();
    },
    [ms],
  );
  return [guarded, guard];
}
