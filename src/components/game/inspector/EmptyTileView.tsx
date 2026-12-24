/**
 * Пустая клетка в «Зданиях»: что под ней и кнопка в каталог для неё же (bigplan 73).
 *
 * Обычно пустую клетку сразу показывает «Строительство», сюда попадают, перейдя в «Здания» с выбранной
 * клеткой. Экран звал к кнопке «ВЫБРАТЬ», которой в игре нет, и ставил здание сам, мимо общего вопроса
 * «вне энергосети — всё равно?».
 */
import { useUiStore } from '../../../features/uiStore';
import type { DepositType } from '../../../core/gameTypes';
import { depositLabel } from '../../../core/i18n/label';
import { D, formatNumber, formatPercent } from '../../../core/math/format';
import type { DepositInfo } from './model';

export function EmptyTileView({ deposit, depositInfo }: { deposit: DepositType | undefined; depositInfo: DepositInfo | null }) {
  const open = useUiStore((s) => s.open);
  return (
    <div className="space-y-3 text-sm text-content-secondary">
      <p>
        Пустая клетка.{' '}
        {!deposit
          ? 'Жилы под ней нет.'
          : depositInfo?.exhausted
            ? `Жила «${depositLabel(deposit)}» выработана: добывать здесь нечего.`
            : `Жила «${depositLabel(deposit)}»${
                depositInfo ? `, запас ${formatNumber(D(depositInfo.left))} (${formatPercent(depositInfo.ratio, 0)})` : ''
              }.`}
      </p>
      <button type="button" className="btn btn-primary btn-block hud-touch" onClick={() => open('build')}>
        Выбрать, что построить
      </button>
    </div>
  );
}
