/**
 * Названия разделов, которые открывают главы, — те же, что в меню.
 *
 * Меню держит подписи рядом с компонентами (SidePanel.tsx), и ядру их взять негде, а назвать раздел
 * надо карточке цели, окну новой главы и вопросу «Вознестись?» (bigplan 71). Полноту сторожит
 * `chapters.test.ts`: новый раздел главы без подписи красит тест.
 */
import type { PanelSectionId } from '../../features/uiStore';

export const CHAPTER_SECTION_LABEL: Partial<Record<PanelSectionId, string>> = {
  market: 'Рынок',
  finance: 'Финансы',
  chat: 'Чат',
  culture: 'Культура',
  politics: 'Политика',
  galaxies: 'Галактики',
  platforms: 'Платформы',
  logistics: 'Логистика',
  artifacts: 'Артефакты',
  fleet: 'Флот',
  megastructures: 'Мегаструктуры',
};
