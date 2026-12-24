import { useMemo, useState } from 'react';
import { useGameStore } from '../../features/gameStore';
import { formatNumber } from '../../core/math/format.ts';
import type { PolicyId, PolicyCategory } from '../../core/gameTypes';
import { POLICIES, canActivatePolicy, getPoliciesByCategory } from '../../core/constants/policies';
import { HANDLED_SPECIAL_EFFECTS } from '../../core/production/policyEffects';
import { policyEffectLines, policyOffHint, policyPriceText, policyStartQuestion } from '../../core/systems/policyCard';
import { askConfirm } from '../../features/confirmStore';
import { Landmark, Info, XCircle } from 'lucide-react';
import { notify } from '../../utils/notifications';
import { technologyLabel } from '../../core/i18n/label';
import { formatTimeRemaining } from '../../utils/contractHelpers';
import { secondsUntilBroke } from '../../core/systems/influenceReserve';
import { useInfluenceFlow } from './useInfluenceFlow';
import { GameIcon, IconText } from '../ui/icons';

const CATEGORY_LABELS: Record<PolicyCategory, string> = {
  production: '🏭 Производственные',
  energy: '⚡ Энергетические',
  economic: '💰 Экономические',
  science: '🔬 Научные',
  military: '⚔️ Военные',
  space: '🚀 Космические',
  special: '✨ Специальные',
};

const CATEGORY_ORDER: PolicyCategory[] = ['production', 'energy', 'economic', 'science', 'military', 'space', 'special'];

export function PoliticsPanel() {
  const politics = useGameStore((s) => s.politics);
  const currency = useGameStore((s) => s.currency);
  const research = useGameStore((s) => s.research);
  const activatePolicy = useGameStore((s) => s.activatePolicy);
  const deactivatePolicy = useGameStore((s) => s.deactivatePolicy);
  
  const [selectedCategory, setSelectedCategory] = useState<PolicyCategory>('production');
  const [expandedPolicyId, setExpandedPolicyId] = useState<PolicyId | null>(null);

  const influence = useMemo(() => Number(currency.influence.toString()), [currency.influence]);
  
  const activePolicies = useMemo(() => {
    return politics.activePolicies.map(id => POLICIES[id]).filter(Boolean);
  }, [politics.activePolicies]);
  
  // Приход и содержание — те же, что в тике: по ним же он предупредит и отключит (п. 165).
  const { income, upkeep: totalUpkeep, secondsLeft } = useInfluenceFlow();
  /** На сколько хватит влияния, если включить ещё и эту политику. `null` — хватит насовсем. */
  const secondsWith = (cost: number, upkeep: number) =>
    secondsUntilBroke(influence - cost, income, totalUpkeep + upkeep);

  const categorizedPolicies = useMemo(() => {
    return getPoliciesByCategory(selectedCategory);
  }, [selectedCategory]);

  const handleActivate = async (policyId: PolicyId) => {
    const check = canActivatePolicy(
      policyId,
      influence,
      research.technologies,
      politics.activePolicies,
      politics.maxActivePolicies
    );
    
    if (!check.can) {
      notify.warning(check.reason || 'Невозможно активировать политику');
      return;
    }
    // Политика за 200 влияния, которой хватит на секунду, включалась молча (bigplan 71).
    const policy = POLICIES[policyId];
    const question = policyStartQuestion({
      policy,
      influence,
      secondsLeft: secondsWith(policy.influenceCost, policy.influenceUpkeep),
      activeCount: politics.activePolicies.length,
    });
    if (question && !(await askConfirm({ ...question, type: 'warning' }))) return;
    activatePolicy(policyId);
  };

  const handleDeactivate = (policyId: PolicyId) => {
    deactivatePolicy(policyId);
  };

  const toggleExpand = (policyId: PolicyId) => {
    setExpandedPolicyId(expandedPolicyId === policyId ? null : policyId);
  };

  return (
    <div className="h-full flex flex-col bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
      {/* Header */}
      <div className="p-3 border-b border-slate-700 bg-slate-800/50">
        <div className="flex items-center gap-2 mb-2">
          <Landmark className="w-5 h-5 text-purple-400" />
          <h2 className="text-lg font-bold text-white">Политика</h2>
        </div>
        
        {/* Stats */}
        <div className="grid grid-cols-4 gap-1.5 text-[10px]">
          <div className="bg-slate-700/50 rounded px-2 py-1.5">
            <div className="text-slate-400">Влияние</div>
            <div className="text-purple-300 font-bold">{formatNumber(influence)}</div>
          </div>
          <div className="bg-slate-700/50 rounded px-2 py-1.5">
            <div className="text-slate-400">Приход/с</div>
            <div className="text-green-300 font-bold">+{formatNumber(income)}</div>
          </div>
          <div className="bg-slate-700/50 rounded px-2 py-1.5">
            <div className="text-slate-400">Активных</div>
            <div className="text-blue-300 font-bold">{politics.activePolicies.length} / {politics.maxActivePolicies}</div>
          </div>
          <div className="bg-slate-700/50 rounded px-2 py-1.5">
            <div className="text-slate-400">Расход/с</div>
            <div className="text-red-300 font-bold">-{formatNumber(totalUpkeep)}</div>
          </div>
        </div>
        {totalUpkeep > 0 && (
          <p className={`mt-1.5 text-[10px] ${secondsLeft === null ? 'text-slate-400' : 'text-orange-300'}`}>
            {secondsLeft === null
              ? 'Приход покрывает содержание: политики работают, пока вы их не отключите.'
              : `Влияния хватит на ${formatTimeRemaining(secondsLeft)}. На нуле все политики отключатся, включать их придётся вручную.`}
          </p>
        )}
      </div>

      {/* Active Policies */}
      {activePolicies.length > 0 && (
        <div className="p-4 border-b border-slate-700 bg-slate-800/30">
          <h3 className="text-sm font-bold text-green-400 mb-2"><GameIcon icon="✓" /> Активные политики</h3>
          <div className="space-y-2">
            {activePolicies.map(policy => (
              <div key={policy.id} className="bg-green-900/20 border border-green-700/50 rounded p-2">
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <div className="text-white font-semibold text-sm">{policy.name}</div>
                    <div className="text-green-300 text-xs">-{policy.influenceUpkeep}/сек</div>
                  </div>
                  <button
                    onClick={() => handleDeactivate(policy.id)}
                    className="px-2 py-1 bg-red-600 hover:bg-red-700 rounded text-white text-xs transition-colors"
                    title={`Деактивировать. ${policyOffHint(policy)}`}
                    aria-label={`Деактивировать «${policy.name}»`}
                  >
                    <XCircle className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Category Tabs */}
      <div className="flex gap-1 p-1.5 bg-slate-800/50 border-b border-slate-700 overflow-x-auto">
        {CATEGORY_ORDER.map(category => (
          <button
            key={category}
            onClick={() => setSelectedCategory(category)}
            className={`px-2 py-1 rounded text-[10px] font-medium transition-colors whitespace-nowrap ${
              selectedCategory === category
                ? 'bg-purple-600 text-white'
                : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
            }`}
          >
            {CATEGORY_LABELS[category]}
          </button>
        ))}
      </div>

      {/* Policies List */}
      <div className="flex-1 overflow-y-auto p-4">
        <div className="space-y-2">
          {categorizedPolicies.map(policy => {
            const isActive = politics.activePolicies.includes(policy.id);
            const check = canActivatePolicy(
              policy.id,
              influence,
              research.technologies,
              politics.activePolicies,
              politics.maxActivePolicies
            );
            const isExpanded = expandedPolicyId === policy.id;
            const lasts = secondsWith(policy.influenceCost, policy.influenceUpkeep);
            
            // Check if prerequisites are met
            const prerequisitesMet = !policy.prerequisites || policy.prerequisites.every(
              techId => research.technologies[techId]
            );
            
            return (
              <div
                key={policy.id}
                className={`border rounded-lg transition-all ${
                  isActive
                    ? 'bg-green-900/20 border-green-600/50'
                    : prerequisitesMet
                      ? 'bg-slate-800/50 border-slate-600 hover:border-slate-500'
                      : 'bg-slate-900/50 border-slate-700 opacity-50'
                }`}
              >
                <div className="p-3">
                  {/* Header */}
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <h4 className={`font-semibold ${isActive ? 'text-green-300' : 'text-white'}`}>
                          {policy.name}
                        </h4>
                        {isActive && <span className="text-xs text-green-400"><GameIcon icon="✓" /></span>}
                      </div>
                      <p className="text-sm text-slate-300 mt-1"><IconText>{policy.description}</IconText></p>
                    </div>
                    <button
                      onClick={() => toggleExpand(policy.id)}
                      className="p-1 hover:bg-slate-700 rounded transition-colors"
                      title={isExpanded ? 'Скрыть подробности' : 'Подробности: что требуется и чем рискуете'}
                    >
                      <Info className="w-4 h-4 text-slate-400" />
                    </button>
                  </div>

                  {/* Expanded Details */}
                  {isExpanded && (
                    <div className="mt-3 pt-3 border-t border-slate-700 space-y-2 text-xs">
                      <div>
                        <span className="text-slate-400">Категория:</span>
                        <span className="text-white ml-2">{CATEGORY_LABELS[policy.category]}</span>
                      </div>
                      {policy.prerequisites && policy.prerequisites.length > 0 && (
                        <div>
                          <span className="text-slate-400">Требуется:</span>
                          <div className="ml-2 mt-1 space-y-1">
                            {policy.prerequisites.map(techId => (
                              <div
                                key={techId}
                                className={research.technologies[techId] ? 'text-green-400' : 'text-red-400'}
                              >
                                <IconText>{research.technologies[techId] ? '✓' : '✗'}</IconText> {technologyLabel(techId)}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      
                      {policy.risks && policy.risks.length > 0 && (
                        <div>
                          <span className="text-orange-400"><GameIcon icon="⚠" /> Риски:</span>
                          <div className="ml-2 mt-1 text-orange-300">
                            {policy.risks.join(', ')}
                          </div>
                        </div>
                      )}
                      
                      {/* Эффект без обработчика в шаге: купить его за влияние нельзя дать молча. */}
                      {policy.effects.specialEffect && !HANDLED_SPECIAL_EFFECTS.has(policy.effects.specialEffect) && (
                        <span
                          className="badge badge-warning align-middle"
                          title="Этот эффект пока не влияет на игру. Числовые множители политики работают."
                        >
                          особый эффект не реализован
                        </span>
                      )}
                    </div>
                  )}

                  {/* Action Button */}
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <div className="text-xs space-y-1">
                      {policyEffectLines(policy).map((line) => (
                        <div key={line.text} className={line.good ? 'text-green-300' : 'text-yellow-300'}>
                          {line.text}
                        </div>
                      ))}
                      {/* Цена — до нажатия: раньше она пряталась за значком подробностей (bigplan 71). */}
                      <div className="text-purple-300">{policyPriceText(policy)}</div>
                      {isActive && <div className="text-slate-400">{policyOffHint(policy)}</div>}
                      {/* Подсказка при наведении на серую кнопку: на телефоне её не увидеть никак (bigplan 73). */}
                      {!isActive && !check.can && <div className="text-red-300">{check.reason}</div>}
                      {!isActive && check.can && lasts !== null && (
                        <div className="text-orange-300">
                          Влияния хватит на {formatTimeRemaining(lasts)}
                        </div>
                      )}
                    </div>
                    
                    {isActive ? (
                      <button
                        onClick={() => handleDeactivate(policy.id)}
                        className="px-4 py-1.5 bg-red-600 hover:bg-red-700 rounded text-white text-sm font-medium transition-colors"
                        title={policyOffHint(policy)}
                      >
                        Деактивировать
                      </button>
                    ) : (
                      <button
                        onClick={() => handleActivate(policy.id)}
                        disabled={!check.can}
                        className={`px-4 py-1.5 rounded text-sm font-medium transition-colors ${
                          check.can
                            ? 'bg-purple-600 hover:bg-purple-700 text-white'
                            : 'bg-slate-700 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        Активировать
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
