import { lazy, type ComponentProps, type ComponentType, type LazyExoticComponent } from 'react';
import { loadChunk, loadLater, registerFailedChunk } from '../../utils/chunkLoad';

/**
 * `React.lazy`, который переживает отказ загрузки (аудит 12.2026, п. 8).
 *
 * Голый `lazy` запоминает отказ НАВСЕГДА: «Попробовать снова» в границе ошибок перерисовывала то
 * же самое и тут же падала, а раздел оставался мёртвым до перезагрузки страницы, даже если связь
 * пропала на секунду. Поэтому сам ленивый компонент здесь можно пересоздать.
 *
 * Пересоздаём его только по просьбе (`retryFailedChunks`), а не сразу при отказе: иначе следующая
 * же перерисовка начала бы новую загрузку, и вместо сообщения об ошибке крутилась бы вечная
 * заглушка.
 *
 * Файл подтянется и сам, в фоне (`loadAhead`, bigplan 77). `ahead: false` — для того, что игроку не нужно: админка.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- та же сигнатура, что у React.lazy
export function lazyWithRetry<T extends ComponentType<any>>(
  load: () => Promise<{ default: T }>,
  { ahead = true }: { ahead?: boolean } = {},
): ComponentType<ComponentProps<T>> {
  if (ahead) loadLater(load);
  const make = (): LazyExoticComponent<T> =>
    lazy(() =>
      loadChunk(load).catch((error: unknown) => {
        registerFailedChunk(() => {
          Current = make();
        });
        throw error;
      }),
    );
  let Current = make();

  return function LazyWithRetry(props: ComponentProps<T>) {
    const Component = Current as ComponentType<ComponentProps<T>>;
    return <Component {...props} />;
  };
}
