/**
 * Главная кнопка вкладки, прижатая к низу панели (bigplan 73): список над ней длиннее экрана, а решение — одно.
 * Липнет внутри прокрутки самой панели, поэтому место под сообщения на телефоне не занимает.
 */
import type { ReactNode } from 'react';

export function BottomBar({ children }: { children: ReactNode }) {
  return <div className="sticky bottom-0 z-10 -mx-2.5 border-t border-edge bg-surface-1 px-2.5 py-2.5">{children}</div>;
}
