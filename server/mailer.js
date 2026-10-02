/**
 * Исходящая почта (bigplan 55). Сейчас одно письмо — ссылка на сброс пароля.
 *
 * Настройка — переменные окружения, не «Редактор игры»: письмо уходит до входа, когда
 * параметров из админки у сервера под рукой нет, а пароль от SMTP в общий каталог параметров
 * класть нельзя.
 *
 *   SMTP_URL        smtps://логин:пароль@smtp.yandex.ru:465 — строка подключения nodemailer
 *   MAIL_FROM       «PROTOCOL: YGGDRASIL <noreply@домен>» — обязателен вместе с SMTP_URL
 *   MAIL_TRANSPORT  log — письма не отправляются, а печатаются в консоль сервера (для разработки)
 *
 * Ни одна переменная не задана — почты нет, и сервер честно говорит об этом клиенту
 * (GET /api/auth/recovery): форма «Забыли пароль?» тогда отправляет к администратору, а не
 * обещает письмо, которое не придёт. Режима «по умолчанию печатать в консоль» нет намеренно:
 * если прод запущен без NODE_ENV=production, игрок видел бы «письмо отправлено» впустую.
 */
import nodemailer from 'nodemailer';

/**
 * @param {Record<string, string | undefined>} env
 * @returns {{ mode: 'smtp', url: string, from: string } | { mode: 'log', from: string } | null}
 */
export function readMailConfig(env = process.env) {
  const from = String(env.MAIL_FROM ?? '').trim();
  if (String(env.MAIL_TRANSPORT ?? '').trim() === 'log') {
    return { mode: 'log', from: from || 'PROTOCOL: YGGDRASIL <noreply@localhost>' };
  }
  const url = String(env.SMTP_URL ?? '').trim();
  if (!url || !from) return null;
  return { mode: 'smtp', url, from };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Письмо со ссылкой на сброс. Текстовая часть обязательна: часть почтовиков показывает её,
 * а ссылку из неё можно скопировать руками, если HTML-кнопка не нажимается.
 * @param {{ link: string, ttlMinutes: number, accountEmail: string }} params
 */
export function buildPasswordResetMail({ link, ttlMinutes, accountEmail }) {
  const subject = 'Восстановление доступа — PROTOCOL: YGGDRASIL';
  const text = [
    'Здравствуйте!',
    '',
    `Кто-то (скорее всего, вы) попросил сбросить пароль аккаунта ${accountEmail} в игре PROTOCOL: YGGDRASIL.`,
    '',
    `Чтобы задать новый пароль, откройте ссылку (она действует ${ttlMinutes} мин и срабатывает один раз):`,
    link,
    '',
    'Если вы ничего не запрашивали — просто проигнорируйте письмо: пароль останется прежним.',
  ].join('\n');
  const html = `<!doctype html><html lang="ru"><body style="margin:0;background:#282a36;font:15px/1.6 system-ui,sans-serif;color:#f8f8f2">
<div style="max-width:480px;margin:0 auto;padding:24px">
<h1 style="font-size:18px;color:#bd93f9;margin:0 0 16px">Восстановление доступа</h1>
<p style="margin:0 0 12px">Кто-то (скорее всего, вы) попросил сбросить пароль аккаунта <b>${escapeHtml(accountEmail)}</b> в игре PROTOCOL: YGGDRASIL.</p>
<p style="margin:0 0 20px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#bd93f9;color:#282a36;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:6px">Задать новый пароль</a></p>
<p style="margin:0 0 12px;color:#a4a9c5;font-size:13px">Ссылка действует ${ttlMinutes} мин и срабатывает один раз. Если кнопка не нажимается, скопируйте адрес:<br><span style="word-break:break-all">${escapeHtml(link)}</span></p>
<p style="margin:0;color:#a4a9c5;font-size:13px">Если вы ничего не запрашивали — просто проигнорируйте письмо: пароль останется прежним.</p>
</div></body></html>`;
  return { subject, text, html };
}

/**
 * @param {ReturnType<typeof readMailConfig>} config
 */
export function createMailer(config = readMailConfig()) {
  let transport = null;

  return {
    /** Можно ли обещать игроку письмо. */
    get enabled() {
      return config !== null;
    },
    get mode() {
      return config?.mode ?? null;
    },

    /**
     * @param {{ to: string, subject: string, text: string, html?: string }} message
     */
    async send(message) {
      if (!config) throw new Error('MAIL_NOT_CONFIGURED');
      if (config.mode === 'log') {
        console.log(`[mail] (MAIL_TRANSPORT=log) письмо для ${message.to}: «${message.subject}»\n${message.text}`);
        return;
      }
      // Транспорт создаётся при первой отправке: сервер без писем не держит SMTP-соединение.
      transport ??= nodemailer.createTransport(config.url);
      await transport.sendMail({ from: config.from, ...message });
    },
  };
}
