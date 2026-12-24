import { useConfirmStore } from '../../features/confirmStore';
import { ConfirmDialog } from './ConfirmDialog';

/** Окно для `askConfirm` (features/confirmStore.ts). Монтируется один раз, в App. */
export function ConfirmHost() {
  const request = useConfirmStore((s) => s.request);
  const answer = useConfirmStore((s) => s.answer);
  if (!request) return null;
  return (
    <ConfirmDialog
      isOpen
      title={request.title}
      message={request.message}
      warning={request.warning}
      blocks={request.blocks}
      note={request.note}
      type={request.type}
      confirmText={request.confirmText}
      cancelText={request.cancelText}
      onConfirm={() => answer(true)}
      onCancel={() => answer(false)}
    />
  );
}
