/**
 * ОКНО «С ВОЗВРАЩЕНИЕМ» — что база сделала, пока игрока не было (bigplan 77).
 *
 * Показывается после десяти минут отсутствия всегда, даже если добавить нечего: молчание после ночи читалось как
 * поломка. Всё уже начислено (gameStore.creditOfflineMining), окно только рассказывает — закрыть его чем угодно
 * не значит что-то потерять. Слова и порядок — core/systems/awayText.ts.
 */

import { useMemo } from 'react';
import { useGameStore } from '../../features/gameStore';
import { followGoalLink } from '../../features/goalNavigation';
import { tellAway, type AwayAmount, type AwayRow } from '../../core/systems/awayText';
import { Modal } from '../ui';
import { GameIcon } from '../ui/icons';
import { resourceGlyph } from '../ui/icons/resourceGlyph';
import { PlaceLink } from './PlaceLink';

function Rows({ title, rows, tone, onGo }: { title: string; rows: AwayRow[]; tone?: string; onGo: () => void }) {
  if (rows.length === 0) return null;
  return (
    <section>
      <h3 className="stat-label mb-1">{title}</h3>
      <ul className={`space-y-0.5 text-sm ${tone ?? 'text-content-primary'}`}>
        {rows.map((row) => (
          <li key={row.text}>
            {row.target ? <PlaceLink target={row.target} onGo={onGo} className="min-h-11 text-left sm:min-h-0">{row.text}</PlaceLink> : row.text}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Amounts({ title, rows, tone }: { title: string; rows: AwayAmount[]; tone: string }) {
  if (rows.length === 0) return null;
  return (
    <section>
      <h3 className="stat-label mb-1">{title}</h3>
      {/* Две колонки и без своей прокрутки: список прятал половину товаров под сгибом. */}
      <ul className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
        {rows.map((row) => (
          <li
            key={row.label}
            // У политики имя длиннее товара: в половине строки оно обрывалось.
            className={`flex items-baseline gap-x-2 border-b border-edge/60 py-0.5 text-sm ${row.resource ? '' : 'flex-wrap sm:col-span-2'}`}
          >
            {row.resource && <GameIcon icon={resourceGlyph(row.resource)} />}
            <span className={`text-content-secondary ${row.resource ? 'min-w-0 truncate' : ''}`}>{row.label}</span>
            <span className="ml-auto shrink-0 text-right">
              {row.note && <span className="mr-2 text-xs text-warning">{row.note}</span>}
              <span className={`font-mono tabular-nums ${tone}`}>{row.amount}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export const OfflineMiningModal: React.FC = () => {
  // Точечные подписки: окно не должно перерисовываться на каждый тик игры.
  const report = useGameStore((s) => s.offlineMining);
  const buildings = useGameStore((s) => s.buildings);
  const close = useGameStore((s) => s.claimOfflineMining);
  const story = useMemo(
    () => (report ? tellAway(report, (id) => buildings.find((b) => b.id === id)?.name ?? 'Здание') : null),
    [report, buildings],
  );
  if (!story) return null;
  // База могла простоять всё время: «Забрать» под списком трат обещало бы то, чего нет.
  const came = story.came.length > 0;

  return (
    <Modal
      open
      onClose={close}
      size="md"
      title={story.title}
      footer={
        <div className="flex flex-wrap gap-2">
          <button type="button" data-autofocus onClick={close} className="btn-primary flex-1">
            {came ? 'Забрать' : 'Понятно'}
          </button>
          {story.storesFull && (
            <button
              type="button"
              className="btn flex-1"
              onClick={() => {
                close();
                followGoalLink({ target: { to: 'warehouse' } });
              }}
            >
              {came ? 'Забрать и открыть «Склад»' : 'Открыть «Склад»'}
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-3 p-4">
        <p className="text-sm font-semibold text-content-primary">{story.headline}</p>
        <Rows title="Стоит сейчас" rows={story.stopped} tone="text-warning" onGo={close} />
        <Amounts title="Пришло на склад" rows={story.came} tone="text-accent" />
        <Amounts title="Потрачено" rows={story.spent} tone="text-content-primary" />
        <Rows title="Случилось" rows={story.happened} onGo={close} />
        <p className="text-xs leading-relaxed text-content-muted">
          {story.foot}{' '}
          {story.night?.target && <PlaceLink target={story.night.target} onGo={close}>{story.night.text}</PlaceLink>}
        </p>
      </div>
    </Modal>
  );
};

export default OfflineMiningModal;
