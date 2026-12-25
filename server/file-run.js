/**
 * ПАРТИЯ ИЗ ФАЙЛА ДРУГОЙ ИГРЫ (bigplan 77): играть можно, вносить в сейф биржи — нет, до первого престижа.
 *
 * ЧТО ЛОМАЛОСЬ. «Сохранить в файл» → «Новая игра» → «Открыть из файла» — и партий две, у каждой тот же склад. Его
 * вносили в сейф, игру удаляли и начинали сначала: сталь на общей бирже печаталась, и править файл было не нужно.
 * vault_seq от этого не спасал: он возвращает сейф к моменту копии ТОЙ ЖЕ игры, а у новой игры операций ещё нет.
 *
 * ПОЧЕМУ ХВАТАЕТ ОДНОГО ЗАМКА. Казна гильдии, заявки, сделки и займы берут только из сейфа, а в сейф из партии ведёт
 * одна дорога — взнос вместе с сейвом (vault-ops.js).
 *
 * ГДЕ ЖИВЁТ. Колонка file_run у строки сейва и у её прежних версий: отметка идёт за партией в копии, историю и обратно.
 * В ней — счётчики престижей и вознесений на момент открытия файла. Вырос любой — склад сброшен, лишнего больше нет, и
 * отметка снимается. Файл своей же игры отметки не получает: он заменяет партию, а не добавляет вторую, и сейф
 * возвращается к его моменту (planRollback).
 *
 * ЧЕГО ЗДЕСЬ НЕТ. Подписи файла: сейв целиком считает браузер, и тот, кто готов править файл, поправит и его. Замок —
 * от того, что игра сама предлагала кнопками.
 */
import { Refusal } from './refusal.js';

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const count = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/** Отметка из запроса. Не объект — отметки нет. */
export const readFileRun = (raw) =>
  isPlainObject(raw) ? { prestiges: count(raw.prestiges), ascensions: count(raw.ascensions) } : null;

const countersOf = (data) => ({
  prestiges: count(data?.prestige?.prestigeCount),
  ascensions: count(data?.ascension?.ascensionCount),
});

/**
 * Отметка партии, которую открывают из файла.
 * @param mark `vaultMark` файла: из какой он игры и не была ли она сама открыта из чужого файла
 */
export const fileRunOfImport = (data, mark, slotId) =>
  isPlainObject(mark) && mark.slotId === slotId ? readFileRun(mark.fileRun) : countersOf(data);

/** Отметка после записи: престиж или вознесение в записываемой партии её снимают. */
export function continueFileRun(fileRun, data) {
  if (!fileRun) return null;
  const now = countersOf(data);
  const isNewRun =
    now.ascensions > fileRun.ascensions || (now.ascensions === fileRun.ascensions && now.prestiges > fileRun.prestiges);
  return isNewRun ? null : fileRun;
}

/** Вывод из сейфа не трогаем, как и у песочницы: ресурса на биржу он не добавляет. */
export function refuseFileRunDeposit(fileRun, { kind }) {
  if (kind !== 'deposit' || !fileRun) return;
  throw new Refusal(400, 'FILE_RUN_DEPOSIT', {
    message:
      'Внести в сейф биржи нельзя: партия открыта из файла другой игры, и её склад посчитался бы дважды. ' +
      'Замок снимет первый престиж. Ничего не изменилось.',
  });
}
