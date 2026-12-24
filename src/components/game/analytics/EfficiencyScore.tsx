/**
 * EfficiencyScore Component
 *
 * Общая оценка базы: хватает ли энергии, не переполнены ли склады, есть ли узкие места.
 * Строки «Производство» нет: в ней стояло постоянное 100 %, и пустая база получала «Отлично»
 * (аудит 12.2026, п. 168).
 */

import { memo, useMemo, type ReactNode } from 'react';
import { Gauge, Zap, Box, AlertTriangle } from 'lucide-react';
import type { LiveProduction } from '../../../hooks/useLiveProduction';
import type { Bottleneck } from '../../../core/gameTypes.analytics';
import { scoreBase } from '../../../utils/analyticsHelpers';
import { EmptyState, Panel } from '../../ui';
import { GameIcon } from '../../ui/icons';
import { UI_COLOR, UI_EXTRA, cssColor } from '../../../core/tuning/colorParams';

interface ScoreBarProps {
  label: string;
  value: number;
  icon: ReactNode;
  color: string;
}

/**
 * Полоса использует `.meter` из дизайн-системы, но заливку красит вручную:
 * `Meter` умеет только четыре семантических тона, а здесь непрерывная шкала из
 * пяти цветов (getScoreColor), и подменять её на три тона значило бы потерять
 * информацию, которую сейчас видит игрок.
 */
const ScoreBar = memo(function ScoreBar({ label, value, icon, color }: ScoreBarProps) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0">{icon}</span>
          <span className="truncate text-cyber-gray-300">{label}</span>
        </div>
        <span className="shrink-0 tabular-nums" style={{ color }}>{value.toFixed(0)}%</span>
      </div>
      <div className="meter">
        <div
          className="meter-fill"
          style={{
            width: `${value}%`,
            backgroundColor: color,
          }}
        />
      </div>
    </div>
  );
});

/*
 * Пять тонов оценки — ссылки на палитру интерфейса (CSS-переменные), а не hex: цвета правит
 * администратор, и правка должна дойти до открытой панели без перерисовки. Строки собраны один
 * раз — они не меняются, меняется значение переменной.
 */
const SCORE_COLORS = {
  excellent: cssColor(UI_COLOR.mint[400]),
  good: cssColor(UI_EXTRA.lime),
  fair: cssColor(UI_EXTRA.yellow),
  poor: cssColor(UI_COLOR.amber[500]),
  critical: cssColor(UI_COLOR.rose[400]),
} as const;

/** Подложка кольца — поверхность панели. */
const RING_TRACK_COLOR = 'var(--surface-2)';

function getScoreColor(score: number) {
  if (score >= 80) return SCORE_COLORS.excellent;
  if (score >= 60) return SCORE_COLORS.good;
  if (score >= 40) return SCORE_COLORS.fair;
  if (score >= 20) return SCORE_COLORS.poor;
  return SCORE_COLORS.critical;
}

function getScoreLabel(score: number) {
  if (score >= 90) return 'Отлично';
  if (score >= 75) return 'Хорошо';
  if (score >= 50) return 'Средне';
  if (score >= 25) return 'Плохо';
  return 'Критично';
}

interface EfficiencyScoreProps {
  live: LiveProduction;
  bottlenecks: readonly Bottleneck[];
}

export const EfficiencyScore = memo(function EfficiencyScore({ live, bottlenecks }: EfficiencyScoreProps) {
  const score = useMemo(() => {
    const { energyProduction, energyConsumption, energyDemonRent, energyOther } = live.state;
    const consumption = energyConsumption.add(energyDemonRent).add(energyOther.max(0));
    return scoreBase(live.graph, { production: energyProduction, consumption }, bottlenecks);
  }, [live, bottlenecks]);

  if (!score) {
    return (
      <Panel title="Эффективность" icon={<Gauge className="h-5 w-5" />}>
        <EmptyState title="Оценивать пока нечего" hint="Постройте первые здания и дайте им энергию." />
      </Panel>
    );
  }

  const efficiencyScore = score.total;
  const scoreColor = getScoreColor(efficiencyScore);
  const critical = bottlenecks.some((b) => b.severity === 'critical');

  return (
    <Panel title="Эффективность" icon={<Gauge className="h-5 w-5" />}>
      {/*
        Кольцо и шкалы — в столбик. При `lg:grid-cols-2` на десктопе кольцо шириной
        192px и четыре шкалы делили 400 пикселей панели пополам, и подписи шкал
        («Без узких мест») наезжали на цифры.
      */}
      <div className="space-y-4">
        {/* Score Circle */}
        <div className="flex flex-col items-center">
          <div className="relative h-48 w-48">
            <svg className="h-full w-full -rotate-90 transform">
              <circle cx="96" cy="96" r="80" fill="none" stroke={RING_TRACK_COLOR} strokeWidth="16" />
              <circle
                cx="96"
                cy="96"
                r="80"
                fill="none"
                stroke={scoreColor}
                strokeWidth="16"
                strokeDasharray={`${(efficiencyScore / 100) * 502.4} 502.4`}
                strokeLinecap="round"
                className="transition-all duration-1000"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-4xl font-bold" style={{ color: scoreColor }}>
                {efficiencyScore.toFixed(0)}%
              </span>
              <span className="mt-1 text-sm text-cyber-gray-400">
                {getScoreLabel(efficiencyScore)}
              </span>
            </div>
          </div>
        </div>

        {/* Breakdown Bars */}
        <div className="space-y-4">
          <ScoreBar
            label="Энергия"
            value={score.energy}
            icon={<Zap className="h-4 w-4 text-yellow-400" />}
            color={getScoreColor(score.energy)}
          />
          <ScoreBar
            label="Хранилища"
            value={score.storage}
            icon={<Box className="h-4 w-4 text-blue-400" />}
            color={getScoreColor(score.storage)}
          />
          <ScoreBar
            label="Без узких мест"
            value={score.bottlenecks}
            icon={<AlertTriangle className="h-4 w-4 text-red-400" />}
            color={getScoreColor(score.bottlenecks)}
          />
        </div>
      </div>

      {/* Tips based on lowest score */}
      <div className="mt-4 rounded-lg bg-cyber-gray-900/50 p-3">
        <h4 className="mb-1.5 text-xs font-medium text-cyber-gray-300">
          <GameIcon icon="💡" /> Рекомендации
        </h4>
        <ul className="space-y-1 text-2xs leading-relaxed text-cyber-gray-400">
          {score.energy < 80 && (
            <li>• Постройте больше электростанций или оптимизируйте потребление</li>
          )}
          {score.storage < 80 && (
            <li>• Часть складов полна, и выпуск пропадает: расширьте их, продайте излишек или пустите в дело</li>
          )}
          {(score.bottlenecks < 80 || critical) && (
            <li>• Не хватает сырья — что именно и сколько, написано на вкладке «Узкие места»</li>
          )}
          {/* Похвала рядом с «1 критично» выглядела насмешкой (bigplan 73). */}
          {efficiencyScore >= 90 && !critical && (
            <li><GameIcon icon="✨" /> Отличная работа! Ваше производство работает эффективно!</li>
          )}
        </ul>
      </div>
    </Panel>
  );
});
