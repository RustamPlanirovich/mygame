/**
 * CreditScore - Компонент отображения кредитного рейтинга
 */


import { memo } from 'react';
import { UI_COLOR, UI_EXTRA, cssColor } from '../../../core/tuning/colorParams';
import {
  getCreditScoreCategory,
  getCreditScoreCategoryName,
  getCreditScoreColor,
} from '../../../core/gameTypes.finance';
import { getAvailableLoanProducts, interestRateModifier, LOAN_PRODUCTS } from '../../../core/constants/funds';

interface CreditScoreProps {
  score: number;
  compact?: boolean;
}

// memo: родительская FinancePanel рендерится на каждый тик. Пропсы — примитивы,
// поэтому стандартного поверхностного сравнения достаточно.
export const CreditScore = memo(CreditScoreImpl);

function CreditScoreImpl({ score, compact = false }: CreditScoreProps) {
  const category = getCreditScoreCategory(score);
  const categoryName = getCreditScoreCategoryName(category);
  const color = getCreditScoreColor(category);

  // Та же формула, по которой банк считает ставку: своя таблица здесь врала (аудит 12.2026, п. 194).
  const ratePercent = Math.round((interestRateModifier(score) - 1) * 100);

  const normalizedScore = ((score - 300) / (850 - 300)) * 100;

  if (compact) {
    return (
      <div className="flex items-center gap-2">
        <div
          className="w-3 h-3 rounded-full"
          style={{ backgroundColor: color }}
        />
        {/* Без подписи число рядом с монеткой читалось как «600 кредитов» (bigplan 71). */}
        <span className="text-xs text-slate-400">Рейтинг</span>
        <span className="font-mono font-bold tabular-nums" style={{ color }}>
          {score}
        </span>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="flex items-center justify-between mb-3">
        <h4 className="stat-label">Кредитный рейтинг</h4>
        <div className="text-right">
          <div className="font-mono text-2xl font-bold tabular-nums" style={{ color }}>
            {score}
          </div>
          <div className="text-sm" style={{ color }}>
            {categoryName}
          </div>
        </div>
      </div>

      {/*
        Шкала рейтинга не выражается через <Meter>: у неё есть радужная подложка,
        отдельный маркер позиции и цвет заливки, который приходит из
        getCreditScoreColor() как произвольный hex — а Meter принимает только
        фиксированный набор тонов. Поэтому дорожка рисуется вручную.
      */}
      <div className="relative h-3 bg-slate-700 rounded-full overflow-hidden">
        {/* Градиентный фон */}
        <div
          className="absolute inset-0"
          style={{
            // Те же ступени палитры, что и цвета рейтинга: перекрашиваются из редактора игры.
            background: `linear-gradient(to right, ${cssColor(UI_COLOR.rose[400])}, ${cssColor(UI_COLOR.amber[500])}, ${cssColor(UI_EXTRA.yellow)}, ${cssColor(UI_EXTRA.lime)}, ${cssColor(UI_COLOR.mint[400])})`,
            opacity: 0.3,
          }}
        />

        {/* Индикатор */}
        <div
          className="absolute top-0 h-full w-1 bg-white shadow-elev-3"
          style={{
            left: `${normalizedScore}%`,
            transform: 'translateX(-50%)',
          }}
        />

        {/* Заполнение */}
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{
            width: `${normalizedScore}%`,
            backgroundColor: color,
          }}
        />
      </div>

      <div className="flex justify-between text-xs text-slate-500 mt-1">
        <span>Плохой</span>
        <span>Удовл.</span>
        <span>Хороший</span>
        <span>Отличный</span>
      </div>

      {/* Влияние на ставки */}
      <div className="mt-3 text-sm text-slate-400">
        <div className="flex justify-between">
          <span>Доступные кредиты:</span>
          <span className="font-mono tabular-nums text-white">
            {getAvailableLoanProducts(score).length} из {LOAN_PRODUCTS.length}
          </span>
        </div>
        <div className="flex justify-between mt-1">
          <span>Модификатор ставки:</span>
          <span className={`font-mono tabular-nums ${ratePercent < 0 ? 'text-green-400' : ratePercent > 0 ? 'text-red-400' : 'text-white'}`}>
            {ratePercent > 0 ? '+' : ''}{ratePercent}%
          </span>
        </div>
      </div>
    </div>
  );
}
