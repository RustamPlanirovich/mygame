import { afterEach, describe, expect, it } from 'vitest';
import { setTuningOverrides } from './tuning';
import {
  HUD_COLOR,
  UI_STYLE,
  UI_STYLES,
  hudInkRamp,
  isInterfaceTuningKey,
  isUiBackgroundUrl,
  readHudAnchors,
  readUiBackground,
  readUiStyle,
} from './interfaceParams';

const toHex = (triple: string) =>
  '#' + triple.split(' ').map((v) => Number(v).toString(16).padStart(2, '0')).join('');
const luma = (triple: string) => {
  const [r, g, b] = triple.split(' ').map(Number);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

afterEach(() => setTuningOverrides({}));

describe('hudInkRamp', () => {
  const anchors = { base: '#060c17', panel: '#0e1a2a', line: '#284462', text: '#e6eef8' };
  const ramp = hudInkRamp(anchors);

  it('опоры попадают в свои ступени без искажений', () => {
    expect(toHex(ramp['--c-ink-950'])).toBe(anchors.base);
    expect(toHex(ramp['--c-ink-850'])).toBe(anchors.panel);
    expect(toHex(ramp['--c-ink-600'])).toBe(anchors.line);
    expect(toHex(ramp['--c-ink-50'])).toBe(anchors.text);
  });

  it('выписывает все 14 ступеней шкалы ink, и светлота растёт от 950 к 50', () => {
    const steps = [950, 925, 900, 850, 800, 750, 700, 600, 500, 400, 300, 200, 100, 50];
    expect(Object.keys(ramp).sort()).toEqual(steps.map((s) => `--c-ink-${s}`).sort());
    for (let i = 1; i < steps.length; i++) {
      expect(luma(ramp[`--c-ink-${steps[i]}`])).toBeGreaterThan(luma(ramp[`--c-ink-${steps[i - 1]}`]));
    }
  });

  it('правка опоры из редактора меняет шкалу', () => {
    const before = hudInkRamp(readHudAnchors('command'))['--c-ink-850'];
    setTuningOverrides({ [HUD_COLOR.command.panel.key]: '#ff0000' });
    expect(hudInkRamp(readHudAnchors('command'))['--c-ink-850']).toBe('255 0 0');
    expect(before).not.toBe('255 0 0');
  });
});

describe('стиль интерфейса', () => {
  it('у каждого стиля HUD свои опоры шкалы, у классики — нет', () => {
    for (const style of UI_STYLES) {
      if (style === 'classic') expect(style in HUD_COLOR).toBe(false);
      else expect(Object.keys(readHudAnchors(style)).sort()).toEqual(['base', 'line', 'panel', 'text']);
    }
    setTuningOverrides({ [UI_STYLE.key]: 'steel' });
    expect(readUiStyle()).toBe('steel');
  });

  it('по умолчанию — командный центр; неизвестный стиль не ломает игру', () => {
    expect(readUiStyle()).toBe('command');
    setTuningOverrides({ [UI_STYLE.key]: 'atlas' });
    expect(readUiStyle()).toBe('atlas');
    setTuningOverrides({ [UI_STYLE.key]: 'neon-2077' });
    expect(readUiStyle()).toBe('command');
  });
});

describe('фон интерфейса', () => {
  it('принимает только собственные файлы игры', () => {
    expect(isUiBackgroundUrl('/api/tiles/assets/space-01.webp')).toBe(true);
    expect(isUiBackgroundUrl('/tiles/nebula.png')).toBe(true);
    expect(isUiBackgroundUrl('https://evil.example/x.png')).toBe(false);
    expect(isUiBackgroundUrl('//evil.example/x.png')).toBe(false);
    // Кавычка закрыла бы url("…") инлайнового стиля.
    expect(isUiBackgroundUrl('/tiles/a.png") , url("https://evil.example/t.png')).toBe(false);
    expect(isUiBackgroundUrl('/tiles/../server/.env')).toBe(false);
    expect(isUiBackgroundUrl('')).toBe(false);
  });

  it('без файла фона нет; с файлом — вместе с непрозрачностью', () => {
    expect(readUiBackground()).toBeNull();
    setTuningOverrides({ 'ui.background.image': '/tiles/nebula.png', 'ui.background.opacity': 0.3 });
    expect(readUiBackground()).toEqual({ url: '/tiles/nebula.png', opacity: 0.3 });
  });
});

describe('isInterfaceTuningKey', () => {
  it('отделяет параметры вкладки «Интерфейс» от общих цветов и текстов', () => {
    expect(isInterfaceTuningKey('ui.style')).toBe(true);
    expect(isInterfaceTuningKey('ui.background.opacity')).toBe(true);
    expect(isInterfaceTuningKey('color.hud.atlas.line')).toBe(true);
    expect(isInterfaceTuningKey('color.ui.ink.50')).toBe(false);
    expect(isInterfaceTuningKey('building.miner_mk1.creditCost')).toBe(false);
  });
});
