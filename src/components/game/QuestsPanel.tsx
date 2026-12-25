/**
 * «ПОРУЧЕНИЯ»: готовые → в работе (bigplan 73). «Показать ▸» ведёт туда, где поручение делают.
 */
import { useState } from 'react';
import type { Quest } from '../../core/gameTypes.tutorial';
import type { Building, ResourceType } from '../../core/gameTypes';
import { D, formatHave, formatPrice } from '../../core/math/format';
import { calculateCost, calculateCreditCost, useGameStore } from '../../features/gameStore';
import { IconText } from '../ui/icons';
import { Meter } from '../ui';
import { PlaceLink } from './PlaceLink';
import { QUEST_DEFS, questOutlook, questReward, splitQuests } from '../../core/constants/quests';
import { targetSection } from '../../core/systems/goalLinks';
import { questTarget } from '../../core/systems/questTarget';
import { canOpenSection } from '../../core/systems/sectionAccess';
import { SECTION_LABEL } from '../../core/constants/sectionLabels';
import { resourceLabel } from '../../core/i18n/label';
import { plural } from '../../core/i18n/plural';
import { rewardLabel } from '../../core/i18n/rewardLabel';
import { selectChapterPrestige } from '../../core/constants/chapters';

interface QuestsPanelProps {
  quests: Quest[];
  onClaimReward?: (questId: string) => void;
}

/** Цена постройки против запасов. Отдельным компонентом: на запасы подписана одна раскрытая карточка, а не раздел. */
function BuildNeeds({ building }: { building: Building }) {
  const resources = useGameStore((s) => s.resources);
  const credits = useGameStore((s) => s.currency.credits);
  const freeTiles = useGameStore((s) => s.grid.width * s.grid.height - Object.keys(s.grid.tiles).length);

  // Та же цена, что спишет постройка: с политиками и скидкой престижа (аудит 12.2026, п. 72).
  const price = calculateCreditCost(building);
  const rows = [
    ...(price.gt(0) ? [{ label: 'Кредиты', have: credits, need: price }] : []),
    ...Object.entries(calculateCost(building)).map(([id, need]) => ({
      label: resourceLabel(id),
      have: resources[id as ResourceType]?.amount ?? D(0),
      need: D(need),
    })),
  ];

  return (
    <ul className="space-y-0.5 border-t border-edge pt-1.5 text-xs">
      {rows.map(({ label, have, need }) => (
        <li key={label} className="flex justify-between gap-2">
          <span className="text-content-secondary">{label}</span>
          <span className={`shrink-0 tabular-nums ${have.gte(need) ? 'text-success' : 'text-warning'}`}>
            {formatHave(have)} / {formatPrice(need)}
          </span>
        </li>
      ))}
      {freeTiles <= 0 && <li className="text-warning">На поле нет свободных клеток.</li>}
    </ul>
  );
}

function QuestCard({ quest, main = false, onClaim }: { quest: Quest; main?: boolean; onClaim?: () => void }) {
  const [open, setOpen] = useState(false);
  const building = useGameStore((s) => s.buildings.find((b) => b.id === quest.target));
  const done = quest.isCompleted;
  const target = done ? null : questTarget(quest);
  // Раздел ещё закрыт: ссылка оставалась голым словом «Показать», которое не нажимается (bigplan 77).
  const section = target && targetSection(target);
  const closed = useGameStore((s) => (section && !canOpenSection(s, section) ? section : null));
  const need = quest.targetAmount ?? 1;
  const have = Math.min(need, quest.currentAmount || 0);

  return (
    <div className="space-y-1.5 rounded-md border border-edge bg-surface-3 px-3 py-2">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-semibold text-content-primary">
            <IconText>{QUEST_DEFS[quest.id]?.title ?? quest.title}</IconText>
          </h4>
          <p className="text-xs text-content-secondary">
            <IconText>{QUEST_DEFS[quest.id]?.description ?? quest.description}</IconText>
          </p>
        </div>
        {done && onClaim && (
          <button type="button" className={`btn ${main ? 'btn-primary' : ''} hud-touch shrink-0`} onClick={onClaim}>
            Забрать
          </button>
        )}
      </div>
      {need > 1 && !done && (
        <div className="flex items-center gap-2">
          <Meter value={have} max={need} className="flex-1" />
          <span className="shrink-0 text-xs tabular-nums text-content-secondary">
            {have} / {need}
          </span>
        </div>
      )}
      <div className="touch-links flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span className="text-content-muted">Награда: {rewardLabel(questReward(quest))}</span>
        {closed ? (
          <span className="text-content-muted">Откроется вместе с разделом «{SECTION_LABEL[closed]}»</span>
        ) : (
          target && <PlaceLink target={target}>Показать</PlaceLink>
        )}
        {building && !done && (
          <button type="button" className="place-link" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Скрыть цену' : 'Хватает ли на постройку'}
          </button>
        )}
      </div>
      {open && !done && building && <BuildNeeds building={building} />}
    </div>
  );
}

export const QuestsPanel = ({ quests, onClaimReward }: QuestsPanelProps) => {
  const prestigeCount = useGameStore(selectChapterPrestige);
  // Поручение из будущей главы не показывается: невыполнимый пункт — это вопрос «а где это?».
  const { ready, inProgress } = splitQuests(quests, prestigeCount);
  const completed = useGameStore((s) => s.quests.completedQuests);
  const { done, total, restarts } = questOutlook(quests, completed, prestigeCount);

  return (
    <div className="space-y-4 p-3">
      {/* Готовые — первыми: за ними пришли, и это единственное место, где награду можно забрать. */}
      {ready.length > 0 && (
        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-content-primary">Готово — заберите награду</h3>
          {ready.map((quest) => (
            <QuestCard key={quest.id} quest={quest} main={ready.length === 1} onClaim={onClaimReward && (() => onClaimReward(quest.id))} />
          ))}
        </section>
      )}
      {inProgress.length > 0 && (
        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-content-primary">В работе</h3>
          {inProgress.map((quest) => (
            <QuestCard key={quest.id} quest={quest} />
          ))}
        </section>
      )}
      <p className="text-sm text-content-secondary">
        {done >= total ? (
          <>
            Все поручения выполнены. Дальше — <PlaceLink target={{ to: 'section', section: 'achievements' }}>Достижения</PlaceLink>
          </>
        ) : (
          <>
            Выполнено {done} из {total}.
            {restarts !== null && (
              <>
                {' '}
                Следующее откроется {restarts === 1 ? 'после перезапуска' : `через ${restarts} ${plural(restarts, 'перезапуск', 'перезапуска', 'перезапусков')}`}:{' '}
                <PlaceLink target={{ to: 'section', section: 'prestige' }}>Престиж</PlaceLink>
              </>
            )}
          </>
        )}
      </p>
    </div>
  );
};
