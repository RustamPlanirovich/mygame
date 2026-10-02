/**
 * «Chrome · Windows» из строки User-Agent — для списка сессий в профиле (bigplan 55).
 * Игроку нужно узнать своё устройство, а не прочитать UA целиком; точность «браузер + ОС»
 * для этого достаточна. Порядок проверок важен: Edge и Opera притворяются Chrome, Chrome —
 * Safari.
 */
export function describeUserAgent(ua: string | null | undefined): string {
  if (!ua) return 'Неизвестное устройство';

  const browser =
    /YaBrowser\//.test(ua) ? 'Яндекс Браузер'
    : /Edg(e|A|iOS)?\//.test(ua) ? 'Edge'
    : /OPR\/|Opera/.test(ua) ? 'Opera'
    : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : null;

  const os =
    /iPhone|iPad|iPod/.test(ua) ? 'iOS'
    : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Linux/.test(ua) ? 'Linux'
    : null;

  if (browser && os) return `${browser} · ${os}`;
  return browser ?? os ?? 'Неизвестное устройство';
}
