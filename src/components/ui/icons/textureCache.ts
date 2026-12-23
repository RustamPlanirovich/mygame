/** Что нам нужно знать о текстуре pixi: сам класс сюда не тянем, модуль живёт и в тестах без холста. */
interface CachedTexture {
  destroyed: boolean;
}

/**
 * Живая текстура из кеша. Уничтоженную выбрасываем вместе с отметкой «уже грузится».
 *
 * FactoryGrid при размонтировании зовёт `app.destroy({ texture: true })`, и в кеше остаётся труп:
 * после «Попробовать снова» (и после выхода из аккаунта и входа обратно) карта поднималась без
 * единой иконки здания, потому что спрайт с уничтоженной текстурой не рисуется вовсе (аудит
 * 12.2026, п. 9). Отметку `inFlight` чистим обязательно: в ней лежит давно выполненное обещание, и
 * без этого новая загрузка не началась бы никогда. Тот же приём — в `game/tileArt.ts`.
 */
export function takeLiveTexture<T extends CachedTexture>(
  textures: Map<string, T>,
  inFlight: Map<string, unknown>,
  key: string,
): T | undefined {
  const hit = textures.get(key);
  if (!hit) return undefined;
  if (!hit.destroyed) return hit;
  textures.delete(key);
  inFlight.delete(key);
  return undefined;
}
