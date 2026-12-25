/**
 * Карточка игрока — выдвижная панель внутри модального окна админки.
 *
 * Почему панель, а не второе модальное окно: Modal слушает Escape на document,
 * и два вложенных окна закрылись бы одним нажатием. Здесь Escape перехватывает
 * useEscape: сначала закрывается форма, потом сама карточка.
 *
 * Права: сервер остаётся единственным авторитетом. UI лишь скрывает то, что
 * модератору всё равно запрещено (PATCH, пароль, выдача, отмена ордеров, удаление).
 *
 * Собственный аккаунт (viewerId === player.id) помечен отдельно. Бан, удаление и
 * смену своей роли сервер запрещает сам, но «выйти со всех устройств» и «сменить
 * пароль» на себе он выполняет — вместе с текущим токеном оператора. Поэтому эти
 * две формы в режиме «это вы» предупреждают об этом прямо и требуют повторного
 * подтверждения: ошибочный пароль здесь означает потерю доступа к админке.
 */

import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Coins,
  Gavel,
  History,
  KeyRound,
  ListOrdered,
  LogOut,
  MessageCircle,
  Radio,
  RefreshCw,
  Save,
  Shield,
  ShieldAlert,
  ShoppingCart,
  StickyNote,
  Trash2,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { Alert, Badge, EmptyState, Field, Fold, SkeletonRows, Stat } from '../ui';
import { useAdminActions, useAdminStore } from '../../features/adminStore';
import { PASSWORD_MIN_LENGTH } from '../../core/auth/passwordPolicy';
import type { AdminRole, P2PLoanRow } from '../../utils/adminApi';
import { useContactStore } from '../../features/contactStore';
import { setAdminTab } from '../../features/adminWindow';
import { resourceLabel } from '../../core/i18n/label';
import { gameTitle } from '../../core/i18n/saveTexts';
import {
  actionLabel,
  formatAbsolute,
  formatAmount,
  formatDuration,
  formatFull,
  formatInt,
  formatPercent,
  formatRate,
  guildRoleLabel,
  loanStatusLabel,
  orderStatusLabel,
  riskLabel,
  roleLabel,
  shortId,
} from '../../utils/adminFormat';
import { BanBadge, JsonBlock, KeyValue, Num, OnlineDot, RoleBadge, Section, When } from './parts';
import { IconText } from '../ui/icons';
import { AuditDetails } from './AuditDetails';
import { GrantForm } from './player/GrantForm';
import { SavesSection } from './player/SavesSection';
import { useEscape } from './useEscape';

type FormKind =
  | 'ban'
  | 'unban'
  | 'logout'
  | 'name'
  | 'password'
  | 'reset-link'
  | 'grant'
  | 'cancel-orders'
  | 'role'
  | 'note'
  | 'delete';

const BAN_PRESETS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '1', label: '1 сутки' },
  { value: '3', label: '3 суток' },
  { value: '7', label: '7 суток' },
  { value: '30', label: '30 суток' },
  { value: '365', label: '1 год' },
  { value: '', label: 'Навсегда' },
];

/** Что даёт роль: назначая модератора, администратор не знал, что тот увидит и что сможет. */
const ROLE_POWERS: Record<AdminRole, string> = {
  player: 'Обычный игрок: админки не видит.',
  moderator:
    'Видит админку, почты и «Связь», отвечает игрокам, удаляет сообщения в чате, блокирует, сбрасывает имена и завершает входы. ' +
    'Выдавать ресурсы, менять пароли и править игру не может.',
  admin: 'Может всё: выдавать ресурсы, менять пароли и роли, удалять счета, править игру для всех.',
};

/** Строка таблицы кредитов: сторона зависит от того, кредитор игрок или заёмщик. */
function LoanRows({ loans, side }: { loans: P2PLoanRow[]; side: 'lender' | 'borrower' }) {
  return (
    <div className="overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">{side === 'lender' ? 'Заёмщик' : 'Кредитор'}</th>
            <th scope="col" className="text-right">
              Тело
            </th>
            <th scope="col" className="text-right">
              Остаток
            </th>
            <th scope="col" className="text-right">
              Ставка
            </th>
            <th scope="col">Статус</th>
            <th scope="col">Срок</th>
          </tr>
        </thead>
        <tbody>
          {loans.map((loan) => {
            const counterparty =
              side === 'lender'
                ? (loan.borrower_email ?? `#${loan.borrower_id ?? '—'}`)
                : (loan.lender_email ?? `#${loan.lender_id ?? '—'}`);
            const overdue = (loan.days_overdue ?? 0) > 0;
            return (
              <tr key={loan.id}>
                <td className="max-w-[12rem] truncate" title={counterparty}>
                  {counterparty}
                </td>
                <td className="text-right">
                  <Num title={loan.principal}>{formatAmount(loan.principal)}</Num>
                </td>
                <td className="text-right">
                  <Num title={loan.remaining_balance}>{formatAmount(loan.remaining_balance)}</Num>
                </td>
                <td className="text-right">
                  <Num>{formatRate(loan.interest_rate)}</Num>
                </td>
                <td>
                  <Badge
                    tone={
                      loan.status === 'defaulted'
                        ? 'danger'
                        : loan.status === 'paid'
                          ? 'accent'
                          : overdue
                            ? 'warning'
                            : 'info'
                    }
                  >
                    {loanStatusLabel(loan.status)}
                    {overdue ? ` · +${loan.days_overdue} дн` : ''}
                  </Badge>
                </td>
                <td>
                  <When value={loan.due_date} />
                  <span className="block text-3xs text-content-faint">
                    {formatInt(loan.term_days)} дн
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function AdminPlayerDetail({
  viewerRole,
  viewerId = null,
}: {
  viewerRole: AdminRole;
  /** id вошедшего оператора: по нему карточка узнаёт собственный аккаунт. */
  viewerId?: number | null;
}) {
  const playerId = useAdminStore((s) => s.selectedPlayerId);
  const detail = useAdminStore((s) => s.detail);
  const meta = useAdminStore((s) => s.detailMeta);
  const action = useAdminStore((s) => s.action);
  const actions = useAdminActions();

  const isAdmin = viewerRole === 'admin';

  const panelRef = useRef<HTMLElement>(null);
  const [form, setForm] = useState<FormKind | null>(null);

  // Ссылка сброса пароля (bigplan 55): показывается один раз, сразу после выдачи.
  const [resetLink, setResetLink] = useState<{ link: string; expiresAt: string } | null>(null);
  const [resetLinkCopied, setResetLinkCopied] = useState(false);

  // Форма бана
  const [banDays, setBanDays] = useState('7');
  const [banReason, setBanReason] = useState('');
  // Смена пароля
  const [newPassword, setNewPassword] = useState('');
  // Смена пароля себе: повтор пароля и подтверждение своего e-mail
  const [newPasswordRepeat, setNewPasswordRepeat] = useState('');
  const [selfConfirmEmail, setSelfConfirmEmail] = useState('');
  // Роль и заметка
  const [roleValue, setRoleValue] = useState<AdminRole>('player');
  const [noteValue, setNoteValue] = useState('');
  // Удаление
  const [confirmEmail, setConfirmEmail] = useState('');
  const player = detail?.player ?? null;

  /** Открыта карточка самого оператора: часть действий ударит по его же сессии. */
  const isSelf = player !== null && viewerId !== null && player.id === viewerId;

  // Синхронизируем поля форм с загруженным игроком (без перетирания того, что уже набрано).
  useEffect(() => {
    if (!player) return;
    setRoleValue(player.role);
    setNoteValue(player.notes ?? '');
    setConfirmEmail('');
  }, [player?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Смена игрока — закрываем форму.
  useEffect(() => {
    setForm(null);
    setBanReason('');
    setNewPassword('');
    setNewPasswordRepeat('');
    setSelfConfirmEmail('');
  }, [playerId]);

  const close = () => actions.selectPlayer(null);

  useEscape(playerId !== null, () => (form !== null ? setForm(null) : close()));

  // Открыли форму — ставим курсор в её первое поле (Modal этого уже не сделает:
  // его автофокус срабатывает один раз при открытии окна).
  useEffect(() => {
    if (form === null) return;
    panelRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, [form]);

  // Закрыли форму пароля (отмена, Escape, успех) — не держим набранный пароль
  // и подтверждения в памяти и не подставляем их в следующее открытие формы.
  useEffect(() => {
    if (form === 'password') return;
    setNewPassword('');
    setNewPasswordRepeat('');
    setSelfConfirmEmail('');
  }, [form]);

  // Выданная ссылка сброса равносильна паролю: закрыли форму — забыли её.
  useEffect(() => {
    if (form === 'reset-link') return;
    setResetLink(null);
    setResetLinkCopied(false);
  }, [form]);

  if (playerId === null) return null;

  const busy = action.pending !== null;

  const openForm = (kind: FormKind) => {
    actions.clearActionState();
    setForm((current) => (current === kind ? null : kind));
  };

  const finish = (ok: boolean) => {
    if (ok) setForm(null);
  };

  /** Диалог откроется, даже если игрок ещё не писал: первым напишет поддержка. */
  const write = () => {
    void useContactStore.getState().openThread(String(playerId));
    setAdminTab('contact');
    close();
  };

  const act = (kind: FormKind, label: string, Icon: typeof Ban, tone: 'btn' | 'btn-danger' = 'btn') => (
    <button type="button" className={`${tone} btn-xs hud-touch w-full sm:w-auto`} aria-expanded={form === kind} onClick={() => openForm(kind)} disabled={busy}>
      <Icon size={12} aria-hidden="true" />
      {label}
    </button>
  );

  return (
    <>
      {/* Затемнение под панелью — клик закрывает карточку. */}
      <div
        className="absolute inset-0 z-30 bg-black/55 animate-fade-in"
        onClick={close}
        aria-hidden="true"
      />

      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="false"
        aria-label={`Карточка игрока ${player?.email ?? playerId}`}
        className="absolute inset-y-0 right-0 z-40 flex w-full max-w-[780px] flex-col border-l border-edge-strong bg-surface-1 shadow-elev-4 animate-slide-in-right"
      >
        {/* ------------------------------------------------------------ шапка */}
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-edge bg-surface-2 px-4 py-3">
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              {player && <OnlineDot online={player.online} lastActivityAt={player.lastActivityAt} />}
              <h3 className="truncate text-sm font-semibold text-content-primary">
                {player?.email ?? `Игрок #${playerId}`}
              </h3>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-2xs tabular-nums text-content-faint">#{playerId}</span>
              {player && <RoleBadge role={player.role} />}
              {isSelf && (
                <Badge tone="warning">
                  <ShieldAlert size={10} aria-hidden="true" />
                  это ваш аккаунт
                </Badge>
              )}
              {player && (
                <BanBadge
                  isBanned={player.isBanned}
                  banPermanent={player.banPermanent}
                  bannedUntil={player.bannedUntil}
                />
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              className="icon-btn"
              onClick={() => void actions.loadDetail(true)}
              disabled={meta.loading}
              aria-label="Обновить карточку"
              title="Обновить карточку"
            >
              <RefreshCw size={16} className={meta.loading ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={close}
              aria-label="Закрыть карточку игрока"
              title="Закрыть карточку игрока (Esc)"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        {/* ------------------------------------------------------------- тело */}
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {meta.error && (
            <Alert tone="danger" title="Не удалось загрузить карточку">
              {meta.error}
            </Alert>
          )}

          {!detail && meta.loading && <SkeletonRows rows={10} />}

          {/* Прилипает к верху: кнопки есть и внизу карточки, и ответ на них обязан быть на экране. */}
          {(action.error || action.result) && (
            <div className="sticky top-0 z-10 bg-surface-1">
              {action.error ? (
                <Alert tone="danger" title="Не получилось" onDismiss={() => actions.clearActionState()}>{action.error}</Alert>
              ) : (
                <Alert tone="accent" title="Готово" onDismiss={() => actions.clearActionState()}>{action.result}</Alert>
              )}
            </div>
          )}

          {detail && player && (
            <>
              {/* ------------------------------------------------ действия */}
              <div className="space-y-3">
                <div className="grid gap-1.5 sm:flex sm:flex-wrap">
                  {!player.isCharacter && !isSelf && (
                    <button type="button" className="btn-primary btn-xs hud-touch w-full sm:w-auto" onClick={write}>
                      <MessageCircle size={12} aria-hidden="true" />
                      Написать
                    </button>
                  )}
                  {isAdmin && !player.isCharacter && act('grant', 'Выдать или забрать ресурсы', Coins)}
                  {isAdmin && act('note', 'Заметка', StickyNote)}
                  {player.nameChosen && act('name', 'Сбросить имя', UserX)}
                </div>
                {!player.isCharacter && (
                  <div className="space-y-1.5">
                    <p className="stat-label">Вход</p>
                    <div className="grid gap-1.5 sm:flex sm:flex-wrap">
                      {isAdmin && act('reset-link', 'Ссылка для сброса пароля', KeyRound)}
                      {isAdmin && act('password', 'Сменить пароль', KeyRound)}
                      {act('logout', 'Выйти со всех устройств', LogOut)}
                    </div>
                  </div>
                )}

                {!isAdmin && (
                  <p className="text-2xs text-content-faint">Выдача, пароли, роли и удаление — только у администратора.</p>
                )}

                {isSelf && (
                  <p className="flex items-start gap-1.5 text-3xs text-warning">
                    <ShieldAlert size={12} className="mt-px shrink-0" aria-hidden="true" />
                    <span>
                      Это ваш аккаунт. «Выйти со всех устройств» и «Сменить пароль» применятся к вам и
                      завершат текущий вход; заблокировать, удалить себя и сменить свою роль нельзя.
                    </span>
                  </p>
                )}

                {form === 'logout' && (
                  <div className={`card space-y-2 ${isSelf ? 'border-warning/60 bg-warning/5' : ''}`}>
                    <p className="text-xs font-semibold text-content-primary">
                      {isSelf ? 'Завершить ВАШИ сессии?' : 'Завершить все сессии игрока?'}
                    </p>
                    {isSelf ? (
                      <Alert tone="warning" title="Это ваш собственный аккаунт">
                        Активных сессий: {formatInt(player.sessionCount)} — среди них та, в которой вы
                        сейчас работаете. Вас выкинет из игры и из админки на всех устройствах, и
                        придётся войти заново своим паролем.
                      </Alert>
                    ) : (
                      <p className="text-3xs text-content-faint">
                        Активных сессий: {formatInt(player.sessionCount)}. Игрока выкинет из игры на
                        всех устройствах.
                      </p>
                    )}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="btn-danger btn-xs"
                        disabled={busy}
                        onClick={() => void actions.logoutAll(isSelf).then(finish)}
                      >
                        {isSelf ? 'Завершить сессии и выйти' : 'Завершить сессии'}
                      </button>
                      <button type="button" className="btn-ghost btn-xs" onClick={() => setForm(null)}>
                        Отмена
                      </button>
                    </div>
                  </div>
                )}

                {form === 'name' && player.nameChosen && (
                  <div className="card space-y-2">
                    <p className="text-xs font-semibold text-content-primary">Сбросить имя «{player.name}»?</p>
                    <p className="text-xs text-content-muted">
                      Игрок станет «Игрок-…» и сможет сразу выбрать другое имя. Прежнее исчезнет из чатов и списков, и взять
                      его больше не сможет никто.
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="btn-danger btn-xs"
                        disabled={busy}
                        onClick={() => void actions.resetName().then(finish)}
                      >
                        Сбросить имя
                      </button>
                      <button type="button" className="btn-ghost btn-xs" onClick={() => setForm(null)}>
                        Отмена
                      </button>
                    </div>
                  </div>
                )}

                {form === 'password' && isAdmin && (
                  <div className={`card space-y-2 ${isSelf ? 'border-danger/60 bg-danger/5' : ''}`}>
                    <p className="text-xs font-semibold text-content-primary">
                      {isSelf ? 'Новый пароль ВАШЕГО аккаунта' : 'Новый пароль'}
                    </p>

                    {isSelf && (
                      <Alert tone="danger" title="Это ваш собственный аккаунт">
                        Пароль сменится у вас, все ваши сессии будут погашены, и войти обратно можно
                        будет только этим паролем. Опечатка или пароль, который вы не сможете
                        воспроизвести, означает потерю доступа к админке — из интерфейса его уже не
                        восстановить.
                      </Alert>
                    )}

                    <Field label="Пароль" hint={`минимум ${PASSWORD_MIN_LENGTH} символов`}>
                      <input
                        type="text"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        autoComplete="new-password"
                        data-autofocus
                        className="rounded-md px-2 py-1.5 text-xs"
                      />
                    </Field>

                    {isSelf ? (
                      <>
                        <Field
                          label="Повторите пароль"
                          hint="защита от опечатки"
                          error={
                            newPasswordRepeat !== '' && newPasswordRepeat !== newPassword
                              ? 'Пароли не совпадают.'
                              : undefined
                          }
                        >
                          <input
                            type="text"
                            value={newPasswordRepeat}
                            onChange={(e) => setNewPasswordRepeat(e.target.value)}
                            autoComplete="new-password"
                            className="rounded-md px-2 py-1.5 text-xs"
                          />
                        </Field>
                        <Field label="Подтвердите свой e-mail" hint="точное совпадение">
                          <input
                            type="text"
                            value={selfConfirmEmail}
                            onChange={(e) => setSelfConfirmEmail(e.target.value)}
                            placeholder={player.email}
                            autoComplete="off"
                            className="rounded-md px-2 py-1.5 text-xs"
                          />
                        </Field>
                      </>
                    ) : (
                      <p className="text-3xs text-content-faint">
                        Все сессии игрока будут удалены. Пароль другого администратора сменить нельзя.
                      </p>
                    )}

                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="btn-danger btn-xs"
                        disabled={
                          busy ||
                          newPassword.length < PASSWORD_MIN_LENGTH ||
                          (isSelf &&
                            (newPasswordRepeat !== newPassword || selfConfirmEmail !== player.email))
                        }
                        onClick={() => void actions.resetPassword(newPassword, isSelf).then(finish)}
                      >
                        {isSelf ? 'Сменить свой пароль и выйти' : 'Сменить пароль'}
                      </button>
                      <button type="button" className="btn-ghost btn-xs" onClick={() => setForm(null)}>
                        Отмена
                      </button>
                    </div>
                  </div>
                )}

                {form === 'reset-link' && isAdmin && (
                  <div className="card space-y-2">
                    <p className="text-xs font-semibold text-content-primary">Ссылка для сброса пароля</p>
                    {resetLink ? (
                      <>
                        <input
                          type="text"
                          readOnly
                          value={resetLink.link}
                          onFocus={(e) => e.currentTarget.select()}
                          data-autofocus
                          className="w-full rounded-md px-2 py-1.5 font-mono text-3xs"
                        />
                        <p className="text-3xs text-content-faint">
                          Действует до {new Date(resetLink.expiresAt).toLocaleString('ru-RU')} и
                          срабатывает один раз. Ссылка равносильна паролю — отправьте её лично игроку,
                          а не в общий чат. Больше она нигде не показывается.
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            className="btn-primary btn-xs"
                            onClick={() => {
                              void navigator.clipboard?.writeText(resetLink.link).then(
                                () => setResetLinkCopied(true),
                                () => setResetLinkCopied(false),
                              );
                            }}
                          >
                            {resetLinkCopied ? 'Скопировано' : 'Скопировать'}
                          </button>
                          <button type="button" className="btn-ghost btn-xs" onClick={() => setForm(null)}>
                            Готово
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <p className="text-3xs text-content-faint">
                          Для игрока, который не может войти, а письмо до него не доходит. Он откроет
                          ссылку и сам задаст новый пароль — придумывать и пересылать пароль не нужно.
                          Ссылка действует 24 часа, один раз; после смены пароля все его сессии
                          завершатся.
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            className="btn-primary btn-xs"
                            disabled={busy}
                            data-autofocus
                            onClick={() => {
                              void actions.issueResetLink().then((issued) => {
                                if (!issued) return;
                                // Без PUBLIC_URL на сервере адрес собираем из своего: админка на том же домене.
                                setResetLink({
                                  link: issued.link ?? window.location.origin + issued.path,
                                  expiresAt: issued.expiresAt,
                                });
                              });
                            }}
                          >
                            Выдать ссылку
                          </button>
                          <button type="button" className="btn-ghost btn-xs" onClick={() => setForm(null)}>
                            Отмена
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {form === 'grant' && isAdmin && (
                  // key: другая партия или игрок — другая форма, набранное для прежнего остаться не должно.
                  <GrantForm key={player.id} detail={detail} onDone={() => setForm(null)} onCancel={() => setForm(null)} />
                )}

                {form === 'note' && isAdmin && (
                  <div className="card space-y-2">
                    <p className="text-xs font-semibold text-content-primary">
                      Служебная заметка
                    </p>
                    <Field label="Текст" hint="видна только персоналу">
                      <textarea
                        value={noteValue}
                        onChange={(e) => setNoteValue(e.target.value)}
                        rows={3}
                        maxLength={10000}
                        data-autofocus
                        className="rounded-md px-2 py-1.5 text-xs"
                      />
                    </Field>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="btn-primary btn-xs"
                        disabled={busy}
                        onClick={() =>
                          void actions
                            .patchPlayer({ notes: noteValue.trim() === '' ? null : noteValue })
                            .then(finish)
                        }
                      >
                        <Save size={12} aria-hidden="true" />
                        Сохранить заметку
                      </button>
                      <button type="button" className="btn-ghost btn-xs" onClick={() => setForm(null)}>
                        Отмена
                      </button>
                    </div>
                  </div>
                )}

              </div>

              {/* ------------------------------------------ идентификация */}
              <Section title="Кто это" icon={<Users size={13} />} defaultOpen>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <KeyValue label="ID">
                    <Num>#{player.id}</Num>
                  </KeyValue>
                  <KeyValue label="Почта" title={player.email}>
                    {player.email}
                  </KeyValue>
                  <KeyValue label="Имя в игре" title={player.name}>
                    {player.name}
                  </KeyValue>
                  <KeyValue label="Роль">{roleLabel(player.role)}</KeyValue>
                  <KeyValue label="Регистрация" title={formatFull(player.createdAt)}>
                    <When value={player.createdAt} />
                  </KeyValue>
                  <KeyValue label="Последний вход">
                    <When value={player.lastSeenAt} />
                  </KeyValue>
                  <KeyValue label="Активность">
                    <When value={player.lastActivityAt} />
                  </KeyValue>
                  <KeyValue label="Сейчас в игре">
                    {gameTitle(detail.slots.find((slot) => slot.id === player.currentSlotId)?.name ?? '—')}
                  </KeyValue>
                  <KeyValue label="Время в игре">
                    <Num title={`${player.playTimeSeconds} с`}>
                      {formatDuration(player.playTimeSeconds)}
                    </Num>
                  </KeyValue>
                </div>

                <div className="divider" />

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Stat label="Оборот" value={`${formatAmount(player.totalVolume)} ₡`} />
                  <Stat
                    label="Сделок на бирже"
                    value={formatInt(player.totalTrades)}
                    hint={player.totalTrades > 0 ? `удачных: ${formatInt(player.successfulTrades)}` : undefined}
                  />
                  <Stat label="Оборот для VIP" value={`${formatAmount(player.vipVolume)} ₡`} />
                  <Stat label="Заявок на бирже" value={formatInt(player.openOrderCount)} />
                </div>

                {player.isBanned && (
                  <div className="mt-3">
                    <Alert tone="danger" title="Аккаунт заблокирован">
                      Причина: {player.banReason ?? 'не указана'}.{' '}
                      {player.banPermanent
                        ? 'Без срока.'
                        : `До ${formatAbsolute(player.bannedUntil)}.`}
                    </Alert>
                  </div>
                )}

                {player.notes && (
                  <div className="mt-3 rounded-md border border-warning/40 bg-warning/10 p-2">
                    <p className="stat-label">Заметка</p>
                    <p className="whitespace-pre-wrap break-words text-xs text-content-secondary">
                      {player.notes}
                    </p>
                  </div>
                )}

                <div className="mt-3 space-y-1">
                  <p className="text-xs text-content-muted">
                    Закреплённые ресурсы: {player.pinnedResources?.map(resourceLabel).join(', ') || 'нет'}
                  </p>
                  <Fold title="Для разработчика" note="настройки игрока">
                    <JsonBlock value={player.settings} maxChars={8000} />
                  </Fold>
                </div>
              </Section>

              {/* --------------------------------------------------- слоты */}
              <Section title="Игры" icon={<Save size={13} />} count={detail.slots.length}>
                {detail.slots.length === 0 ? (
                  <EmptyState title="Игр нет" />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th scope="col">ID</th>
                          <th scope="col">Название</th>
                          <th scope="col">Создан</th>
                          <th scope="col">Играли</th>
                          <th scope="col" className="text-right">
                            В игре
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.slots.map((slot) => (
                          <tr key={slot.id}>
                            <td>
                              <Num>#{slot.id}</Num>
                            </td>
                            <td className="max-w-[14rem]">
                              <span className="block truncate text-content-primary">{gameTitle(slot.name)}</span>
                              {slot.description && (
                                <span className="block truncate text-3xs text-content-faint">
                                  <IconText>{slot.description}</IconText>
                                </span>
                              )}
                            </td>
                            <td>
                              <When value={slot.created_at} />
                            </td>
                            <td>
                              <When value={slot.last_played_at} />
                            </td>
                            <td className="text-right">
                              <Num>{formatDuration(slot.play_time_seconds)}</Num>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Section>

              {/* ---------------------------------------------- сохранения */}
              <Section title="Сохранения" icon={<Save size={13} />} count={detail.saves.length}>
                <SavesSection detail={detail} canRestore={isAdmin} />
              </Section>

              {/* ------------------------------------------------- сессии */}
              <Section title="Входы" icon={<Radio size={13} />} count={detail.sessions.length}>
                {detail.sessions.length === 0 ? (
                  <EmptyState title="Сейчас нигде не вошёл" />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th scope="col">ID</th>
                          <th scope="col">Создана</th>
                          <th scope="col">Активность</th>
                          <th scope="col">Истекает</th>
                          <th scope="col">IP</th>
                          <th scope="col">Клиент</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.sessions.map((session) => (
                          <tr key={session.id}>
                            <td>
                              <Num>#{session.id}</Num>
                            </td>
                            <td>
                              <When value={session.created_at} />
                            </td>
                            <td>
                              <When value={session.last_activity_at} />
                            </td>
                            <td>
                              <When value={session.expires_at} />
                            </td>
                            <td>
                              <Num>{session.ip_address ?? '—'}</Num>
                            </td>
                            <td
                              className="max-w-[14rem] truncate"
                              title={session.user_agent ?? undefined}
                            >
                              {session.user_agent ?? '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Section>

              {/* ------------------------------------------------- ордера */}
              <Section
                title="Заявки на бирже"
                icon={<ListOrdered size={13} />}
                count={detail.marketOrders.length}
              >
                {detail.marketOrders.length === 0 ? (
                  <EmptyState title="Заявок нет" />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th scope="col">ID</th>
                          <th scope="col">Тип</th>
                          <th scope="col">Ресурс</th>
                          <th scope="col" className="text-right">
                            Количество
                          </th>
                          <th scope="col" className="text-right">
                            Цена
                          </th>
                          <th scope="col">Статус</th>
                          <th scope="col">Создан</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.marketOrders.map((order) => (
                          <tr key={order.id}>
                            <td>
                              <Num title={order.id}>{shortId(order.id)}</Num>
                            </td>
                            <td>
                              <Badge tone={order.order_type === 'buy' ? 'info' : 'accent'}>
                                {order.order_type === 'buy' ? 'покупка' : 'продажа'}
                              </Badge>
                            </td>
                            <td>{resourceLabel(order.resource)}</td>
                            <td className="text-right">
                              <Num title={`исполнено: ${order.quantity_filled ?? '0'}`}>
                                {formatAmount(order.quantity)}
                              </Num>
                            </td>
                            <td className="text-right">
                              <Num title={order.price_per_unit}>
                                {formatAmount(order.price_per_unit)}
                              </Num>
                            </td>
                            <td>
                              <Badge
                                tone={
                                  order.status === 'open'
                                    ? 'info'
                                    : order.status === 'partial'
                                      ? 'warning'
                                      : order.status === 'filled'
                                        ? 'accent'
                                        : 'neutral'
                                }
                              >
                                {orderStatusLabel(order.status)}
                              </Badge>
                            </td>
                            <td>
                              <When value={order.created_at} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Section>

              {/* ------------------------------------------------- сделки */}
              <Section
                title="Сделки"
                icon={<ShoppingCart size={13} />}
                count={detail.marketTrades.length}
              >
                {detail.marketTrades.length === 0 ? (
                  <EmptyState title="Сделок нет" />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th scope="col">Сторона</th>
                          <th scope="col">Ресурс</th>
                          <th scope="col" className="text-right">
                            Количество
                          </th>
                          <th scope="col" className="text-right">
                            Сумма
                          </th>
                          <th scope="col" className="text-right">
                            Комиссия
                          </th>
                          <th scope="col">Контрагент</th>
                          <th scope="col">Когда</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.marketTrades.map((trade) => (
                          <tr key={trade.id}>
                            <td>
                              <Badge tone={trade.side === 'buy' ? 'info' : 'accent'}>
                                {trade.side === 'buy' ? 'покупка' : 'продажа'}
                              </Badge>
                            </td>
                            <td>{resourceLabel(trade.resource)}</td>
                            <td className="text-right">
                              <Num title={trade.quantity}>{formatAmount(trade.quantity)}</Num>
                            </td>
                            <td className="text-right">
                              <Num title={trade.total_amount}>{formatAmount(trade.total_amount)}</Num>
                            </td>
                            <td className="text-right">
                              <Num title={trade.fee}>{formatAmount(trade.fee)}</Num>
                            </td>
                            <td
                              className="max-w-[12rem] truncate"
                              title={trade.counterparty_email ?? undefined}
                            >
                              {trade.counterparty_email ?? '—'}
                            </td>
                            <td>
                              <When value={trade.executed_at} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Section>

              {/* -------------------------------------------- кредиты P2P */}
              <Section
                title="Займы между игроками"
                icon={<Coins size={13} />}
                count={detail.p2pLoansAsLender.length + detail.p2pLoansAsBorrower.length}
              >
                <div className="space-y-3">
                  <div>
                    <p className="stat-label mb-1">
                      Выдал ({detail.p2pLoansAsLender.length})
                    </p>
                    {detail.p2pLoansAsLender.length === 0 ? (
                      <EmptyState title="Не выдавал кредитов" />
                    ) : (
                      <LoanRows loans={detail.p2pLoansAsLender} side="lender" />
                    )}
                  </div>
                  <div>
                    <p className="stat-label mb-1">
                      Взял ({detail.p2pLoansAsBorrower.length})
                    </p>
                    {detail.p2pLoansAsBorrower.length === 0 ? (
                      <EmptyState title="Не брал кредитов" />
                    ) : (
                      <LoanRows loans={detail.p2pLoansAsBorrower} side="borrower" />
                    )}
                  </div>
                </div>
              </Section>

              {/* ------------------------------------------------ гильдия */}
              <Section title="Гильдия" icon={<Shield size={13} />} count={player.guild ? 1 : 0}>
                {!player.guild ? (
                  <EmptyState title="Игрок не в гильдии" />
                ) : (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <KeyValue label="Название">{player.guild.name ?? '—'}</KeyValue>
                    <KeyValue label="Тег">[{player.guild.tag}]</KeyValue>
                    <KeyValue label="Роль в гильдии">{guildRoleLabel(player.guild.role)}</KeyValue>
                    <KeyValue label="Вклад" title={player.guild.contribution ?? undefined}>
                      <Num>{formatAmount(player.guild.contribution)}</Num>
                    </KeyValue>
                    <KeyValue label="ID гильдии" title={player.guild.id}>
                      <Num>{shortId(player.guild.id)}</Num>
                    </KeyValue>
                  </div>
                )}
              </Section>

              {/* --------------------------------------- офлайн-трейдинг */}
              <Section
                title="Офлайн-трейдинг"
                icon={<Radio size={13} />}
                count={detail.offlineTradingState.length}
              >
                {detail.offlineTradingState.length === 0 ? (
                  <EmptyState title="Автотрейдер не настраивался" />
                ) : (
                  <div className="space-y-3">
                    {detail.offlineTradingState.map((state) => (
                      <div key={state.id} className="rounded-md border border-edge bg-surface-3 p-2">
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <span className="text-xs text-content-secondary">
                            Слот <Num>#{state.slot_id ?? '—'}</Num>
                          </span>
                          <Badge tone={state.autotrader_enabled ? 'accent' : 'neutral'}>
                            {state.autotrader_enabled ? 'автотрейдер включён' : 'выключен'}
                          </Badge>
                        </div>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                          <KeyValue label="Риск">{riskLabel(state.risk_tolerance)}</KeyValue>
                          <KeyValue label="Макс. вложение">
                            <Num>{formatPercent(state.max_investment_percent)}</Num>
                          </KeyValue>
                          <KeyValue label="Тейк-профит">
                            <Num>{formatPercent(state.take_profit_percent)}</Num>
                          </KeyValue>
                          <KeyValue label="Стоп-лосс">
                            <Num>{formatPercent(state.stop_loss_percent)}</Num>
                          </KeyValue>
                          <KeyValue label="Баланс" title={state.balance_snapshot ?? undefined}>
                            <Num>{formatAmount(state.balance_snapshot)}</Num>
                          </KeyValue>
                          <KeyValue label="Офлайн-прибыль" title={state.total_offline_profit ?? undefined}>
                            <Num>{formatAmount(state.total_offline_profit)}</Num>
                          </KeyValue>
                          <KeyValue label="Офлайн-сделок">
                            <Num>{formatInt(state.total_offline_trades ?? 0)}</Num>
                          </KeyValue>
                          <KeyValue label="Последний расчёт">
                            <When value={state.last_offline_calc_at} />
                          </KeyValue>
                        </div>
                        <details className="mt-2">
                          <summary className="cursor-pointer text-2xs text-content-faint hover:text-content-primary">
                            Портфель (JSON)
                          </summary>
                          <div className="mt-1">
                            <JsonBlock value={state.portfolio_snapshot} maxChars={8000} />
                          </div>
                        </details>
                      </div>
                    ))}
                  </div>
                )}
              </Section>

              {/*
                Секции «Устройства» здесь больше нет: она читала таблицу user_devices,
                которую в проекте никто не создаёт и не заполняет, из-за чего весь
                запрос карточки игрока падал с 500. Данные об устройстве и так есть
                в секции «Сессии» — sessions.user_agent / sessions.ip_address.
              */}

              {/* ------------------------------------------------- журнал */}
              <Section
                title="Журнал"
                icon={<History size={13} />}
                count={detail.auditLog.length}
              >
                {detail.auditLog.length === 0 ? (
                  <EmptyState title="По этому игроку записей нет" />
                ) : (
                  <ul className="space-y-1.5">
                    {detail.auditLog.map((entry) => (
                      <li key={entry.id} className="rounded-md border border-edge bg-surface-3 p-2">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-xs font-medium text-content-primary">
                            {actionLabel(entry.action)}
                          </span>
                          <When value={entry.created_at} />
                        </div>
                        <p className="text-3xs text-content-faint">
                          {entry.admin_email ?? `администратор #${entry.admin_id ?? '—'}`}
                          {entry.ip_address ? ` · ${entry.ip_address}` : ''}
                        </p>
                        <AuditDetails entry={entry} />
                      </li>
                    ))}
                  </ul>
                )}
              </Section>

              {/* ------------------------------------------------- опасное */}
              <section className="space-y-2 rounded-lg border border-danger/40 p-3">
                <p className="text-xs font-semibold text-danger">Опасное</p>
                <div className="grid gap-1.5 sm:flex sm:flex-wrap">
                  {player.isBanned ? act('unban', 'Разблокировать', Gavel) : act('ban', 'Заблокировать', Ban, 'btn-danger')}
                  {isAdmin && act('cancel-orders', 'Снять заявки с биржи', ShoppingCart)}
                  {isAdmin && !player.isCharacter && act('role', 'Изменить роль', Shield)}
                  {isAdmin && act('delete', 'Удалить счёт', Trash2, 'btn-danger')}
                </div>
                {form === 'ban' && (
                  <div className="card space-y-2 border-danger/40">
                    <p className="text-xs font-semibold text-danger">Блокировка игрока</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Field label="Срок">
                        <select
                          value={banDays}
                          onChange={(e) => setBanDays(e.target.value)}
                          className="rounded-md px-2 py-1.5 text-xs"
                        >
                          {BAN_PRESETS.map((preset) => (
                            <option key={preset.label} value={preset.value}>
                              <IconText>{preset.label}</IconText>
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Причина" hint="обязательно, до 500 символов">
                        <input
                          type="text"
                          value={banReason}
                          onChange={(e) => setBanReason(e.target.value)}
                          maxLength={500}
                          data-autofocus
                          className="rounded-md px-2 py-1.5 text-xs"
                        />
                      </Field>
                    </div>
                    <p className="text-3xs text-content-faint">
                      Все активные сессии игрока будут погашены.
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="btn-danger btn-xs"
                        disabled={busy || banReason.trim() === ''}
                        onClick={() =>
                          void actions
                            .banPlayer(banReason.trim(), banDays === '' ? null : Number(banDays))
                            .then(finish)
                        }
                      >
                        Подтвердить блокировку
                      </button>
                      <button type="button" className="btn-ghost btn-xs" onClick={() => setForm(null)}>
                        Отмена
                      </button>
                    </div>
                  </div>
                )}

                {form === 'unban' && (
                  <div className="card space-y-2">
                    <p className="text-xs font-semibold text-content-primary">Снять блокировку?</p>
                    <p className="text-3xs text-content-faint">
                      Причина «{player.banReason ?? 'не указана'}» будет удалена, старые сессии — тоже.
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="btn-primary btn-xs"
                        disabled={busy}
                        onClick={() => void actions.unbanPlayer().then(finish)}
                      >
                        Разблокировать
                      </button>
                      <button type="button" className="btn-ghost btn-xs" onClick={() => setForm(null)}>
                        Отмена
                      </button>
                    </div>
                  </div>
                )}

                {form === 'cancel-orders' && isAdmin && (
                  <div className="card space-y-2">
                    <p className="text-xs font-semibold text-content-primary">
                      Снять все заявки игрока с биржи?
                    </p>
                    <p className="text-xs text-content-muted">
                      Открытых заявок: {formatInt(player.openOrderCount)}. Деньги и товары, отложенные под них, вернутся игроку
                      в сейф биржи в течение минуты. Уже прошедшие сделки останутся.
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="btn-danger btn-xs"
                        disabled={busy}
                        onClick={() => void actions.cancelOrders().then(finish)}
                      >
                        Снять заявки
                      </button>
                      <button type="button" className="btn-ghost btn-xs" onClick={() => setForm(null)}>
                        Отмена
                      </button>
                    </div>
                  </div>
                )}

                {form === 'role' && isAdmin && (
                  <div className="card space-y-2">
                    <p className="text-xs font-semibold text-content-primary">Роль игрока</p>
                    <Field label="Новая роль">
                      <select
                        value={roleValue}
                        onChange={(e) => setRoleValue(e.target.value as AdminRole)}
                        className="rounded-md px-2 py-1.5 text-xs"
                      >
                        <option value="player">игрок</option>
                        <option value="moderator">модератор</option>
                        <option value="admin">администратор</option>
                      </select>
                    </Field>
                    <p className="text-xs text-content-secondary">{ROLE_POWERS[roleValue]}</p>
                    {isSelf && <p className="text-xs text-warning">Это вы: свою роль изменить нельзя.</p>}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="btn-danger btn-xs"
                        disabled={busy || isSelf || roleValue === player.role}
                        onClick={() => void actions.patchPlayer({ role: roleValue }).then(finish)}
                      >
                        Назначить «{roleLabel(roleValue)}»
                      </button>
                      <button type="button" className="btn-ghost btn-xs" onClick={() => setForm(null)}>
                        Отмена
                      </button>
                    </div>
                  </div>
                )}

                {form === 'delete' && isAdmin && (
                  <div className="card space-y-2 border-danger/60 bg-danger/5">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-danger">
                      <AlertTriangle size={13} aria-hidden="true" />
                      Безвозвратное удаление аккаунта
                    </p>
                    <p className="text-3xs text-content-faint">
                      Будут удалены сохранения, игры, заявки, сделки и займы. Гильдии, которыми
                      игрок руководит, получат нового лидера или будут расформированы.
                    </p>
                    <Field label="Подтвердите e-mail" hint="точное совпадение">
                      <input
                        type="text"
                        value={confirmEmail}
                        onChange={(e) => setConfirmEmail(e.target.value)}
                        placeholder={player.email}
                        autoComplete="off"
                        data-autofocus
                        className="rounded-md px-2 py-1.5 text-xs"
                      />
                    </Field>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="btn-danger btn-xs"
                        disabled={busy || confirmEmail !== player.email}
                        onClick={() => void actions.deletePlayer(confirmEmail).then(finish)}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                        Удалить навсегда
                      </button>
                      <button type="button" className="btn-ghost btn-xs" onClick={() => setForm(null)}>
                        Отмена
                      </button>
                    </div>
                  </div>
                )}
              </section>

            </>
          )}
        </div>
      </aside>
    </>
  );
}
