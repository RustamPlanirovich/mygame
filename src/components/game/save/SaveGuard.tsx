/**
 * ВОПРОСЫ О СОХРАНЕНИИ, которые не решить за игрока (аудит 12.2026, п. 11, 20, 120).
 *
 * Партию продолжили в другой вкладке или на телефоне, удалили, обновили игру, истёк вход. Раньше
 * каждый случай решался молча и не в пользу игрока: вкладка писала поверх чужого, перезагружала
 * своё или играла дальше, ничего не сохраняя.
 */
import { useEffect } from 'react';
import { ConfirmDialog } from '../ConfirmDialog';
import { watchPlayerActivity } from '../../../features/playerActivity';
import { agoText } from '../../../features/savePolicy';
import { closeSaveSession, useSaveSession } from '../../../features/saveRevision';
import { ReloginDialog } from './ReloginDialog';
import { SaveConflict } from './SaveConflict';
import { useSaveGuard } from './saveGuardStore';

const reloadPage = () => {
  closeSaveSession();
  window.location.reload();
};

/** Что пропадёт при обновлении: запись остановлена, и всё после последней живёт только в этой вкладке (bigplan 77). */
const unsavedText = (lastSavedAt: number | null): string =>
  `Сделанное здесь после последней записи${lastSavedAt === null ? '' : ` (${agoText(Date.now() - lastSavedAt)})`} пропадёт.`;

export function SaveGuard({ email }: { email: string }) {
  const halt = useSaveSession((s) => s.halt);
  const authLost = useSaveSession((s) => s.authLost);
  const lastSavedAt = useSaveSession((s) => s.lastSavedAt);
  const dismissed = useSaveGuard((s) => s.dismissed);
  const dismiss = useSaveGuard((s) => s.dismiss);
  const reopen = useSaveGuard((s) => s.reopen);

  // Спору двух вкладок нужно, когда здесь в последний раз что-то делали, — слушаем с самого начала игры.
  useEffect(() => watchPlayerActivity(), []);

  // «Не сейчас» относится к одному вопросу: следующий должен показаться сам.
  // `mustLoad` — уже другой вопрос: «Играть здесь» нажали, а там тем временем провели операцию с сейфом.
  const question = halt && `${halt.kind}${halt.mustLoad ? '!' : ''}`;
  useEffect(() => {
    if (question || authLost) reopen();
  }, [question, authLost, reopen]);

  if (dismissed) return null;

  if (halt?.kind === 'foreign') return <SaveConflict halt={halt} onDismiss={dismiss} />;

  if (halt) {
    const gone = halt.kind === 'slot-gone';
    return (
      <ConfirmDialog
        isOpen
        title={gone ? 'Этой игры больше нет' : 'Игра обновилась'}
        message={
          gone
            ? 'Игру, открытую в этой вкладке, удалили, или в браузере вошли под другим аккаунтом. Прогресс отсюда больше не сохраняется.'
            : 'Партию уже сохранила новая версия игры, а эта вкладка открыта в старой. Чтобы не испортить её, запись отсюда остановлена.\n\n' + unsavedText(lastSavedAt)
        }
        type="warning"
        confirmText="Обновить страницу"
        showCancel={false}
        onConfirm={reloadPage}
        onCancel={dismiss}
        onDismiss={dismiss}
      />
    );
  }

  return authLost ? <ReloginDialog email={email} onLater={dismiss} /> : null;
}
