/**
 * «АРТЕФАКТЫ»: места → надетые → остальные. Раздел был последним «чужим»: свой фиолетовый, карточки подпрыгивали под
 * мышью, а «Экипировать», «Снять» и «Улучшить» были залиты тремя цветами сразу (bigplan 77).
 */
import { useState } from 'react';
import type { Artifact, ArtifactRarity } from '../../core/gameTypes';
import { formatPrice } from '../../core/math/format';
import { useGameStore } from '../../features/gameStore';
import {
  ARTIFACT_RARITY_CONFIGS,
  calculateUsedSlots,
  canEquipArtifact,
  getEffectDescription,
  getEffectMultiplier,
  getRarityName,
  getUpgradeCost,
} from '../../utils/artifactHelpers';
import { ActionButton, Meter } from '../ui';
import { IconText } from '../ui/icons';
import { PlaceLink } from './PlaceLink';

/** От редких к обычным: так же идут и карточки, и выбор над ними. */
const RARITIES: readonly ArtifactRarity[] = ['mythic', 'legendary', 'epic', 'rare', 'common'];

/** Колонки — по ширине ПАНЕЛИ, а не окна (аудит 12.2026, п. 185): `md:` смотрит на экран, и карточки сжимались до ста пикселей. */
const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-2';

function ArtifactCard({ artifact, equipped }: { artifact: Artifact; equipped: boolean }) {
  const artifacts = useGameStore((s) => s.artifacts);
  const credits = useGameStore((s) => s.currency.credits);
  const qp = useGameStore((s) => s.prestige.availableQuantumPoints);
  const ap = useGameStore((s) => s.ascension.ascensionPoints);
  const equip = useGameStore((s) => s.equipArtifact);
  const unequip = useGameStore((s) => s.unequipArtifact);
  const upgrade = useGameStore((s) => s.upgradeArtifact);

  const color = ARTIFACT_RARITY_CONFIGS[artifact.rarity].color;
  const multiplier = getEffectMultiplier(artifact);
  const maxed = artifact.level >= artifact.maxLevel;
  const cost = getUpgradeCost(artifact);
  const price = [`${formatPrice(cost.credits)} ₡`, cost.qp && `${formatPrice(cost.qp)} QP`, cost.ap && `${formatPrice(cost.ap)} AP`].filter(Boolean);
  const lack = [
    credits.lt(cost.credits) && `${formatPrice(cost.credits.sub(credits))} ₡`,
    cost.qp?.gt(qp) && `${formatPrice(cost.qp.sub(qp))} QP`,
    cost.ap?.gt(ap) && `${formatPrice(cost.ap.sub(ap))} AP`,
  ].filter(Boolean);
  const fits = equipped || canEquipArtifact(artifact, artifacts.equipped, artifacts.discovered, artifacts.maxSlots);

  return (
    <article className="flex flex-col gap-1.5 rounded-md border bg-surface-2 p-2.5 text-xs text-content-secondary" style={{ borderColor: color }}>
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="min-w-0 text-sm font-semibold text-content-primary">{artifact.name}</h4>
        <span className="shrink-0 font-semibold" style={{ color }}>
          {getRarityName(artifact.rarity)}
        </span>
      </div>
      {artifact.description && (
        <p>
          <IconText>{artifact.description}</IconText>
        </p>
      )}
      <ul className="text-content-primary">
        {artifact.effects.map((effect, i) => (
          <li key={i}>
            {getEffectDescription(effect)}
            {artifact.level > 0 && ` (×${multiplier.toFixed(1)})`}
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2 text-content-muted">
        <Meter value={artifact.level} max={artifact.maxLevel} className="flex-1" />
        <span className="shrink-0 tabular-nums">
          уровень {artifact.level} из {artifact.maxLevel} · мест {artifact.slotsRequired}
        </span>
      </div>
      {!maxed && <p className="text-content-muted">Улучшение: {price.join(' · ')}</p>}
      <div className="mt-auto flex flex-wrap items-start gap-1.5">
        {equipped ? (
          <ActionButton onClick={() => unequip(artifact.id)}>Снять</ActionButton>
        ) : (
          <ActionButton onClick={() => equip(artifact.id)} reason={fits ? null : 'Нет свободных мест.'}>
            Надеть
          </ActionButton>
        )}
        {!maxed && (
          <ActionButton onClick={() => upgrade(artifact.id)} reason={lack.length > 0 ? `Не хватает: ${lack.join(', ')}.` : null}>
            Улучшить
          </ActionButton>
        )}
      </div>
    </article>
  );
}

export function ArtifactsPanel() {
  const artifacts = useGameStore((s) => s.artifacts);
  const [filter, setFilter] = useState<ArtifactRarity | 'all'>('all');

  // Слоты, фильтр и пустой инвентарь — с первой находки (bigplan 77): раздел начинался с них, а откуда артефакты
  // берутся, было написано у нижнего края.
  if (artifacts.discovered.length === 0) {
    return (
      <section className="space-y-2 p-3 text-sm text-content-secondary">
        <h3 className="font-semibold text-content-primary">Как получить артефакты</h3>
        <ul className="space-y-2">
          <li>
            Семь Древних Артефактов находят в аномалиях экспедиций, когда открыта галактика «Древние Руины».{' '}
            <PlaceLink target={{ to: 'section', section: 'expedition' }}>Экспедиция</PlaceLink>
          </li>
          <li>
            Остальные — в процедурных галактиках, с шансом 5–20%. Сами эти галактики открываются после третьего вознесения.{' '}
            <PlaceLink target={{ to: 'section', section: 'galaxies' }}>Галактики</PlaceLink>
          </li>
        </ul>
      </section>
    );
  }

  const worn = artifacts.discovered.filter((a) => artifacts.equipped.includes(a.id));
  const spare = artifacts.discovered
    .filter((a) => !artifacts.equipped.includes(a.id))
    .sort((a, b) => RARITIES.indexOf(a.rarity) - RARITIES.indexOf(b.rarity));
  const present = RARITIES.filter((rarity) => spare.some((a) => a.rarity === rarity));
  // Последний редкий надели — выбор указывал бы на пустоту, хотя остальные артефакты есть.
  const chosen = filter !== 'all' && present.includes(filter) ? filter : 'all';
  const shown = spare.filter((a) => chosen === 'all' || a.rarity === chosen);
  const used = calculateUsedSlots(artifacts.discovered, artifacts.equipped);

  return (
    <div className="space-y-4 p-3">
      <section className="space-y-1 text-xs text-content-muted">
        <p className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-semibold text-content-primary">
            Занято мест {used} из {artifacts.maxSlots}
          </span>
          <span>
            найдено {artifacts.totalFound} · улучшено {artifacts.totalUpgraded}
          </span>
        </p>
        <Meter value={used} max={artifacts.maxSlots} />
        <p>Ещё одно место — за каждые 5 вознесений.</p>
      </section>

      {worn.length > 0 && (
        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-content-primary">Надеты</h3>
          <div className={GRID}>
            {worn.map((a) => (
              <ArtifactCard key={a.id} artifact={a} equipped />
            ))}
          </div>
        </section>
      )}

      <section className="space-y-1.5">
        <h3 className="text-sm font-semibold text-content-primary">{worn.length > 0 ? 'Остальные' : 'Найденные'}</h3>
        {present.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {(['all', ...present] as const).map((id) => (
              <button key={id} type="button" aria-pressed={chosen === id} onClick={() => setFilter(id)} className="btn hud-touch px-2 py-1 text-xs">
                {id === 'all' ? 'Все' : getRarityName(id)}
              </button>
            ))}
          </div>
        )}
        {spare.length === 0 ? (
          <p className="text-xs text-content-muted">Все найденные артефакты надеты.</p>
        ) : (
          <div className={GRID}>
            {shown.map((a) => (
              <ArtifactCard key={a.id} artifact={a} equipped={false} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
