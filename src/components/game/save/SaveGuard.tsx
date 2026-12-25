/**
 * ВОПРОСЫ О СОХРАНЕНИИ, которые не решить за игрока (аудит 12.2026, п. 11, 20, 120).
 *
 * Партию продолжили в другой вкладке или на телефоне, удалили, обновили игру, истёк вход. Раньше
 * каждый случай решался молча и не в пользу игрока: вкладка писала поверх чужого, перезагружала
 * своё или играла дальше, ничего не сохраняя.
 */
import { useEffect } from 'react';
import { ConfirmDialog } from '../ConfirmDialog';
import { loadOtherVersion, playHere } from '../../../features/saveActions';
import { agoText } from '../../../features/savePolicy';
import { closeSaveSession, useSaveSession } from '../../../features/saveRevision';
import { ReloginDialog } from './ReloginDialog';
import { useSaveGuard } from './saveGuardStore';

const reloadPage = () => {
  closeSaveSession();
  window.location.reload();
};

const whenText = (iso: string | null): string => {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return '';
  return ` в ${at.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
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

  // «Не сейчас» относится к одному вопросу: следующий должен показаться сам.
  useEffect(() => {
    if (halt || authLost) reopen();
  }, [halt, authLost, reopen]);

  if (dismissed) return null;

  if (halt?.kind === 'foreign') {
    return (
      <ConfirmDialog
        isOpen
        title="Партию продолжили в другом месте"
        message={
          `Сохранение изменили${whenText(halt.updatedAt)}: в другой вкладке, на другом устройстве или через поддержку. ` +
          'Эта вкладка пока ничего не записывает.\n\n' +
          '«Загрузить ту» — открыть изменённую партию. Сделанное здесь после последнего сохранения пропадёт.\n' +
          (halt.mustLoad
            ? 'Там провели операцию с сейфом биржи, поэтому продолжить можно только ту партию: здесь эти ресурсы посчитались бы дважды или пропали.'
            : '«Играть здесь» — оставить то, что на этом экране. Та версия останется в истории сохранений.')
        }
        type="warning"
        confirmText="Загрузить ту"
        showCancel={!halt.mustLoad}
        cancelText="Играть здесь"
        onConfirm={() => void loadOtherVersion()}
        onCancel={() => {
          // Ответ дан — окно убираем сразу, не дожидаясь сервера: второй клик записал бы ещё раз.
          dismiss();
          void playHere();
        }}
        onDismiss={dismiss}
      />
    );
  }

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
