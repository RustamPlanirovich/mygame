/**
 * СКОРОСТЬ ОТРИСОВКИ КАРТЫ КАК ПАРАМЕТРЫ РЕДАКТОРА (аудит 12.2026, п. 78, 82 и 171).
 *
 * На игру эти числа не влияют, только на плавность и расход процессора и батареи.
 */

import { defineInt, defineNumber } from './tuning';

const GROUP = 'Карта';
const SECTION = 'Скорость отрисовки';

export const MAP_FX_FPS = defineInt({
  key: 'map.fx_fps',
  group: GROUP,
  section: SECTION,
  label: 'Кадров анимации в секунду',
  hint: 'Враги, прицелы турелей, дуги стройки и мигание зданий без питания.',
  default: 20,
  min: 5,
  max: 60,
});

export const MAP_FLOW_LIMIT = defineInt({
  key: 'map.flow_limit',
  group: GROUP,
  section: SECTION,
  label: 'Стрелок «Потоков» на экране',
  hint: 'Если перевозок в кадре больше, рисуются самые крупные, а легенда говорит, сколько скрыто.',
  default: 600,
  min: 50,
  max: 3000,
  step: 50,
});

export const MAP_STATUS_MS = defineInt({
  key: 'map.status_ms',
  group: GROUP,
  section: SECTION,
  label: 'Обновление полос эффективности',
  hint: 'Как часто карта проверяет, не изменились ли полосы под зданиями и запас жил.',
  default: 250,
  min: 50,
  max: 2000,
  unit: 'мс',
});

export const MAP_MAX_DENSITY = defineNumber({
  key: 'map.max_density',
  group: GROUP,
  section: SECTION,
  label: 'Предельная чёткость',
  hint: 'Точек экрана на единицу размера. У телефонов бывает 3, но на глаз 2 не отличить, а точек вдвое меньше.',
  default: 2,
  min: 1,
  max: 4,
  step: 0.25,
});
