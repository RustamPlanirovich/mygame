import { useEffect } from 'react';
import { useGameStore } from '../features/gameStore';
import { useUiStore } from '../features/uiStore';
import { saveByRequest } from '../features/saveActions';
import { askConfirm, useConfirmStore } from '../features/confirmStore';

interface HotkeyConfig {
  key: string;
  /** Место на клавиатуре: в русской раскладке на «/» стоит точка, и по букве клавиши не узнать. */
  code?: string;
  handler: () => void;
}

/**
 * Что игра действительно слушает: список для экрана настроек (аудит 12.2026, п. 70). Там показывали
 * десять «переназначаемых» клавиш, из которых работали две. Новую клавишу дописывают и сюда.
 */
export const HOTKEY_HELP: readonly { keys: string; action: string }[] = [
  { keys: 'F1', action: 'Справка' },
  { keys: 'F5', action: 'Сохранить игру' },
  { keys: 'F9', action: 'Загрузить последнее сохранение (сначала спросит)' },
  { keys: '/', action: 'Найти место или ответ: «Меню» с поиском' },
  { keys: 'Esc', action: 'Закрыть окно или раздел, снять выделение' },
  { keys: 'Пробел + мышь', action: 'Двигать карту, не задевая здания' },
  { keys: 'Shift + клик', action: 'Добавить клетку к выделению или убрать из него' },
  { keys: 'Alt + мышь', action: 'Выделить клетки рамкой, с Shift — дополнить выделение' },
];

/** Поля, где клавиша — это не буква и не цифра: галочка, ползунок, кнопка. */
const NOT_TYPING = new Set(['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file', 'image']);

/**
 * Набирает ли игрок текст. Раньше клавиши молчали на ЛЮБОМ input: щёлкнул галочку в «Настройках», нажал F5 — и вместо
 * сохранения перезагрузилась страница (bigplan 77).
 */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as Partial<HTMLInputElement> | null;
  if (el?.tagName === 'INPUT') return !NOT_TYPING.has(el.type ?? 'text');
  return el?.tagName === 'TEXTAREA' || el?.isContentEditable === true;
}

export const useHotkeys = (hotkeys: HotkeyConfig[], enabled = true) => {
  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;

      const key = e.key;
      const matchedHotkey = hotkeys.find(h => h.key.toLowerCase() === key.toLowerCase() || (h.code && h.code === e.code));
      
      if (matchedHotkey) {
        e.preventDefault();
        // Удержание шлёт клавишу повторно — второй раз не нужен ни вопрос, ни запись.
        if (!e.repeat) matchedHotkey.handler();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [hotkeys, enabled]);
};

/**
 * Горячие клавиши игры.
 *
 * `enabled` — параметр, а не условие вызова: в App этот хук вызывался внутри
 * `if (device.isDesktop)`. При смене устройства (поворот планшета, изменение размера окна)
 * порядок хуков менялся между рендерами — это ровно то, что React запрещает, и в проде
 * ломается не предупреждением, а несвязанным состоянием чужих хуков.
 */
export const useGameHotkeys = (enabled = true) => {
  const loadGame = useGameStore(state => state.loadGame);

  const hotkeys: HotkeyConfig[] = [
    {
      key: 'F5',
      handler: () => {
        void saveByRequest();
      },
    },
    {
      key: 'F9',
      handler: () => {
        /*
         * F9 стоит рядом с F8 и F10, а загрузка выбрасывает всё, что сделано после последнего
         * сохранения (аудит 12.2026, п. 102). Спрашиваем всегда. Удержание клавиши шлёт её
         * повторно — вопрос уже на экране, второй не нужен.
         */
        if (useConfirmStore.getState().request) return;
        void askConfirm({
          title: 'Загрузить последнее сохранение?',
          message: 'Всё, что вы сделали после него, пропадёт. Обычно это не больше 30 секунд игры.',
          confirmText: 'Загрузить',
          type: 'warning',
        }).then((agreed) => {
          if (agreed) void loadGame();
        });
      },
    },
    {
      key: '/',
      code: 'Slash',
      handler: () => {
        // Поверх окна меню не видно: окно закрывают, потом ищут.
        if (!document.querySelector('.modal-shell, [role="dialog"]')) useUiStore.getState().openSearch();
      },
    },
    {
      key: 'Escape',
      handler: () => {
        /*
         * Снять массовое выделение (bigplan.md, пункты 10 и 28). Раньше здесь был только
         * console.log — Escape ничего не делал. Модальные окна закрывают себя сами по своему
         * обработчику, поэтому здесь трогаем только выделение.
         */
        useUiStore.getState().clearSelectedTiles();
      },
    },
  ];

  useHotkeys(hotkeys, enabled);
};
