/**
 * ИИ и персонажи (bigplan 65, 77): сколько потрачено, адрес провайдера, модель, цена и ключ; рядом — персонажи.
 *
 * Ключ сюда только вводят. Обратно сервер отдаёт последние четыре знака — убедиться, что сохранён тот.
 */

import { useCallback, useEffect, useState } from 'react';
import { BrainCircuit } from 'lucide-react';
import { Alert, Panel } from '../ui';
import {
  getAiConnection,
  saveAiConnection,
  saveCharacter,
  testAiConnection,
  type AdminRole,
  type AiConnection,
  type CharactersResponse,
} from '../../utils/adminApi';
import { formatWhen } from '../../utils/adminFormat';
import { readTuningNumber, tuningNumberText } from '../../core/tuning/tuningText';
import { askConfirm } from '../../features/confirmStore';
import { costLine } from './aiCost';
import { AdminCharacters, SignalmanOff } from './AdminCharacters';
import { silentSignalman, type Character } from './characterStatus';

/** `tested` — это ответ на «Проверить»: рядом с ним напоминаем о выключенном Связисте. */
type Notice = { tone: 'accent' | 'danger'; title: string; text: string; tested?: boolean };

const priceText = (price: number | null) => (price === null ? '' : tuningNumberText(price));

export function AdminAi({ viewerRole }: { viewerRole: AdminRole }) {
  const [saved, setSaved] = useState<AiConnection | null>(null);
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [price, setPrice] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [characters, setCharacters] = useState<CharactersResponse | null>(null);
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
    setPrice(priceText(connection.pricePerMillion));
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

  const changed = saved !== null && (baseUrl !== saved.baseUrl || model !== saved.model || price !== priceText(saved.pricePerMillion) || apiKey !== '');

  const save = (key: string | undefined, title: string) =>
    void run('Не сохранено', async () => {
      const read = price.trim() === '' ? null : readTuningNumber({ kind: 'number', min: 0, max: 10_000, unit: '$' }, price);
      if (read && (!read.ok || read.note)) throw new Error(`Цена: ${read.ok ? read.note : read.reason}`);
      show((await saveAiConnection({ baseUrl, model, apiKey: key, pricePerMillion: read?.ok ? Number(read.value) : null })).connection);
      return { tone: 'accent', title, text: key === '' ? 'Запросы к нейросети остановлены.' : 'Нажмите «Проверить», чтобы убедиться, что провайдер отвечает.' };
    });

  const forget = () =>
    void askConfirm({
      title: 'Удалить ключ провайдера?',
      message: 'Персонажи сразу перестанут отвечать, на вопросы в «Связи» отвечать будете вы. Вернуть ключ можно только вводом заново.',
      confirmText: 'Удалить ключ',
      type: 'warning',
    }).then((agreed) => { if (agreed) save('', 'Ключ удалён'); });

  const test = () =>
    void run('Не работает', async () => {
      const { answer, tokens, ms } = await testAiConnection();
      // Не «Работает»: это легко прочесть как «персонаж включён».
      return { tone: 'accent', tested: true, title: 'Провайдер отвечает', text: `Ответ: «${answer || 'пусто'}». ${(ms / 1000).toFixed(1)} с, токенов: ${tokens}.` };
    });

  const enable = ({ id, name }: Character) =>
    void run('Не включён', async () => {
      setCharacters(await saveCharacter(id, { name, enabled: true }));
      return { tone: 'accent', title: `${name} включён`, text: 'Вопросы в «Связи» теперь сначала получает персонаж, непонятое — вы.' };
    });

  const silent = silentSignalman(characters?.characters, saved?.hasKey);

  return (
    <div className="space-y-3">
      {characters && saved && (
        <p className="text-sm text-content-primary">
          {costLine(characters.usage, saved.pricePerMillion)}
          {saved.pricePerMillion === null && <span className="text-content-muted"> · укажите цену, чтобы видеть деньги</span>}
        </p>
      )}
      {notice && <Alert tone={notice.tone} title={notice.title}>{notice.text}</Alert>}
      {notice?.tested && silent && <SignalmanOff character={silent} busy={busy} onEnable={() => enable(silent)} />}

      <AdminCharacters data={characters} onChange={setCharacters} hasKey={saved?.hasKey}>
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
            <span>Цена за миллион токенов, $</span>
            <input
              className="input input-xs w-full"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="не указана"
              inputMode="decimal"
            />
            <span className="block text-2xs text-content-faint">
              Есть на странице цен провайдера. Нужна только этой вкладке: показать расход деньгами.
            </span>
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
              <button type="button" className="btn btn-xs order-last ml-auto text-danger" disabled={busy} onClick={forget}>
                Удалить ключ
              </button>
            )}
            {saved?.updatedAt && (
              <span className="text-2xs text-content-faint">Изменено: {formatWhen(saved.updatedAt)}</span>
            )}
          </div>
        </form>
        <p className="mt-3 text-2xs text-content-faint">
          Ключ никого не включает: персонажей включают в списке, по одному. Прогнозы биржи берут свой ключ из настроек сервера, отсюда он не меняется.
        </p>
      </Panel>
      </AdminCharacters>
    </div>
  );
}
