import type { TradeGuildDTO } from '../../../core/gameTypes.market';
import { resourceLabel } from '../../../core/i18n/label';
import { formatVolume } from '../../../utils/marketApi';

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
        <p className="text-xs text-content-muted">Закрытая торговая гильдия · уровень {guild.level}</p>
        <p className="text-sm text-content-secondary mt-1">Покупаем сырьё, поставляем материалы, развиваем торговые маршруты. Заявки доступны на общей бирже.</p>
      </div>
      <p className="text-xs text-content-muted">
        {development.nextSupplyAt
          ? `Следующее обновление партий: ${time(development.nextSupplyAt)}`
          : 'Поставки временно приостановлены'}
      </p>
      {project && (
        <div className="border-t border-edge pt-2 space-y-2">
          <p className="text-sm font-semibold text-content-primary">{project.title}</p>
          <p className="text-xs text-content-muted">{project.effect}</p>
          {project.finishAt ? <p className="text-sm text-success">Строительство до {time(project.finishAt)}</p> : (
            <div className="space-y-1">
              <p className="text-sm text-content-secondary">Собираем материалы</p>
              {project.materials.map(material => (
                <div className="flex justify-between gap-3 text-sm" key={material.resource}>
                  <span>{resourceLabel(material.resource)}</span>
                  <span>{formatVolume(material.supplied)} / {formatVolume(material.required)}</span>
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
