/**
 * ОТКРЫТ ЛИ РАЗДЕЛ СЕЙЧАС (bigplan 71).
 *
 * Меню это знало, а ссылки со всего экрана — нет: «Достижения» в профиле, «Открыть биржу» на
 * плашке, ₡ в шапке вели в запертый раздел, и вместо него молча открывалось общее меню. Теперь
 * правило одно на меню, ссылки и сторожа панели: закрытое не предлагаем.
 *
 * Глава и шаги первого забега — `isSectionOpen`; здесь то, что открывают события партии.
 */

import type { GameState } from '../gameTypes';
import type { PanelSectionId } from '../../features/uiStore';
import { chapterPrestigeOf, isSectionOpen, type ChapterEvidence } from '../constants/chapters';

export type SectionAccessState = ChapterEvidence & Pick<GameState, 'scenario' | 'daily' | 'npcTrader' | 'icarus'>;

/** `prestige` передают, когда разделов проверяют много сразу: глава на всех одна, а считается по уликам. */
export function canOpenSection(
  state: SectionAccessState,
  section: PanelSectionId,
  prestige: number = chapterPrestigeOf(state),
): boolean {
  /*
   * В забеге карты дня раздел открыт с первой секунды: в нём часы, пик и дорога назад. Цели в
   * свежем слоте идут с нуля, и до десятого шага игрок не видел ни одного из трёх.
   */
  if (section === 'daily' && state.daily.day !== null) return true;
  // Торговца открывает сцена знакомства, а не глава; архива нет, пока в нём нечего читать.
  if (section === 'trader' && !state.npcTrader.met) return false;
  if (section === 'archive' && state.icarus.archive.length === 0 && state.icarus.log.length === 0) return false;
  return isSectionOpen(section, prestige, state.scenario);
}
