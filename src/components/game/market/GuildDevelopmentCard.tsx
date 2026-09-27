import type { TradeGuildDTO } from '../../../core/gameTypes.market';
import { resourceLabel } from '../../../core/i18n/label';
import { formatVolume } from '../../../utils/marketApi';
import { GameIcon } from '../../ui/icons';

const time = (at: number) => new Date(at).toLocaleString('ru-RU', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});

export function GuildDevelopmentCard({ guild }: { guild: TradeGuildDTO }) {
  const development = guild.development;
  if (!development) return null;
  const project = development.project;
  return (
    <div className="rounded border border-gray-600 bg-gray-800 p-4 space-y-3">
      <div>
        <div className="font-bold flex items-center gap-2">
          <GameIcon icon="🏰" /> {guild.name} <span className="text-purple-400">[{guild.tag}]</span>
        </div>
        <p className="text-sm text-gray-400">Закрытая торговая гильдия · Уровень {guild.level}</p>
        <p className="text-sm text-gray-300 mt-1">Покупаем сырьё, поставляем материалы, развиваем торговые маршруты. Заявки доступны на общей бирже.</p>
      </div>
      <p className="text-xs text-gray-400">
        {development.nextSupplyAt
          ? `Следующее обновление партий: ${time(development.nextSupplyAt)}`
          : 'Поставки временно приостановлены'}
      </p>
      {project && (
        <div className="border-t border-gray-700 pt-2 space-y-2">
          <p className="font-medium">{project.title}</p>
          <p className="text-xs text-gray-400">{project.effect}</p>
          {project.finishAt ? <p className="text-sm text-green-400">Строительство до {time(project.finishAt)}</p> : (
            <div className="space-y-1">
              <p className="text-sm text-gray-300">Собираем материалы</p>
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
      <details className="text-sm border-t border-gray-700 pt-2">
        <summary className="cursor-pointer text-gray-400">История развития · завершено проектов: {development.completedProjects}</summary>
        <ul className="mt-2 space-y-2">
          {development.events.map((event, index) => (
            <li key={`${event.at}-${index}`} className="text-gray-300">
              <span className="text-xs text-gray-500">{time(event.at)} · </span>{event.text}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
