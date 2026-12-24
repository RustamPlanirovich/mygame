import { useState, useEffect } from 'react';
import { useGameStore } from '../../features/gameStore';
import { Save, Trash2, Download, Plus, RefreshCw } from 'lucide-react';
import { Alert, EmptyState, Modal, SkeletonRows } from '../ui';
import { useConfirmDialog } from './ConfirmDialog';
import { SaveHistory } from './save/SaveHistory';
import { openSaveCopy } from '../../features/saveActions';
import { saveProblemText } from '../../features/savePolicy';
import { getSaveSession, isPartyOnScreen, useSaveSession } from '../../features/saveRevision';
import { notify } from '../../utils/notifications';

interface SaveInfo {
  id: number;
  name: string;
  save_type: 'manual' | 'auto';
  revision?: number;
  created_at: string;
  updated_at: string;
}

interface SaveManagerProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SaveManager = ({ isOpen, onClose }: SaveManagerProps) => {
  const [saves, setSaves] = useState<SaveInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [showNewSaveDialog, setShowNewSaveDialog] = useState(false);
  const [newSaveName, setNewSaveName] = useState('');
  const [error, setError] = useState('');
  
  const {
    confirm: showConfirm,
    DialogComponent: ConfirmDialogComponent,
    isConfirmOpen,
  } = useConfirmDialog();

  const getSavesList = useGameStore(state => state.getSavesList);
  const saveGameManual = useGameStore(state => state.saveGameManual);
  const deleteSave = useGameStore(state => state.deleteSave);
  const overwriteSave = useGameStore(state => state.overwriteSave);
  const session = useSaveSession();

  useEffect(() => {
    if (isOpen) {
      loadSaves();
    }
  }, [isOpen]);

  // Escape внутри окна: сначала закрывается форма «Новое сохранение», и только
  // потом — сам менеджер (этим уже занимается Modal). Перехват на window в фазе
  // capture не даёт нажатию дойти до слушателя Modal на document; тот же приём,
  // что в components/admin/AdminPlayerDetail.tsx. Пока открыт диалог
  // подтверждения, Escape принадлежит ему — он перехватывает нажатие сам.
  useEffect(() => {
    if (!isOpen || isConfirmOpen || !showNewSaveDialog) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      event.preventDefault();
      setShowNewSaveDialog(false);
      setNewSaveName('');
      setError('');
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, isConfirmOpen, showNewSaveDialog]);

  const loadSaves = async () => {
    setLoading(true);
    const result = await getSavesList();
    if (result.ok && result.saves) {
      setSaves(result.saves);
    }
    setLoading(false);
  };

  /*
   * Открыть копию — значит уйти из нынешней партии, а кнопка стоит в списке рядом с «Перезаписать»:
   * одно случайное касание переносило на месяц назад без единого слова (bigplan 71).
   */
  const handleLoadSave = async (save: SaveInfo) => {
    const copy = `«${save.name}» от ${formatDate(save.updated_at)}`;
    const agreed = await showConfirm({
      title: 'Открыть эту копию?',
      message: getSaveSession().loaded
        ? `Игра вернётся к копии ${copy}.\n\nНынешняя партия (зданий на карте: ${
            Object.keys(useGameStore.getState().grid.tiles).length
          }) сначала запишется и останется в «Прежних версиях».`
        : `Игра откроется с копии ${copy}.`,
      type: 'warning',
      confirmText: 'Открыть копию',
      cancelText: 'Остаться',
    });
    if (!agreed) return;

    setLoading(true);
    setError('');
    try {
      const result = await openSaveCopy(save.id, showConfirm);
      if (result.ok) {
        notify.success(`Открыта копия ${copy}`);
        onClose();
        // Не перезагружаем страницу - состояние уже применено через set()
      } else if (result.error !== 'CANCELLED') {
        setError(result.message ?? `Сохранение не открылось. ${saveProblemText(result.error)}`);
      }
    } catch (e) {
      console.error('💥 Исключение при загрузке:', e);
      setError('Сохранение не открылось. Обновите страницу и попробуйте ещё раз.');
    }
    setLoading(false);
  };

  const handleCreateSave = async () => {
    if (!newSaveName.trim()) {
      setError('Введите название сохранения');
      return;
    }

    setLoading(true);
    setError('');
    const result = await saveGameManual(newSaveName);
    if (result.ok) {
      setShowNewSaveDialog(false);
      setNewSaveName('');
      await loadSaves();
    } else {
      if (result.error === 'SAVE_NAME_EXISTS') {
        setError('Сохранение с таким именем уже существует');
      } else {
        setError(`Сохранение не создано. ${saveProblemText(result.error ?? 'NETWORK')}`);
      }
    }
    setLoading(false);
  };

  const handleDeleteSave = async (saveId: number) => {
    const confirmed = await showConfirm({
      title: 'Удаление сохранения',
      message: 'Вы уверены, что хотите удалить это сохранение?',
      type: 'warning',
      confirmText: 'Удалить',
      cancelText: 'Отмена',
    });
    if (!confirmed) {
      return;
    }

    setLoading(true);
    const result = await deleteSave(saveId);
    if (result.ok) {
      await loadSaves();
    } else {
      setError('Ошибка удаления сохранения');
    }
    setLoading(false);
  };

  const handleOverwriteSave = async (saveId: number, saveName: string, revision?: number) => {
    const confirmed = await showConfirm({
      title: 'Перезапись сохранения',
      message: `Вы уверены, что хотите перезаписать сохранение "${saveName}"? Текущий прогресс запишется вместо него; прежнее содержимое останется в «Прежних версиях».`,
      type: 'warning',
      confirmText: 'Перезаписать',
      cancelText: 'Отмена',
    });
    if (!confirmed) {
      return;
    }

    setLoading(true);
    setError('');
    const result = await overwriteSave(saveId, saveName, revision);
    if (result.ok) {
      await loadSaves();
      setError('');
    } else {
      setError(
        result.error === 'SAVE_OUTDATED'
          ? 'Это сохранение изменили в другом месте. Список обновлён — проверьте дату и повторите.'
          : `Сохранение не перезаписано. ${saveProblemText(result.error ?? 'NETWORK')}`,
      );
      if (result.error === 'SAVE_OUTDATED') await loadSaves();
    }
    setLoading(false);
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  /** Правка позже создания: у части строк отметка создания новее на доли секунды, и это не правка. */
  const isEdited = (save: SaveInfo) => Date.parse(save.updated_at) - Date.parse(save.created_at) >= 60_000;

  if (!isOpen) return null;

  const manualSaves = saves.filter(s => s.save_type === 'manual' && !isPartyOnScreen(session, s.id));
  /*
   * Партия на экране — отдельно и без «Загрузить» (bigplan 73): перед открытием игра дописывает в эту же строку последние
   * секунды, и кнопка возвращала ровно то, что уже перед глазами. Откат — «Прежние версии» под ней.
   */
  const current = saves.find(s => isPartyOnScreen(session, s.id));
  const autoSaves = saves.filter(s => s.save_type === 'auto' && s !== current);

  return (
    <>
    <Modal
      open
      onClose={onClose}
      title="Управление сохранениями"
      icon={<Save className="w-5 h-5" />}
      size="lg"
    >
        {/* Content */}
        <div className="p-4 space-y-4">
          {error && <Alert tone="danger"><span className="whitespace-pre-line">{error}</span></Alert>}

          {/* New Save Button */}
          <button
            onClick={() => setShowNewSaveDialog(true)}
            disabled={loading}
            className="w-full bg-cyan-600 hover:bg-cyan-700 disabled:bg-gray-600 text-white font-bold py-3 px-4 rounded flex items-center justify-center gap-2 transition-colors"
          >
            <Plus className="w-5 h-5" />
            Создать новое сохранение
          </button>

          {/* New Save Dialog */}
          {showNewSaveDialog && (
            <div className="bg-gray-800 border border-cyan-500/30 rounded p-4 space-y-3">
              <h3 className="text-cyan-400 font-bold">Новое сохранение</h3>
              <input
                type="text"
                value={newSaveName}
                onChange={(e) => setNewSaveName(e.target.value)}
                placeholder="Название сохранения"
                className="w-full bg-gray-900 border border-gray-700 rounded px-3 py-2 text-white focus:border-cyan-500 focus:outline-none"
                autoFocus
              />
              <div className="flex gap-2">
                <button
                  onClick={handleCreateSave}
                  disabled={loading}
                  className="flex-1 bg-cyan-600 hover:bg-cyan-700 disabled:bg-gray-600 text-white font-bold py-2 px-4 rounded"
                >
                  Создать
                </button>
                <button
                  onClick={() => {
                    setShowNewSaveDialog(false);
                    setNewSaveName('');
                    setError('');
                  }}
                  className="flex-1 bg-gray-700 hover:bg-gray-600 text-white font-bold py-2 px-4 rounded"
                >
                  Отмена
                </button>
              </div>
            </div>
          )}

          {/* Партия на экране */}
          {current && (
            <div className="space-y-2">
              <h3 className="text-lg font-bold text-cyan-400">Партия на экране</h3>
              <div className="bg-gray-800 border border-cyan-500/50 rounded p-3">
                <div className="text-sm text-gray-300">
                  Записывается сама. Последняя запись:{' '}
                  {formatDate(session.lastSavedAt === null ? current.updated_at : new Date(session.lastSavedAt).toISOString())}
                </div>
                <p className="mt-1 text-sm text-gray-400">
                  Вернуться назад: выберите версию в «Прежних версиях» — она появится копией в «Ваших сохранениях», и её
                  можно загрузить.
                </p>
                <SaveHistory saveId={current.id} onRestored={() => void loadSaves()} />
              </div>
            </div>
          )}

          {/* Manual Saves */}
          {manualSaves.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-lg font-bold text-cyan-400">Ваши сохранения</h3>
              {manualSaves.map(save => (
                <div
                  key={save.id}
                  className="bg-gray-800 border border-gray-700 rounded p-3 flex items-center justify-between hover:border-cyan-500/50 transition-colors"
                >
                  <div className="flex-1">
                    <div className="font-bold text-white">{save.name}</div>
                    <div className="text-sm text-gray-400">
                      Создано: {formatDate(save.created_at)}
                      {isEdited(save) && (
                        <> • Изменено: {formatDate(save.updated_at)}</>
                      )}
                    </div>
                    <SaveHistory saveId={save.id} onRestored={() => void loadSaves()} />
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => void handleLoadSave(save)}
                      disabled={loading}
                      className="bg-green-600 hover:bg-green-700 disabled:bg-gray-600 text-white p-2 rounded transition-colors"
                      title="Загрузить"
                      aria-label={`Загрузить сохранение «${save.name}»`}
                    >
                      <Download className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleOverwriteSave(save.id, save.name, save.revision)}
                      disabled={loading}
                      className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-600 text-white p-2 rounded transition-colors"
                      title="Перезаписать текущим прогрессом"
                      aria-label={`Перезаписать сохранение «${save.name}» текущим прогрессом`}
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDeleteSave(save.id)}
                      disabled={loading}
                      className="bg-red-600 hover:bg-red-700 disabled:bg-gray-600 text-white p-2 rounded transition-colors"
                      title="Удалить"
                      aria-label={`Удалить сохранение «${save.name}»`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Auto Saves */}
          {autoSaves.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-lg font-bold text-cyan-400">Прежние автосохранения</h3>
              {autoSaves.map(save => (
                <div
                  key={save.id}
                  className="bg-gray-800 border border-gray-700 rounded p-3 flex items-center justify-between hover:border-cyan-500/50 transition-colors opacity-75"
                >
                  <div className="flex-1">
                    <div className="font-bold text-gray-300">{save.name}</div>
                    <div className="text-sm text-gray-500">
                      {formatDate(save.created_at)}
                      {isEdited(save) && <> • Изменено: {formatDate(save.updated_at)}</>}
                    </div>
                    <SaveHistory saveId={save.id} onRestored={() => void loadSaves()} />
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => void handleLoadSave(save)}
                      disabled={loading}
                      className="bg-green-600 hover:bg-green-700 disabled:bg-gray-600 text-white p-2 rounded transition-colors"
                      title="Загрузить"
                      aria-label={`Загрузить автосохранение «${save.name}»`}
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {!loading && manualSaves.length === 0 && (
            <EmptyState title="Ручных копий ещё нет" hint="Партия записывается сама. Копия нужна, чтобы вернуться к этому моменту." icon={<Save className="w-6 h-6" />} />
          )}

          {loading && <SkeletonRows rows={3} />}
        </div>
    </Modal>
    {/* После <Modal>: подтверждение — вложенное окно, и его слой в стеке Modal
        назначается по порядку монтирования. Порядок в JSX держим тем же, чтобы слой
        оставался верным даже если оба окна смонтируются в одном коммите. */}
    <ConfirmDialogComponent />
    </>
  );
};
