import { useEffect, useSyncExternalStore } from 'react';
import { getTuningVersion, subscribeTuning } from '../core/tuning/tuning';
import {
  hudInkRamp,
  readHudAnchors,
  readUiBackground,
  readUiStyle,
  type HudAnchors,
} from '../core/tuning/interfaceParams';

/**
 * Применяет стиль интерфейса из редактора игры: `data-hud` и нейтральную шкалу стиля — на <body>
 * (почему именно туда — в шапке interfaceParams.ts). Подписка на правки нужна, чтобы черновик
 * администратора виден был сразу, а не после перезагрузки.
 */
export function useHudTheme() {
  useSyncExternalStore(subscribeTuning, getTuningVersion, getTuningVersion);
  const style = readUiStyle();
  // Строка, а не объект: эффект должен перезапускаться при смене цветов, а не каждой отрисовкой.
  const anchorsKey = style === 'classic' ? '' : JSON.stringify(readHudAnchors(style));

  useEffect(() => {
    const body = document.body;
    if (style === 'classic') return;
    const vars = hudInkRamp(JSON.parse(anchorsKey) as HudAnchors);
    body.dataset.hud = style;
    for (const [name, value] of Object.entries(vars)) body.style.setProperty(name, value);
    return () => {
      delete body.dataset.hud;
      for (const name of Object.keys(vars)) body.style.removeProperty(name);
    };
  }, [style, anchorsKey]);

  return { style, background: readUiBackground() };
}
