/**
 * ОБРАЩЕНИЕ К ИГРОКУ В ЧАТЕ (bigplan 77): «Вера: Ветер, продам пластик» стояло обычной строкой среди чужих, и ответ
 * на свой вопрос искали глазами.
 */
const plain = (text: string) => text.toLowerCase().replace(/ё/g, 'е');
const isWordChar = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}]/u.test(char);

/** Названо ли в тексте это имя — целиком: «Ветер» не звали, если написано «ветерок». */
export function mentionsName(text: string, name: string | undefined): boolean {
  const wanted = plain(name?.trim() ?? '');
  if (!wanted) return false;
  const line = plain(text);
  for (let at = line.indexOf(wanted); at >= 0; at = line.indexOf(wanted, at + 1)) {
    if (!isWordChar(line[at - 1]) && !isWordChar(line[at + wanted.length])) return true;
  }
  return false;
}
