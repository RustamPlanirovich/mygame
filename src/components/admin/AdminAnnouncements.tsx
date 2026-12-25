/**
 * Объявления: список всех (включая скрытые и истёкшие) и форма — новая запись или правка прежней.
 * Менять может только администратор, читать — и модератор.
 */

import { useState } from 'react';
import { Megaphone, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Alert, Badge, EmptyState, Field, Panel, SkeletonRows } from '../ui';
import { useAdminActions, useAdminStore } from '../../features/adminStore';
import { askConfirm } from '../../features/confirmStore';
import type { AdminRole, AnnouncementSeverity } from '../../utils/adminApi';
import { formatFull, formatWhen } from '../../utils/adminFormat';
import { When } from './parts';
import { IconText } from '../ui/icons';

const SEVERITIES: ReadonlyArray<{ value: AnnouncementSeverity; label: string }> = [
  { value: 'info', label: 'Информация' },
  { value: 'warning', label: 'Предупреждение' },
  { value: 'critical', label: 'Критично' },
];

function severityTone(severity: AnnouncementSeverity): 'info' | 'warning' | 'danger' {
  if (severity === 'critical') return 'danger';
  if (severity === 'warning') return 'warning';
  return 'info';
}

function severityLabel(severity: AnnouncementSeverity): string {
  return SEVERITIES.find((item) => item.value === severity)?.label ?? severity;
}

/** ISO → то, что понимает поле даты: местное «YYYY-MM-DDTHH:mm». */
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const at = new Date(iso);
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

const BLANK = { title: '', body: '', severity: 'info' as AnnouncementSeverity, expiresAt: '' };

export function AdminAnnouncements({ viewerRole }: { viewerRole: AdminRole }) {
  const announcements = useAdminStore((s) => s.announcements);
  const meta = useAdminStore((s) => s.announcementsMeta);
  const action = useAdminStore((s) => s.action);
  const actions = useAdminActions();

  const isAdmin = viewerRole === 'admin';

  const [form, setForm] = useState(BLANK);
  /** Какое объявление правим; undefined — пишем новое. */
  const [editing, setEditing] = useState<number | undefined>();
  const change = (patch: Partial<typeof BLANK>) => setForm((current) => ({ ...current, ...patch }));
  const stopEditing = () => {
    setForm(BLANK);
    setEditing(undefined);
  };

  const busy = action.pending !== null;
  const canSubmit = form.title.trim() !== '' && form.body.trim() !== '' && !busy;

  const submit = () => {
    // Поле даты отдаёт местное время без пояса — переводим сразу, пока пояс известен.
    const expiresAt = form.expiresAt === '' ? null : new Date(form.expiresAt).toISOString();
    void actions
      .saveAnnouncement({ title: form.title.trim(), body: form.body.trim(), severity: form.severity, expiresAt }, editing)
      .then((ok) => { if (ok) stopEditing(); });
  };

  const remove = (id: number, title: string) =>
    void askConfirm({
      title: 'Удалить объявление?',
      message: `«${title}» исчезнет у всех игроков.`,
      confirmText: 'Удалить',
      type: 'warning',
    }).then((agreed) => {
      if (!agreed) return;
      if (editing === id) stopEditing();
      void actions.removeAnnouncement(id);
    });

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
      {/* -------------------------------------------------------------- список */}
      <Panel
        title="Объявления"
        icon={<Megaphone size={14} />}
        subtitle={`всего ${announcements.length}`}
        actions={
          <button
            type="button"
            className="icon-btn"
            onClick={() => void actions.loadAnnouncements(true)}
            disabled={meta.loading}
            aria-label="Обновить объявления"
            title="Обновить объявления"
          >
            <RefreshCw size={16} className={meta.loading ? 'animate-spin' : ''} />
          </button>
        }
      >
        {meta.error && (
          <Alert tone="danger" title="Не удалось загрузить объявления">
            {meta.error}
          </Alert>
        )}

        {meta.loading && announcements.length === 0 && <SkeletonRows rows={4} />}

        {!meta.loading && !meta.error && announcements.length === 0 && (
          <EmptyState
            title="Объявлений нет"
            hint="Объявление увидят все игроки: кто в игре — сразу, остальные при входе."
            icon={<Megaphone size={22} />}
          />
        )}

        <ul className="space-y-2">
          {announcements.map((item) => (
            <li key={item.id} className="card">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={severityTone(item.severity)}>{severityLabel(item.severity)}</Badge>
                    {!item.visible && <Badge tone="neutral">не показывается</Badge>}
                    {!item.active && <Badge tone="neutral">выключено</Badge>}
                  </div>
                  <p className="mt-1 break-words text-sm font-semibold text-content-primary">
                    <IconText>{item.title}</IconText>
                  </p>
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-content-secondary">
                    <IconText>{item.body}</IconText>
                  </p>
                  <p className="mt-1 text-3xs text-content-faint">
                    {item.created_by_email ?? 'система'} · создано{' '}
                    <span title={formatFull(item.created_at)}>{formatWhen(item.created_at)}</span>
                    {item.expires_at && (
                      <>
                        {' '}
                        · до <When value={item.expires_at} />
                      </>
                    )}
                  </p>
                </div>

                {isAdmin && (
                  <div className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => {
                        actions.clearActionState();
                        setEditing(item.id);
                        setForm({ title: item.title, body: item.body, severity: item.severity, expiresAt: toLocalInput(item.expires_at) });
                      }}
                      aria-label={`Исправить объявление «${item.title}»`}
                      title="Исправить"
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={busy}
                      onClick={() => remove(item.id, item.title)}
                      aria-label={`Удалить объявление «${item.title}»`}
                      title="Удалить"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      {/* ---------------------------------------------------------- создание */}
      <Panel title={editing === undefined ? 'Новое объявление' : 'Правка объявления'} icon={editing === undefined ? <Plus size={14} /> : <Pencil size={14} />}>
        {!isAdmin ? (
          <Alert tone="info" title="Только чтение">
            Создавать и удалять объявления может администратор.
          </Alert>
        ) : (
          <div className="space-y-2">
            {action.error && (
              <Alert tone="danger" title="Не сохранено">
                {action.error}
              </Alert>
            )}
            {action.result && (
              <Alert tone="accent" title="Готово" onDismiss={() => actions.clearActionState()}>
                {action.result}
              </Alert>
            )}

            <Field label="Заголовок" hint={`${form.title.trim().length}/200`}>
              <input
                type="text"
                value={form.title}
                onChange={(e) => change({ title: e.target.value })}
                maxLength={200}
                className="rounded-md px-2 py-1.5 text-xs"
              />
            </Field>

            <Field label="Текст" hint={`${form.body.trim().length}/5000`}>
              <textarea
                value={form.body}
                onChange={(e) => change({ body: e.target.value })}
                rows={5}
                maxLength={5000}
                className="rounded-md px-2 py-1.5 text-xs"
              />
            </Field>

            <Field label="Важность">
              <select
                value={form.severity}
                onChange={(e) => change({ severity: e.target.value as AnnouncementSeverity })}
                className="rounded-md px-2 py-1.5 text-xs"
              >
                {SEVERITIES.map((option) => (
                  <option key={option.value} value={option.value}>
                    <IconText>{option.label}</IconText>
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Показывать до" hint="необязательно">
              <input
                type="datetime-local"
                value={form.expiresAt}
                onChange={(e) => change({ expiresAt: e.target.value })}
                className="rounded-md px-2 py-1.5 text-xs"
              />
            </Field>
            {form.expiresAt === '' && (
              <p className="text-2xs text-content-faint">Без срока объявление висит, пока игрок его не закроет или вы не удалите.</p>
            )}

            {canSubmit && (
              <div className="space-y-1">
                <p className="text-2xs text-content-faint">Так его увидят игроки:</p>
                <Alert tone={severityTone(form.severity)} title={<span className="flex items-center gap-1.5"><Megaphone size={13} aria-hidden="true" /><IconText>{form.title.trim()}</IconText></span>}>
                  <p className="whitespace-pre-wrap break-words"><IconText>{form.body.trim()}</IconText></p>
                </Alert>
              </div>
            )}

            <button
              type="button"
              className="btn-primary btn-block"
              disabled={!canSubmit}
              onClick={submit}
            >
              <Megaphone size={14} aria-hidden="true" />
              {busy ? 'Сохраняем…' : editing === undefined ? 'Опубликовать' : 'Сохранить правку'}
            </button>
            {editing !== undefined && (
              <button type="button" className="btn-ghost btn-block" disabled={busy} onClick={stopEditing}>Не менять</button>
            )}
            <p className="text-2xs text-content-faint">
              {editing === undefined
                ? 'Увидят все игроки: кто в игре — сразу, остальные при входе.'
                : 'Исправленное увидят все, кроме тех, кто это объявление уже закрыл. Им напишите новое.'}
            </p>
          </div>
        )}
      </Panel>
    </div>
  );
}
