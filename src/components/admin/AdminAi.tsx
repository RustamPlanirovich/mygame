/**
 * Подключение к нейросети (bigplan.md, пункт 65): адрес провайдера, модель и ключ.
 *
 * Ключ сюда только вводят. Обратно сервер отдаёт последние четыре знака — убедиться, что сохранён тот.
 */

import { useCallback, useEffect, useState } from 'react';
import { BrainCircuit } from 'lucide-react';
import { Alert, Panel } from '../ui';
import {
  getAiConnection,
  saveAiConnection,
  testAiConnection,
  type AdminRole,
  type AiConnection,
} from '../../utils/adminApi';
import { formatWhen } from '../../utils/adminFormat';
import { AdminCharacters } from './AdminCharacters';

type Notice = { tone: 'accent' | 'danger'; title: string; text: string };

export function AdminAi({ viewerRole }: { viewerRole: AdminRole }) {
  const [saved, setSaved] = useState<AiConnection | null>(null);
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const isAdmin = viewerRole === 'admin';

  const run = useCallback(async (title: string, action: () => Promise<Notice | null>) => {
    setBusy(true);
    try {
      setNotice(await action());
    } catch (e) {
      setNotice({ tone: 'danger', title, text: e instanceof Error ? e.message : 'Неизвестная ошибка' });
    }
    setBusy(false);
  }, []);

  const show = useCallback((connection: AiConnection) => {
    setSaved(connection);
    setBaseUrl(connection.baseUrl);
    setModel(connection.model);
    setApiKey('');
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    void run('Настройки не загрузились', async () => {
      show((await getAiConnection()).connection);
      return null;
    });
  }, [isAdmin, run, show]);

  if (!isAdmin) {
    return (
      <Alert tone="info" title="Недоступно для модератора">
        Подключение нейросети настраивает только администратор.
      </Alert>
    );
  }

  const changed = saved !== null && (baseUrl !== saved.baseUrl || model !== saved.model || apiKey !== '');

  const save = (key: string | undefined, title: string) =>
    void run('Не сохранено', async () => {
      show((await saveAiConnection({ baseUrl, model, apiKey: key })).connection);
      return { tone: 'accent', title, text: key === '' ? 'Запросы к нейросети остановлены.' : 'Нажмите «Проверить», чтобы убедиться, что провайдер отвечает.' };
    });

  const test = () =>
    void run('Не работает', async () => {
      const { answer, tokens, ms } = await testAiConnection();
      return { tone: 'accent', title: 'Работает', text: `Ответ: «${answer || 'пусто'}». ${(ms / 1000).toFixed(1)} с, токенов: ${tokens}.` };
    });

  return (
    <div className="max-w-xl space-y-3">
      {notice && <Alert tone={notice.tone} title={notice.title}>{notice.text}</Alert>}

      <Panel title="Провайдер" icon={<BrainCircuit size={14} />}>
        <form
          className="space-y-3"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            save(apiKey.trim() || undefined, 'Сохранено');
          }}
        >
          <label className="block space-y-1 text-xs text-content-secondary">
            <span>Адрес API</span>
            <input
              className="input input-xs w-full"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.provider.com/v1"
              inputMode="url"
              spellCheck={false}
            />
            <span className="block text-2xs text-content-faint">
              Подойдёт любой провайдер с API в формате OpenAI. Адрес есть в его документации, обычно кончается на /v1.
            </span>
          </label>
          <label className="block space-y-1 text-xs text-content-secondary">
            <span>Модель</span>
            <input
              className="input input-xs w-full"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="как её называет провайдер"
              spellCheck={false}
            />
          </label>
          <label className="block space-y-1 text-xs text-content-secondary">
            <span>Ключ</span>
            <input
              className="input input-xs w-full"
              type="password"
              // Иначе менеджер паролей предложит сохранить ключ как пароль от игры.
              autoComplete="new-password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={saved?.hasKey ? `сохранён, кончается на ${saved.keyTail}` : 'не задан'}
            />
            <span className="block text-2xs text-content-faint">
              Хранится зашифрованным и обратно не показывается. Пустое поле оставляет прежний ключ.
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className="btn-primary btn-xs" disabled={busy || !changed}>Сохранить</button>
            <button
              type="button"
              className="btn btn-xs"
              disabled={busy || changed || !saved?.hasKey}
              title={changed ? 'Сначала сохраните изменения' : 'Отправить модели один короткий вопрос'}
              onClick={test}
            >
              {busy ? 'Подождите…' : 'Проверить'}
            </button>
            {saved?.hasKey && (
              <button type="button" className="btn-ghost btn-xs" disabled={busy} onClick={() => save('', 'Ключ удалён')}>
                Удалить ключ
              </button>
            )}
            {saved?.updatedAt && (
              <span className="text-2xs text-content-faint">Изменено: {formatWhen(saved.updatedAt)}</span>
            )}
          </div>
        </form>
        <p className="mt-3 text-2xs text-content-faint">
          Ключ нужен персонажам. AI-оракул биржи берёт свой из настроек сервера и отсюда не меняется.
        </p>
      </Panel>

      <AdminCharacters canEnable={saved?.hasKey === true} />
    </div>
  );
}
