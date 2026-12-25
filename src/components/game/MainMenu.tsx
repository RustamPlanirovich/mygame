/**
 * МЕНЮ ВСЕХ РАЗДЕЛОВ (bigplan 73). Порядок и названия — core/constants/menu.ts.
 *
 * Три столбца и прибитый нижний ряд: раньше «Справка», «Настройки» и «Связь» на телефоне лежали за
 * краем, а профиль и сохранения открывал один значок в шапке — их искали в «Архиве» и «Настройках».
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { MENU_FOOTER, MENU_GROUPS, MENU_ICON, menuItemLabel, menuItemSection, type MenuItemId } from '../../core/constants/menu';
import type { PanelSectionId } from '../../features/uiStore';
import { GameIcon } from '../ui/icons';
import { PlatformAlarmDot } from './platforms/PlatformAlarm';
import { useMenuBadges } from './useMenuBadges';

function Badge({ count, tone }: { count: number; tone?: 'reply' }) {
  return (
    <span className="hud-menu-badge" data-tone={tone} aria-label={`ждёт: ${count}`}>
      {count > 99 ? '99+' : count}
    </span>
  );
}

export function MainMenu({
  openIds,
  notice,
  onPick,
}: {
  /** Открытые сейчас разделы: закрытого в меню нет вовсе (Scens/15, §5). */
  openIds: readonly PanelSectionId[];
  /** Почему вместо раздела открылось меню. */
  notice?: string;
  onPick: (id: MenuItemId) => void;
}) {
  const { badges } = useMenuBadges();
  // Пустая группа тоже исчезает: заголовок «Экономика» без единого пункта сообщал бы, что спрятано.
  const groups = useMemo(
    () =>
      MENU_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((id) => {
          const section = menuItemSection(id);
          return section === null || openIds.includes(section);
        }),
      })).filter((group) => group.items.length > 0),
    [openIds],
  );

  // Список уходит под край — край затемнён, пока не докручен: полосы прокрутки не видно ни на телефоне, ни на маке.
  const listRef = useRef<HTMLDivElement | null>(null);
  const [more, setMore] = useState(false);
  const measure = () => {
    const el = listRef.current;
    if (el) setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
  };
  useEffect(() => {
    measure();
    const observer = new ResizeObserver(measure);
    if (listRef.current) observer.observe(listRef.current);
    return () => observer.disconnect();
  }, [groups, notice]);

  return (
    <div className="flex h-full flex-col">
      <div ref={listRef} onScroll={measure} data-more={more ? '' : undefined} className="hud-menu min-h-0 flex-1 overflow-y-auto">
        {notice && (
          <p className="mb-2 rounded-md border px-2 py-1.5 text-xs text-content-secondary" style={{ borderColor: 'var(--edge)' }}>
            {notice}
          </p>
        )}
        {groups.map((group) => (
          <section key={group.title} className="hud-menu-group">
            <h3 className="hud-menu-title">{group.title}</h3>
            <div className="hud-menu-grid">
              {group.items.map((id) => (
                <button key={id} type="button" onClick={() => onPick(id)} className="hud-menu-item">
                  <GameIcon icon={MENU_ICON[id]} size={16} className="shrink-0 text-info" />
                  <span className="min-w-0 flex-1">{menuItemLabel(id)}</span>
                  {id === 'platforms' && <PlatformAlarmDot />}
                  {(badges[id] ?? 0) > 0 && <Badge count={badges[id]!} tone={id === 'contact' ? 'reply' : undefined} />}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      <div className="hud-menu-footer">
        {MENU_FOOTER.map((id) => (
          <button key={id} type="button" onClick={() => onPick(id)} className="hud-menu-foot">
            <GameIcon icon={MENU_ICON[id]} size={16} className="text-info" />
            <span>{menuItemLabel(id)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
