/**
 * «ЭНЕРГИЯ И ЭКОЛОГИЯ» одним разделом (bigplan 73): баланс → кто вырабатывает → кто ест → мусор и чем его убрать.
 */
import { BaseOnlyNote } from './BaseOnlyNote';
import { EnergyBalancePanel } from './EnergyBalancePanel';
import { EnergyFlows } from './EnergyFlows';
import { PollutionPanel } from './PollutionPanel';

export function PowerSection() {
  return (
    <div className="space-y-3 p-3">
      <BaseOnlyNote what="Энергия" />
      <EnergyBalancePanel />
      <EnergyFlows />
      <PollutionPanel />
    </div>
  );
}
