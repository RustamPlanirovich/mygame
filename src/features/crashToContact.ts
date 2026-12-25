import { SECTION_LABEL } from '../core/constants/sectionLabels';
import { setCrashReporter } from '../utils/crashReport';
import { useUiStore } from './uiStore';

/** Ключ черновика личного диалога в «Связи» — тот же, что у вопроса из справки. */
const OWN_DIALOG = 'own';

/** Пока игра на экране, экран сбоя умеет открыть «Связь» с готовым письмом. Возвращает отключение. */
export const reportCrashToContact = (): (() => void) =>
  setCrashReporter({
    canReport: (label) => label !== SECTION_LABEL.contact,
    report: (text) => {
      const ui = useUiStore.getState();
      const written = ui.contactDrafts[OWN_DIALOG]?.trimEnd();
      // Начатое письмо не затираем; то же самое второй раз не дописываем.
      if (!written?.includes(text)) ui.setContactDraft(OWN_DIALOG, `${written ? `${written}\n` : ''}${text}\n`);
      ui.open('contact');
    },
  });
