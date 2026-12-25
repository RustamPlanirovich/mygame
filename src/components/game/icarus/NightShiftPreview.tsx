/**
 * Что «Ночная смена» даст ЭТОЙ базе (bigplan 77). Карточка обещала 95 %, а база с полным накопителем получала 75 %, и
 * узнать об этом можно было только наутро.
 */
import { DEMON_BALANCE } from '../../../core/constants/progression';
import { wholeNumber } from '../../../core/i18n/rewardLabel';
import { energyNet } from '../../../core/systems/energyBalance';
import { useAwayPreview } from '../../../features/awayPreview';
import { useGameStore } from '../../../features/gameStore';

export function NightShiftPreview() {
  const preview = useAwayPreview(true, true);
  const spare = useGameStore((s) => Math.max(0, energyNet(s).toNumber()));
  if (!preview || preview.goods === 0) return null;
  const { NIGHT_SHIFT_EFFICIENCY: best, NIGHT_SHIFT_ENERGY_PER_SECOND: fee } = DEMON_BALANCE;
  const whole = preview.efficiency >= best - 0.005;
  return (
    <div className="mt-0.5 text-xs text-content-primary">
      На вашей базе: {Math.round(preview.efficiency * 100)} %
      {whole
        ? `, ${wholeNumber(fee)} энергии/с из избытка ${wholeNumber(spare)}/с.`
        : ` — на всю смену не хватает избытка энергии: нужно ${wholeNumber(fee)}/с.`}
    </div>
  );
}
