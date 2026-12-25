import type { TradeGuildDTO } from '../../../core/gameTypes.market';
import { resourceLabel } from '../../../core/i18n/label';
import { openGlobalMarket } from '../../../features/marketNavigation';
import { formatVolume } from '../../../utils/marketApi';
import { D } from '../../../core/math/format';

const time = (at: number) => new Date(at).toLocaleString('ru-RU', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});

export function GuildDevelopmentCard({ guild }: { guild: TradeGuildDTO }) {
  const development = guild.development;
  if (!development) return null;
  const project = development.project;
  return (
    <div className="space-y-3 rounded-md border border-edge bg-surface-3 p-3">
      <div>
        <p className="text-xs text-content-muted">Вступить нельзя: это торговый партнёр, а не гильдия игроков.</p>
        <p className="text-sm text-content-secondary mt-1">
          Покупает сырьё, поставляет материалы, развивает торговые маршруты. Её заявки — на бирже, рядом с заявками игроков.
        </p>
        {!development.nextSupplyAt && <p className="mt-1 text-xs text-warning">Поставки временно приостановлены.</p>}
      </div>
      {project && (
        <div className="border-t border-edge pt-2 space-y-2">
          <p className="text-sm font-semibold text-content-primary">{project.title}</p>
          <p className="text-xs text-content-muted">{project.effect}</p>
          {project.finishAt ? <p className="text-sm text-success">Строительство до {time(project.finishAt)}</p> : (
            <div className="space-y-1">
              <p className="text-sm text-content-secondary">Собираем материалы</p>
              {project.materials.map(material => (
                <div className="flex items-center justify-between gap-3 text-sm" key={material.resource}>
                  <span className="min-w-0 flex-1">{resourceLabel(material.resource)}</span>
                  <span className="tabular-nums">{formatVolume(material.supplied)} / {formatVolume(material.required)}</span>
                  {/* Чего не хватает, то и купят: назван товар — до его продажи одно нажатие. */}
                  {D(material.supplied).lt(material.required) && (
                    <button
                      type="button"
                      className="place-link hud-touch shrink-0 text-xs"
                      onClick={() => openGlobalMarket({ resource: material.resource, side: 'sell' })}
                    >
                      Продать<span aria-hidden="true"> ▸</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      <details className="text-sm border-t border-edge pt-2">
        <summary className="cursor-pointer text-content-muted">История развития · завершено проектов: {development.completedProjects}</summary>
        <ul className="mt-2 space-y-2">
          {development.events.map((event, index) => (
            <li key={`${event.at}-${index}`} className="text-content-secondary">
              <span className="text-xs text-content-muted">{time(event.at)} · </span>{event.text}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
