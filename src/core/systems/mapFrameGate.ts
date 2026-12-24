/**
 * КОГДА ВЫВОДИТЬ КАДР КАРТЫ (аудит 12.2026, п. 207).
 *
 * `mapRedraw.ts` решает, что перерисовать в сцене, но готовую сцену pixi всё равно отдавал
 * видеокарте на каждом кадре экрана: база стоит, а телефон греется. Кадр нужен, когда сменилась
 * сама сцена, камера или размер канваса; остальное время на экране остаётся прежняя картинка.
 *
 * Частоту ограничивает настройка игрока «Плавность карты». Новый размер ждать не может: браузер
 * уже стёр канвас, и пропущенный кадр был бы виден как мигание.
 */

export interface MapView {
  x: number;
  y: number;
  zoom: number;
  w: number;
  h: number;
  density: number;
}

/** Кадры приходят не ровно: без запаса «60 раз в секунду» на обычном экране стали бы 30. */
const JITTER_MS = 4;

/**
 * Страховка: раз в секунду кадр выводится всегда. Браузер телефона иногда теряет картинку канваса,
 * пока вкладка в фоне, и никакого события об этом не присылает.
 */
const STILL_MS = 1000;

export function createMapFrameGate() {
  let changed = true;
  let shown: MapView | null = null;
  let shownAt = -Infinity;

  return {
    /** В сцене что-то нарисовано или стёрто. */
    sceneChanged(): void {
      changed = true;
    },

    /** Выводить ли кадр сейчас. Ответ «да» считается выполненным. */
    take(now: number, view: MapView, maxFps: number): boolean {
      const resized = !shown || shown.w !== view.w || shown.h !== view.h || shown.density !== view.density;
      const moved = !shown || shown.x !== view.x || shown.y !== view.y || shown.zoom !== view.zoom;
      const waited = now - shownAt;
      if (!resized) {
        if (!changed && !moved && waited < STILL_MS) return false;
        if (waited < 1000 / maxFps - JITTER_MS) return false;
      }
      changed = false;
      shown = { ...view };
      shownAt = now;
      return true;
    },
  };
}
