/**
 * ОКНО «СОХРАНЕНИЯ» — одно на всё, что записано (bigplan 73).
 *
 * Копии, прежние версии, другие игры и файл лежали в трёх местах, и два из них назывались одинаково: вернуть партию на
 * час назад стоило семи нажатий, а «сохранить в файл» искали там, где его не было. Порядок здесь — по тому, зачем
 * приходят: что записано сейчас → вернуться назад → мои копии → другие игры → файл.
 *
 * Это только экран. Кто и когда имеет право записать строку, решают savePolicy, saveWriter и сервер
 * (docs/MULTIPLE_SAVES_SYSTEM.md); действия над партией — features/saveActions.ts.
 */
import { useCallback, useEffect, useState } from 'react';
import { FolderOpen, Plus, Save } from 'lucide-react';
import { useGameStore } from '../../features/gameStore';
import { currentParty } from '../../features/currentParty';
import {
  deleteGame,
  deleteManualCopies,
  exportSaveText,
  importSaveText,
  keepPartyAsCopy,
  keepProgressBeforeLeaving,
  leaveForAnotherGame,
  openSaveCopy,
  openSaveVersion,
} from '../../features/saveActions';
import { agoText, saveProblemText } from '../../features/savePolicy';
import { isPartyOnScreen, useSaveSession } from '../../features/saveRevision';
import { getPartySummary, getSlotSummary } from '../../features/saveSummary';
import { saveStop } from '../../features/saveStop';
import { restoreSaveVersion, type SaveVersion } from '../../features/saveTransport';
import { createGameSlot, getGameSlots, switchGameSlot, updateGameSlot, type GameSlot } from '../../utils/settingsApi';
import { notify } from '../../utils/notifications';
import { setSandboxHandoff } from '../../utils/sandboxHandoff';
import { SLOT_ERROR_TEXT, serverErrorText } from '../../core/i18n/serverError';
import { formatTime } from '../../core/math/format';
import { plural } from '../../core/i18n/plural';
import {
  FILE_RUN_NOTE,
  NO_VERSIONS_TEXT,
  copyName,
  gameTitle,
  newGameName,
  partyLine,
  saveFileName,
  versionCopyName,
  whenText,
  type PartySummary,
} from '../../core/i18n/saveTexts';
import { Alert, Modal, Segmented, SkeletonRows } from '../ui';
import { useNowTicker } from '../../hooks/useNowTicker';
import { useConfirmDialog } from './ConfirmDialog';
import { SaveRow, SaveSection } from './save/SaveRow';
import { SaveVersions } from './save/SaveVersions';
import { useSaveGuard } from './save/saveGuardStore';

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

/** Открытая форма: Escape закрывает сначала её, а не всё окно. */
type Form = { kind: 'copy' } | { kind: 'game' } | { kind: 'rename'; slotId: number } | null;

type Summaries = { games: Record<number, PartySummary>; copies: Record<number, PartySummary> };

/** С чего начать новую игру. Песочница раньше стоила забега: войти в неё можно было только престижем (bigplan 77). */
const GAME_KINDS = [
  { id: 'normal' as const, label: 'Обычная', note: 'Начнётся с первой главы, а нынешняя партия останется в этом списке.' },
  {
    id: 'sandbox' as const,
    label: 'Песочница',
    note: 'Стройка почти бесплатна, врагов нет; QP, шаги главы и достижения не засчитываются.',
  },
];

/** Поле имени с кнопками. Одно на новую копию, новую игру и переименование. */
function NameRow({
  initial,
  label,
  submit,
  busy,
  onSubmit,
  onCancel,
}: {
  initial: string;
  label: string;
  submit: string;
  busy: boolean;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial);
  return (
    <form
      className="mt-1 flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onSubmit(name.trim());
      }}
    >
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onFocus={(e) => e.target.select()}
        autoFocus
        maxLength={80}
        aria-label={label}
        placeholder={label}
        className="hud-touch min-w-0 flex-1 basis-48 px-3 py-1.5 text-sm"
      />
      <button type="submit" className="btn btn-primary hud-touch" disabled={busy || !name.trim()}>
        {submit}
      </button>
      <button type="button" className="btn hud-touch" onClick={onCancel}>
        Отмена
      </button>
    </form>
  );
}

export const SaveManager = ({ isOpen, onClose }: SaveManagerProps) => {
  const [saves, setSaves] = useState<SaveInfo[] | null>(null);
  const [slots, setSlots] = useState<GameSlot[] | null>(null);
  const [currentSlotId, setCurrentSlotId] = useState<number | null>(null);
  const [summaries, setSummaries] = useState<Summaries>({ games: {}, copies: {} });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [form, setForm] = useState<Form>(null);
  /** Копия, у которой раскрыты прежние версии. */
  const [versionsOf, setVersionsOf] = useState<number | null>(null);
  const daily = useGameStore((s) => s.daily.day !== null);
  /** Растёт с каждым перечитыванием списков: вместе с ними перечитываются и версии. */
  const [revision, setRevision] = useState(0);
  const now = useNowTicker(1000);

  const { confirm, DialogComponent: ConfirmDialogComponent, isConfirmOpen } = useConfirmDialog();
  const session = useSaveSession();
  const askAgain = useSaveGuard((s) => s.reopen);
  const [gameKind, setGameKind] = useState<'normal' | 'sandbox'>('normal');
  const party = currentParty();
  const stop = saveStop(session, now);

  const getSavesList = useGameStore((state) => state.getSavesList);
  const saveGame = useGameStore((state) => state.saveGame);
  const saveGameManual = useGameStore((state) => state.saveGameManual);
  const deleteSave = useGameStore((state) => state.deleteSave);
  const overwriteSave = useGameStore((state) => state.overwriteSave);

  const { slotId } = session;
  const load = useCallback(async () => {
    const asked = getGameSlots();
    // «Сейчас» — игра этой вкладки. Сервер помнит последнюю открытую, а её могли открыть рядом. База не открылась —
    // своего слота у вкладки ещё нет, но копии той игры целы, и доставать их надо именно сейчас (bigplan 77).
    const mine = slotId ?? (await asked).currentSlotId ?? null;
    const [list, games] = await Promise.all([mine === null ? null : getSavesList(mine), asked]);
    setSaves(list?.ok && list.saves ? list.saves : []);
    setCurrentSlotId(mine);
    setSlots(games.ok && games.slots ? games.slots : []);
    setRevision((n) => n + 1);
    if (list && !list.ok) setError(`Список копий не загрузился. ${saveProblemText(list.error ?? 'NETWORK')}`);
    if (!games.ok) setError(serverErrorText(games, 'Не удалось загрузить список игр', SLOT_ERROR_TEXT));
    if (mine !== null) setSummaries(await getSlotSummary(mine));
  }, [getSavesList, slotId]);

  useEffect(() => {
    if (isOpen) void load();
  }, [isOpen, load]);

  // Перехват на window в фазе capture не даёт нажатию дойти до слушателя Modal на document; тот же приём, что в
  // components/admin/AdminPlayerDetail.tsx. Пока открыт вопрос, Escape принадлежит ему.
  useEffect(() => {
    if (!isOpen || isConfirmOpen || form === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      event.preventDefault();
      setForm(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, isConfirmOpen, form]);

  /** Одно действие за раз: вторая кнопка, нажатая до ответа сервера, работала бы с уже устаревшим списком. */
  const act = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setDone('');
    try {
      await work();
    } catch (e) {
      console.error('[saves] действие не выполнено:', e);
      setError('Не получилось. Обновите страницу и попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  };

  // ---------- Сейчас ----------

  const saveNow = () =>
    act(async () => {
      const result = await saveGame();
      if (result.ok) setDone('Партия записана.');
      else setError(saveProblemText(result.error));
    });

  // ---------- Открыть копию или версию ----------

  /** Уйти из нынешней партии — всегда вопрос: одно касание переносило на месяц назад без единого слова (bigplan 71). */
  const askOpen = (what: string) =>
    confirm({
      title: 'Открыть эту партию?',
      message: session.loaded
        ? `Игра вернётся к партии: ${what}.\n\nНынешняя (${partyLine(party)}) ${
            stop
              ? 'отсюда не записывается, поэтому сначала ляжет копией — в «Мои копии».'
              : 'сначала запишется и останется в этом же окне, в «Вернуться назад».'
          }`
        : `Игра откроется с партии: ${what}.`,
      type: 'warning',
      confirmText: 'Открыть',
      cancelText: session.loaded ? 'Остаться' : 'Отмена',
    });

  type Opened = Awaited<ReturnType<typeof openSaveVersion>>;
  const showOpened = (result: Opened, what: string) => {
    if (result.ok) {
      // Перезагрузки страницы нет: состояние уже применено.
      notify.success(`Открыта партия: ${what}`);
      if (result.partyKeptAs) notify.info(`Прежняя партия — в «Моих копиях»: «${result.partyKeptAs}»`);
      onClose();
      return;
    }
    if (result.error === 'SAVE_ON_SCREEN') setError('Это и есть партия на экране. Выберите версию в «Вернуться назад».');
    else if (result.error !== 'CANCELLED') setError(result.message ?? `Партия не открылась. ${saveProblemText(result.error)}`);
    if (result.keptAs) {
      setDone(`Версия осталась в «Моих копиях»: «${result.keptAs}».`);
      void load();
    }
  };

  const openSave = (save: SaveInfo, what: string) =>
    act(async () => {
      if (await askOpen(what)) showOpened(await openSaveCopy(save.id, confirm), what);
    });

  const openVersion = (version: SaveVersion, what: string) =>
    act(async () => {
      if (await askOpen(what)) showOpened(await openSaveVersion(version, confirm), what);
    });

  const keepVersion = (version: SaveVersion) =>
    act(async () => {
      const copy = await restoreSaveVersion(version.id, versionCopyName(version.savedAt));
      if (copy.ok) setDone(`Добавлено в «Мои копии»: «${copy.name}».`);
      else setError(saveProblemText(copy.error));
      await load();
    });

  // ---------- Партия, которую ведёт другая вкладка ----------

  const keepHere = () =>
    act(async () => {
      const copy = await keepPartyAsCopy();
      if (copy.ok) setDone(`Партия этой вкладки — в «Моих копиях»: «${copy.name}».`);
      else setError(`Копия не создана. ${saveProblemText(copy.error)}`);
      await load();
    });

  // ---------- Копии ----------

  const createCopy = (name: string) =>
    act(async () => {
      const result = await saveGameManual(name);
      if (!result.ok) {
        setError(result.error === 'SAVE_NAME_EXISTS' ? 'Копия с таким названием уже есть.' : `Копия не создана. ${saveProblemText(result.error ?? 'NETWORK')}`);
        return;
      }
      setForm(null);
      setDone(`Копия «${name}» создана.`);
      await load();
    });

  const overwriteCopy = (save: SaveInfo) =>
    act(async () => {
      const agreed = await confirm({
        title: 'Записать сюда нынешнюю партию?',
        message: `В копии «${save.name}» будет то, что сейчас на экране. Прежнее её содержимое останется в «Прежних версиях» этой копии.`,
        type: 'warning',
        confirmText: 'Записать',
        cancelText: 'Отмена',
      });
      if (!agreed) return;
      const result = await overwriteSave(save.id, save.name, save.revision);
      if (result.ok) setDone(`Копия «${save.name}» обновлена.`);
      else {
        setError(
          result.error === 'SAVE_OUTDATED'
            ? 'Эту копию изменили в другом месте. Список обновлён — проверьте дату и повторите.'
            : `Копия не записана. ${saveProblemText(result.error ?? 'NETWORK')}`,
        );
      }
      await load();
    });

  const deleteCopy = (save: SaveInfo) =>
    act(async () => {
      const agreed = await confirm({
        title: 'Удалить копию?',
        message: `Копия «${save.name}» удалится вместе со своими прежними версиями. Вернуть её нельзя. Партия на экране не изменится.`,
        type: 'alert',
        confirmText: 'Удалить',
        cancelText: 'Отмена',
      });
      if (!agreed) return;
      const result = await deleteSave(save.id);
      if (!result.ok) setError(`Копия не удалена. ${saveProblemText(result.error ?? 'NETWORK')}`);
      await load();
    });

  const deleteAllCopies = (count: number) =>
    act(async () => {
      const agreed = await confirm({
        title: `Удалить все копии (${count})?`,
        message: 'Удалятся все копии этой игры вместе с их прежними версиями. Вернуть их нельзя. Сама партия и «Вернуться назад» останутся.',
        type: 'alert',
        confirmText: 'Удалить все',
        cancelText: 'Отмена',
      });
      if (!agreed) return;
      const result = await deleteManualCopies();
      const deleted = `Удалено ${result.deleted} ${plural(result.deleted, 'копия', 'копии', 'копий')}.`;
      if (result.ok) setDone(deleted);
      else setError(`${saveProblemText(result.error ?? 'NETWORK')} ${deleted}`);
      await load();
    });

  // ---------- Игры ----------

  const createGame = (name: string) =>
    act(async () => {
      // Новая игра сразу становится текущей — нынешнюю записываем до этого, а не теряем (п. 22 аудита).
      if (!(await keepProgressBeforeLeaving(confirm))) return;
      const result = await createGameSlot(name);
      if (result.ok && result.slot) {
        if (gameKind === 'sandbox') setSandboxHandoff(result.slot.id);
        leaveForAnotherGame();
      } else setError(serverErrorText(result, 'Игра не создана', SLOT_ERROR_TEXT));
    });

  const switchGame = (slot: GameSlot) =>
    act(async () => {
      const agreed = await confirm({
        title: `Перейти в игру «${gameTitle(slot.name)}»?`,
        message: session.loaded && !stop
          ? 'Нынешняя партия запишется — к ней можно вернуться из этого же окна.'
          : 'Эта игра останется в списке — к ней можно вернуться из этого же окна.',
        type: 'warning',
        confirmText: 'Перейти',
        cancelText: session.loaded ? 'Остаться' : 'Отмена',
      });
      if (!agreed || !(await keepProgressBeforeLeaving(confirm))) return;
      const result = await switchGameSlot(slot.id);
      if (result.ok) leaveForAnotherGame();
      else setError(serverErrorText(result, 'Не удалось открыть игру', SLOT_ERROR_TEXT));
    });

  const renameGame = (id: number, name: string) =>
    act(async () => {
      const result = await updateGameSlot(id, name);
      if (!result.ok) {
        setError(serverErrorText(result, 'Название не изменено', SLOT_ERROR_TEXT));
        return;
      }
      setForm(null);
      await load();
    });

  const removeGame = (slot: GameSlot) =>
    act(async () => {
      const agreed = await confirm({
        title: `Удалить игру «${gameTitle(slot.name)}»?`,
        message:
          'Партия, все её копии и прежние версии исчезнут навсегда.' +
          (slot.id === currentSlotId ? '\n\nВы сейчас играете в неё: откроется другая ваша игра, а если других нет, начнётся новая.' : ''),
        type: 'alert',
        confirmText: 'Удалить игру',
        cancelText: 'Отмена',
      });
      if (!agreed) return;
      // Удалили игру этой вкладки — страница перезагрузится в ту, на которую переключил сервер.
      const result = await deleteGame(slot.id);
      if (!result.ok) setError(serverErrorText(result, 'Игра не удалена', SLOT_ERROR_TEXT));
      await load();
    });

  const slot = slots?.find((s) => s.id === currentSlotId);

  // ---------- Файл ----------

  const toFile = () => {
    setError('');
    const save = exportSaveText();
    if (!save) {
      setError('База ещё не загружена — сохранять в файл нечего.');
      return;
    }
    const url = URL.createObjectURL(new Blob([save], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = saveFileName(slot ? gameTitle(slot.name) : 'партия', party.chapter ?? 1, Date.now());
    link.click();
    URL.revokeObjectURL(url);
    setDone(`Файл «${link.download}» — в загрузках браузера.`);
  };

  const fromFile = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) void act(() => importFile(file));
    };
    input.click();
  };

  const importFile = async (file: File) => {
    const imported = await importSaveText(await file.text(), currentSlotId);
    if (!imported.ok) {
      setError(`Файл не прочитан. ${saveProblemText(imported.error)}`);
      return;
    }
    await load();
    // Тот ли это файл, видно только по партии внутри: имена у них похожи, а открывают их через месяц.
    const what = partyLine(await getPartySummary(imported.saveId), { full: true });
    const notes = [
      `${what ? `${what}.\n` : ''}Лежит в «Моих копиях»: «${imported.name}».`,
      imported.fromOther && FILE_RUN_NOTE,
      daily && 'Сейчас открыта «Карта дня»: с партией из файла её забег закончится, и результат не засчитается.',
      session.loaded && `Нынешняя партия ${stop ? 'ляжет в «Мои копии»' : 'запишется и останется в «Вернуться назад»'}.`,
    ];
    const open = await confirm({
      title: 'Открыть партию из файла?',
      message: notes.filter(Boolean).join('\n\n'),
      type: 'warning',
      confirmText: 'Открыть',
      cancelText: 'Позже',
    });
    if (open) showOpened(await openSaveCopy(imported.saveId, confirm, 'партии из файла'), what || 'из файла');
    else setDone(`Добавлено в «Мои копии»: «${imported.name}».`);
  };

  if (!isOpen) return null;

  const otherGames = slots?.filter((s) => s.id !== currentSlotId) ?? [];
  const copies = saves?.filter((s) => s.save_type === 'manual') ?? [];
  /*
   * Рабочую строку «открыть» нельзя (isPartyOnScreen): перед открытием игра дописывает в неё последние секунды, и
   * кнопка вернула бы ровно то, что уже перед глазами. Остальные автосохранения — база не открылась или строку держит
   * другая вкладка — это путь назад, и открыть их есть смысл.
   */
  const working = saves?.find((s) => isPartyOnScreen(session, s.id));
  const autoSaves = saves?.filter((s) => s.save_type === 'auto' && s !== working) ?? [];
  const historyOf = working ?? autoSaves[0];

  const savedText =
    session.lastSavedAt === null ? 'ещё не записана' : `записана ${agoText(now - session.lastSavedAt)}`;

  const gameMenu = (game: GameSlot) => (close: () => void) => (
    <>
      <button
        type="button"
        className="btn hud-touch"
        disabled={busy}
        onClick={() => {
          close();
          setForm({ kind: 'rename', slotId: game.id });
        }}
      >
        Переименовать
      </button>
      <button
        type="button"
        className="btn btn-danger hud-touch"
        disabled={busy}
        onClick={() => {
          close();
          void removeGame(game);
        }}
      >
        Удалить игру
      </button>
      <span className="text-xs text-content-muted">
        Начата {whenText(game.created_at, now)}
        {game.play_time_seconds >= 60 && ` · наиграно ${formatTime(game.play_time_seconds)}`}
      </span>
    </>
  );

  const renameForm = (game: GameSlot) =>
    form?.kind === 'rename' &&
    form.slotId === game.id && (
      <NameRow
        initial={game.name}
        label="Название игры"
        submit="Переименовать"
        busy={busy}
        onSubmit={(name) => void renameGame(game.id, name)}
        onCancel={() => setForm(null)}
      />
    );

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title="Сохранения"
        icon={<Save className="h-5 w-5" />}
        size="lg"
        footer={
          <p className="text-center text-xs text-content-muted">Сейф биржи, гильдия и чат — общие для всех игр.</p>
        }
      >
        {/* Липкая: ответ на кнопку внизу списка иначе появлялся бы выше края экрана. */}
        {(error || done) && (
          <div className="sticky top-0 z-10 bg-surface-1 p-2">
            <Alert tone={error ? 'danger' : 'accent'} onDismiss={() => (setError(''), setDone(''))}>
              <span className="whitespace-pre-line">{[error, done].filter(Boolean).join('\n')}</span>
            </Alert>
          </div>
        )}

        {session.loaded ? (
          <SaveSection title="Сейчас">
            <SaveRow
              title={slot ? gameTitle(slot.name) : 'Эта партия'}
              meta={
                <>
                  {partyLine(party)}
                  {!stop && (
                    <span className={session.failingSince === null ? '' : 'text-warning'}>
                      {' '}· {session.saving ? 'записывается…' : savedText}
                    </span>
                  )}
                </>
              }
              action={
                !stop && (
                  <button type="button" className="btn btn-primary hud-touch shrink-0" disabled={busy} onClick={() => void saveNow()}>
                    Сохранить
                  </button>
                )
              }
              more={slot && gameMenu(slot)}
            >
              {slot && renameForm(slot)}
              {stop ? (
                <div className="mt-2 space-y-2 border-t border-edge pt-2">
                  <p className="text-xs text-warning">{stop.text}</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn btn-primary hud-touch" onClick={askAgain}>
                      {stop.action}
                    </button>
                    {session.halt?.kind === 'foreign' && (
                      <button type="button" className="btn hud-touch" disabled={busy} onClick={() => void keepHere()}>
                        Отложить копией
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                session.failingSince !== null && (
                  <p className="mt-1 text-xs text-warning">{saveProblemText(session.lastError ?? 'NETWORK')}</p>
                )
              )}
            </SaveRow>
            {session.fileRun && <p className="text-xs text-warning">{FILE_RUN_NOTE}</p>}
            {!stop && (
              <p className="text-xs text-content-muted">
                Записывается сама каждые 30 секунд и хранится на сервере: продолжить можно с любого устройства.
              </p>
            )}
          </SaveSection>
        ) : (
          <SaveSection title="Сейчас">
            <p className="text-sm text-warning">
              {slot ? `«${gameTitle(slot.name)}» не открылась.` : 'База не открылась.'} Откройте одну из записанных партий или другую
              игру.
            </p>
          </SaveSection>
        )}

        {currentSlotId !== null && (
          <SaveSection title="Вернуться назад">
            {saves === null && <SkeletonRows rows={2} />}
            {autoSaves.map((save) => {
              const when = whenText(save.updated_at, now);
              return (
                <SaveRow
                  key={save.id}
                  title={when}
                  meta="последняя запись этой игры"
                  action={
                    <button type="button" className="btn hud-touch shrink-0" disabled={busy} onClick={() => void openSave(save, when)}>
                      Открыть
                    </button>
                  }
                />
              );
            })}
            {historyOf ? (
              <SaveVersions
                key={historyOf.id}
                saveId={historyOf.id}
                revision={revision}
                now={now}
                busy={busy}
                onOpen={(version, label) => void openVersion(version, label)}
                onKeep={(version) => void keepVersion(version)}
              />
            ) : (
              saves !== null && <p className="text-xs text-content-muted">{NO_VERSIONS_TEXT}</p>
            )}
          </SaveSection>
        )}

        {currentSlotId !== null && (
          <SaveSection
            title="Мои копии"
            more={
              copies.length > 1
                ? (close) => (
                    <button
                      type="button"
                      className="btn btn-danger hud-touch"
                      disabled={busy}
                      onClick={() => {
                        close();
                        void deleteAllCopies(copies.length);
                      }}
                    >
                      Удалить все копии ({copies.length})
                    </button>
                  )
                : undefined
            }
            action={
              session.loaded && form?.kind !== 'copy' && (
                <button type="button" className="btn hud-touch" disabled={busy} onClick={() => setForm({ kind: 'copy' })}>
                  <Plus size={14} /> Создать копию
                </button>
              )
            }
          >
            {form?.kind === 'copy' && (
              <NameRow
                initial={copyName(party.chapter ?? 1, now)}
                label="Название копии"
                submit="Создать"
                busy={busy}
                onSubmit={(name) => void createCopy(name)}
                onCancel={() => setForm(null)}
              />
            )}
            {saves === null && <SkeletonRows rows={2} />}
            {saves !== null && copies.length === 0 && (
              <p className="text-xs text-content-muted">
                Копий нет. Копия — это закладка: партия идёт дальше, а к ней можно вернуться и через месяц.
              </p>
            )}
            {copies.map((save) => {
              const line = [whenText(save.updated_at, now), partyLine(summaries.copies[save.id])].filter(Boolean).join(' · ');
              return (
                <SaveRow
                  key={save.id}
                  title={save.name}
                  meta={line}
                  action={
                    <button
                      type="button"
                      className="btn hud-touch shrink-0"
                      disabled={busy}
                      aria-label={`Открыть копию «${save.name}»`}
                      onClick={() => void openSave(save, `«${save.name}» · ${line}`)}
                    >
                      Открыть
                    </button>
                  }
                  more={(close) => (
                    <>
                      {session.loaded && (
                        <button
                          type="button"
                          className="btn hud-touch"
                          disabled={busy}
                          onClick={() => {
                            close();
                            void overwriteCopy(save);
                          }}
                        >
                          Записать сюда нынешнюю партию
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn hud-touch"
                        aria-expanded={versionsOf === save.id}
                        onClick={() => {
                          close();
                          setVersionsOf(versionsOf === save.id ? null : save.id);
                        }}
                      >
                        {versionsOf === save.id ? 'Скрыть прежние версии' : 'Прежние версии'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger hud-touch"
                        disabled={busy}
                        onClick={() => {
                          close();
                          void deleteCopy(save);
                        }}
                      >
                        Удалить копию
                      </button>
                    </>
                  )}
                >
                  {versionsOf === save.id && (
                    <div className="mt-2 border-t border-edge pt-2">
                      <SaveVersions
                        saveId={save.id}
                        revision={revision}
                        now={now}
                        busy={busy}
                        onOpen={(version, label) => void openVersion(version, label)}
                        onKeep={(version) => void keepVersion(version)}
                      />
                    </div>
                  )}
                </SaveRow>
              );
            })}
          </SaveSection>
        )}

        <SaveSection
          title="Другие игры"
          action={
            form?.kind !== 'game' && (
              <button type="button" className="btn hud-touch" disabled={busy} onClick={() => setForm({ kind: 'game' })}>
                <Plus size={14} /> Новая игра
              </button>
            )
          }
        >
          {form?.kind === 'game' && (
            <>
              <Segmented items={GAME_KINDS} value={gameKind} onChange={setGameKind} label="Какая игра" />
              <NameRow
                initial={newGameName((slots ?? []).map((s) => s.name))}
                label="Название новой игры"
                submit="Начать"
                busy={busy}
                onSubmit={(name) => void createGame(name)}
                onCancel={() => setForm(null)}
              />
              <p className="text-xs text-content-muted">{GAME_KINDS.find((kind) => kind.id === gameKind)?.note}</p>
            </>
          )}
          {slots === null && <SkeletonRows rows={2} />}
          {slots !== null && otherGames.length === 0 && form?.kind !== 'game' && (
            <p className="text-xs text-content-muted">Других игр нет. Новая начинается с первой главы, а эта никуда не денется.</p>
          )}
          {otherGames.map((game) => (
            <SaveRow
              key={game.id}
              title={gameTitle(game.name)}
              meta={
                <>
                  {[
                    partyLine(summaries.games[game.id], { money: false }),
                    game.last_played_at && `играли ${whenText(game.last_played_at, now)}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  {game.description && <span className="block break-words">{game.description}</span>}
                </>
              }
              action={
                <button
                  type="button"
                  className="btn hud-touch shrink-0"
                  disabled={busy}
                  aria-label={`Перейти в игру «${gameTitle(game.name)}»`}
                  onClick={() => void switchGame(game)}
                >
                  Перейти
                </button>
              }
              more={gameMenu(game)}
            >
              {renameForm(game)}
            </SaveRow>
          ))}
        </SaveSection>

        <SaveSection title="Файл">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn hud-touch" disabled={busy || !session.loaded} onClick={toFile}>
              <Save size={14} /> Сохранить в файл
            </button>
            <button type="button" className="btn hud-touch" disabled={busy} onClick={fromFile}>
              <FolderOpen size={14} /> Открыть из файла
            </button>
          </div>
          <p className="text-xs text-content-muted">Файл — запасная копия этой партии на вашем устройстве.</p>
        </SaveSection>
      </Modal>
      {/* После <Modal>: подтверждение — вложенное окно, и его слой в стеке Modal назначается по порядку монтирования. */}
      <ConfirmDialogComponent />
    </>
  );
};
