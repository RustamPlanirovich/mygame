/**
 * Оболочка админ-панели: одно модальное окно на весь экран и вкладки.
 *
 * Данные каждой вкладки грузятся лениво — при переходе на неё. «Обзор» и «Журнал»
 * перечитываются каждый раз: это «что сейчас», и вчерашние числа на них обманывают
 * (bigplan 77). Списки, которые человек настраивал фильтром, остаются как были.
 *
 * Отдельный случай — мёртвый токен: сессию может погасить и сам оператор (сменил
 * себе пароль, завершил свои сессии), и сервер (срок вышел). Тогда adminApi стирает
 * токен и сообщает об этом здесь: панель прячет все данные и предлагает войти
 * заново, вместо того чтобы жить поверх нерабочей сессии.
 */

import { useEffect, useState } from 'react';
import {
  BrainCircuit,
  History,
  LayoutDashboard,
  LogIn,
  Map as MapIcon,
  Megaphone,
  MessageCircle,
  Server,
  Shield,
  Users,
} from 'lucide-react';
import { Alert, ErrorBoundary, Modal, Tabs, type TabItem } from '../ui';
import { useAdminActions, useAdminStore } from '../../features/adminStore';
import {
  adminAuthLostText,
  getAdminAuthLost,
  subscribeAdminAuthLost,
  type AdminAuthLostReason,
  type AdminRole,
} from '../../utils/adminApi';
import { AdminAi } from './AdminAi';
import { AdminOverview } from './AdminOverview';
import { AdminPlayers } from './AdminPlayers';
import { AdminPlayerDetail } from './AdminPlayerDetail';
import { AdminAudit } from './AdminAudit';
import { AdminAnnouncements } from './AdminAnnouncements';
import { AdminServer } from './AdminServer';
import { AdminTiles } from './AdminTiles';
import { ContactPanel } from '../game/ContactPanel';
import { useContactStore } from '../../features/contactStore';
import { useShowcaseStore } from '../../features/showcaseStore';
import { setAdminTab, useAdminWindow, type AdminTabId } from '../../features/adminWindow';
import { roleLabel } from '../../utils/adminFormat';

const TAB_LABELS: Record<AdminTabId, string> = {
  overview: 'Обзор',
  contact: 'Связь',
  players: 'Игроки',
  audit: 'Журнал',
  announcements: 'Объявления',
  tiles: 'Редактор игры',
  ai: 'ИИ и персонажи',
  server: 'Сервер',
};

export function AdminPanel({
  open,
  onClose,
  role,
  currentUserId = null,
  onAuthLost,
}: {
  open: boolean;
  onClose: () => void;
  role: AdminRole;
  /** id вошедшего оператора — по нему разделы узнают его собственный аккаунт. */
  currentUserId?: number | null;
  /** Сессия умерла: вызывающая сторона должна показать форму входа. */
  onAuthLost?: () => void;
}) {
  const tab = useAdminWindow((s) => s.tab);
  const wantedPlayer = useAdminWindow((s) => s.playerId);
  const [authLost, setAuthLost] = useState<AdminAuthLostReason | null>(null);
  const actions = useAdminActions();

  const playersTotal = useAdminStore((s) => s.playersTotal);
  const announcementCount = useAdminStore((s) => s.announcements.length);
  const questions = useContactStore((s) => s.threads.filter((t) => t.waiting > 0).length);

  // Подписка на потерю сессии. Флаг проверяется и сразу: токен мог умереть,
  // пока панель была закрыта.
  useEffect(() => {
    if (!open) return;
    setAuthLost(getAdminAuthLost());
    return subscribeAdminAuthLost(setAuthLost);
  }, [open]);

  // Ленивая загрузка: только раздел активной вкладки. С мёртвым токеном не
  // ходим на сервер — каждый запрос всё равно вернёт 401.
  useEffect(() => {
    if (!open || authLost !== null) return;
    switch (tab) {
      case 'overview':
        void actions.loadOverview(true);
        break;
      case 'players':
        void actions.loadPlayers();
        break;
      case 'audit':
        void actions.loadAudit(true);
        break;
      case 'announcements':
        void actions.loadAnnouncements();
        break;
      case 'tiles':
        // Конфигурацию тайлов грузит сам редактор: она нужна и игре, а не только панели.
        break;
      case 'contact':
      case 'ai':
      case 'server':
        break;
    }
  }, [open, tab, actions, authLost]);

  // Мёртвый токен — данные показывать нельзя: карточка игрока и списки
  // относятся к сессии, которой больше нет.
  useEffect(() => {
    if (authLost === null) return;
    actions.reset();
  }, [authLost, actions]);

  // Карточку просят из «Связи» и чата: показываем и забываем просьбу, иначе закрытая открылась бы снова.
  useEffect(() => {
    if (!open || authLost !== null || wantedPlayer === null) return;
    actions.selectPlayer(wantedPlayer);
    useAdminWindow.setState({ playerId: null });
  }, [open, authLost, wantedPlayer, actions]);

  // Закрытую панель GameApp убирает целиком, поэтому «open стал ложью» здесь не увидеть: прошлый поиск игрока
  // встречал и на следующий день. Забываем всё при снятии (bigplan 77).
  useEffect(() => () => actions.reset(), [actions]);

  const items: ReadonlyArray<TabItem<AdminTabId>> = [
    { id: 'overview', label: TAB_LABELS.overview, icon: <LayoutDashboard size={13} /> },
    {
      id: 'contact',
      label: TAB_LABELS.contact,
      icon: <MessageCircle size={13} />,
      badge: questions > 0 ? questions : undefined,
    },
    {
      id: 'players',
      label: TAB_LABELS.players,
      icon: <Users size={13} />,
      badge: playersTotal > 0 ? playersTotal : undefined,
    },
    { id: 'audit', label: TAB_LABELS.audit, icon: <History size={13} /> },
    {
      id: 'announcements',
      label: TAB_LABELS.announcements,
      icon: <Megaphone size={13} />,
      badge: announcementCount > 0 ? announcementCount : undefined,
    },
    { id: 'tiles', label: TAB_LABELS.tiles, icon: <MapIcon size={13} /> },
    { id: 'ai', label: TAB_LABELS.ai, icon: <BrainCircuit size={13} /> },
    { id: 'server', label: TAB_LABELS.server, icon: <Server size={13} /> },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="full"
      // Редактору тайлов нужна определённая высота: без неё список не прокручивается отдельно.
      fixedHeight
      title="Админ-панель"
      subtitle={`Вы — ${roleLabel(role)}`}
      icon={<Shield size={16} />}
    >
      {authLost !== null ? (
        // Токен уже стёрт из localStorage: показывать нечего и запрашивать нечего.
        <div className="flex h-full min-h-0 items-center justify-center p-6">
          <div className="w-full max-w-md space-y-3">
            <Alert tone="danger" title="Сессия недействительна">
              {adminAuthLostText(authLost)} Панель отключена, чтобы не работать поверх мёртвого
              токена: несохранённые изменения на сервер уже не уйдут.
            </Alert>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-primary btn-xs"
                data-autofocus
                onClick={() => {
                  onClose();
                  onAuthLost?.();
                }}
              >
                <LogIn size={12} aria-hidden="true" />
                Войти заново
              </button>
              <button
                type="button"
                className="btn-ghost btn-xs"
                onClick={() => window.location.reload()}
              >
                Перезагрузить страницу
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="relative flex h-full min-h-0 flex-col">
          {/* Своя прокрутка у вкладок: на телефоне шесть подписей растягивали всё окно вбок (аудит 12.2026, п. 186). */}
          <div className="min-w-0 shrink-0 overflow-x-auto px-3 pt-3">
            <Tabs items={items} value={tab} onChange={setAdminTab} scroll />
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {/* Сбой одного раздела не должен закрывать всю панель. */}
            <ErrorBoundary label={`Админка · ${TAB_LABELS[tab]}`} resetKeys={[tab]}>
              {tab === 'overview' && <AdminOverview viewerRole={role} />}
              {tab === 'contact' && <div className="mx-auto h-full max-w-3xl"><ContactPanel /></div>}
              {tab === 'players' && <AdminPlayers viewerId={currentUserId} />}
              {tab === 'audit' && <AdminAudit />}
              {tab === 'announcements' && <AdminAnnouncements viewerRole={role} />}
              {tab === 'tiles' && (
                <AdminTiles
                  viewerRole={role}
                  // Витрина — поле под панелью: чтобы её увидеть, панель закрываем.
                  onPreviewOnMap={() => {
                    useShowcaseStore.getState().open();
                    onClose();
                  }}
                />
              )}
              {tab === 'ai' && <AdminAi viewerRole={role} />}
              {tab === 'server' && <AdminServer viewerRole={role} />}
            </ErrorBoundary>
          </div>

          {/* Карточка игрока — выдвижная панель поверх содержимого вкладки. */}
          <AdminPlayerDetail viewerRole={role} viewerId={currentUserId} />
        </div>
      )}
    </Modal>
  );
}
