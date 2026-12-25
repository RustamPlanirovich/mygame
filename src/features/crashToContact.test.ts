import { afterEach, describe, expect, it } from 'vitest';
import { crashReporterFor, crashText } from '../utils/crashReport';
import { SECTION_LABEL } from '../core/constants/sectionLabels';
import { reportCrashToContact } from './crashToContact';
import { useUiStore } from './uiStore';

const error = new TypeError("Cannot read properties of undefined (reading 'x')\nвторая строка");
const TEXT = "Сбой: Рынок. TypeError: Cannot read properties of undefined (reading 'x')";
const draft = () => useUiStore.getState().contactDrafts.own;

afterEach(() => {
  useUiStore.getState().clearContactDrafts();
  useUiStore.getState().close();
});

describe('«Сообщить разработчику» (bigplan 77)', () => {
  it('открывает «Связь» с готовым письмом: раздел и первая строка ошибки', () => {
    const off = reportCrashToContact();
    crashReporterFor('Рынок')!.report(crashText('Рынок', error));
    expect(useUiStore.getState().section).toBe('contact');
    expect(draft()).toBe(`${TEXT}\n`);
    off();
  });

  it('начатое письмо не затирает и второй раз то же не дописывает', () => {
    const off = reportCrashToContact();
    useUiStore.getState().setContactDraft('own', 'Здравствуйте');
    for (let i = 0; i < 2; i++) crashReporterFor('Рынок')!.report(crashText('Рынок', error));
    expect(draft()).toBe(`Здравствуйте\n${TEXT}\n`);
    off();
  });

  it('упала сама «Связь» или игры уже нет на экране — кнопки нет', () => {
    const off = reportCrashToContact();
    expect(crashReporterFor(SECTION_LABEL.contact)).toBeNull();
    expect(crashReporterFor('Рынок')).not.toBeNull();
    off();
    expect(crashReporterFor('Рынок')).toBeNull();
  });
});
