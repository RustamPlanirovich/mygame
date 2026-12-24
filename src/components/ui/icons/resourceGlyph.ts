import { resourceIcon } from '../../../core/i18n/label';
import { hasGlyph } from './GameIcon';

/**
 * Что отдать в <GameIcon>, чтобы вышел значок ресурса. У шести старых ресурсов в RESOURCE_SHORT не
 * картинка, а буквы («ТМ», «РУД»): они вставали вплотную к названию (аудит 12.2026, п. 208).
 * Рисунок таких ресурсов лежит под самим id.
 *
 * Отдельный файл, не `icons/index`: подписи тянут каталог технологий, а значки нужны и форме входа.
 */
export const resourceGlyph = (id: string): string => {
  const short = resourceIcon(id);
  return hasGlyph(short) ? short : id;
};
