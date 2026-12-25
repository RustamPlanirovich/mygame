/**
 * Предложение выбрать имя тем, кто играл до того, как имена появились (bigplan 73), и тем, чьё убрал модератор (74).
 *
 * Раньше другие видели начало их почты, теперь — «Игрок-…», и об этом надо сказать один раз. Полоса, а не окно: стоит в
 * потоке страницы рядом с объявлениями, игру не закрывает и входу не мешает. Свёрнута до одной строки — форма с
 * клавиатурой телефона заняла бы полэкрана у того, кто пришёл играть.
 */
import { useEffect, useState } from 'react';
import { UserRound } from 'lucide-react';
import { useOwnNameStore } from '../../features/ownNameStore';
import { NameForm } from '../auth/NameForm';

const quiet = 'btn min-h-11 px-3 py-3 text-xs sm:min-h-0 sm:py-1.5';

export function NameOffer() {
  const own = useOwnNameStore((s) => s.own);
  const load = useOwnNameStore((s) => s.load);
  const keep = useOwnNameStore((s) => s.keep);
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    void load();
  }, [load]);

  if (!own?.offer) return null;

  const later = (
    <button type="button" className={quiet} onClick={() => void keep()}>
      Оставить так
    </button>
  );

  return (
    <section aria-label="Имя в игре" className="relative z-40 shrink-0 px-2 pt-1">
      <div className={`rounded-lg border border-info/40 bg-surface-2 px-3 py-2 text-xs text-content-secondary ${choosing ? 'space-y-2' : 'space-y-2 md:flex md:items-center md:justify-between md:gap-3 md:space-y-0 md:py-1'}`}>
        <p className="flex items-start gap-1.5">
          <UserRound size={14} className="mt-px shrink-0 text-info" aria-hidden="true" />
          <span>
            {own.removed && 'Модератор убрал ваше имя. '}
            Другие игроки видят вас как <b className="text-content-primary">{own.name}</b>.{' '}
            {own.removed ? 'Другое имя' : 'Своё имя'} можно выбрать сейчас или потом, в «Профиле».
          </span>
        </p>
        {choosing ? (
          <NameForm initial="" renameDays={own.renameDays} onSaved={() => setChoosing(false)}>{later}</NameForm>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`${quiet} text-info`} onClick={() => setChoosing(true)}>
              Выбрать имя
            </button>
            {later}
          </div>
        )}
      </div>
    </section>
  );
}
