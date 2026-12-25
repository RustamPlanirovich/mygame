/**
 * ПОДПИСЬ ЖИЛЫ ПОД КУРСОРОМ (bigplan 77). Название было видно, только если нажать клетку с пустой рукой, а на первых
 * шагах рука занята, и нажатие строит. Живёт отдельно от сцены: двигает её каждое движение мыши.
 */
import { create } from 'zustand';

/** `key` — клетка, `x`/`y` — её верхушка в пикселях карты. */
export const useMapTip = create<{ tip: { key: string; x: number; y: number } | null }>(() => ({ tip: null }));

/** Одна и та же клетка второй раз ничего не меняет: движений мыши сотни, а подпись одна. */
export function showMapTip(tip: { key: string; x: number; y: number } | null): void {
  const now = useMapTip.getState().tip;
  if (now?.key !== tip?.key) useMapTip.setState({ tip });
}
