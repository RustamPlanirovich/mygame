/**
 * Панель гильдии
 */

import { GuildDevelopmentCard } from './GuildDevelopmentCard';
import { useEffect, useState } from 'react';
import { useGameStore } from '../../../features/gameStore';
import { useMarketStore } from '../../../features/marketStore';
import { formatPoints } from '../../../core/systems/confirmTexts';
import { currentChapter, selectChapterPrestige } from '../../../core/constants/chapters';
import { formatVolume } from '../../../utils/marketApi';
import type { GuildBonus } from '../../../core/gameTypes.market';
import { GameIcon, IconText } from '../../ui/icons';
import { Alert } from '../../ui';
import { ConfirmDialog } from '../ConfirmDialog';
import { GuildMembers, GuildRoleLabel } from './GuildMembers';
import { GuildTreasury } from './GuildTreasury';
import * as guildApi from '../../../utils/guildApi';
import { askConfirm } from '../../../features/confirmStore';
import { amountInText } from '../../../features/marketEscrow';
import { checkDeposit, depositQuestion, exactCredits, freeVaultCredits, leaveMessage } from './guildTexts';

const BONUS_INFO: Record<GuildBonus, { emoji: string; title: string; description: string }> = {
  trade_fee_reduction: {
    emoji: '💰',
    title: 'Снижение комиссии',
    description: 'Комиссия 1.5% вместо 2%',
  },
  priority_orders: {
    emoji: '⚡',
    title: 'Приоритетные ордера',
    description: 'Ваши ордера исполняются первыми',
  },
  bulk_discount: {
    emoji: '📦',
    title: 'Оптовая скидка',
    description: 'Скидка на большие объёмы',
  },
  extended_order_time: {
    emoji: '⏰',
    title: 'Продлённые ордера',
    description: 'Ордера действуют 48ч вместо 24ч',
  },
};

/** Почему тег не годится; null — годится или ещё не введён. */
function guildTagProblem(tag: string): string | null {
  if (!tag || /^[A-Za-z0-9]+$/.test(tag)) return null;
  return /[а-яё]/i.test(tag)
    ? 'В теге только латиница: переключите раскладку клавиатуры.'
    : 'В теге только латинские буквы и цифры, без пробелов и знаков.';
}

export function GuildPanel() {
  // Узкие селекторы вместо подписки на весь стор: панель гильдии не должна
  // перерисовываться от каждой загрузки книги ордеров или сейфа.
  const myGuild = useMarketStore((s) => s.myGuild);
  const guilds = useMarketStore((s) => s.guilds);
  const guildChat = useMarketStore((s) => s.guildChat);
  const fetchMyGuild = useMarketStore((s) => s.fetchMyGuild);
  const refreshMyGuild = useMarketStore((s) => s.refreshMyGuild);
  const fetchGuilds = useMarketStore((s) => s.fetchGuilds);
  const fetchGuildChat = useMarketStore((s) => s.fetchGuildChat);
  const fetchVault = useMarketStore((s) => s.fetchVault);
  const vaultCredits = useMarketStore((s) => s.vaultCredits);
  const vaultLoadedAt = useMarketStore((s) => s.vaultLoadedAt);
  const setActiveTab = useMarketStore((s) => s.setActiveTab);
  const sendGuildMessage = useMarketStore((s) => s.sendGuildMessage);
  const isLoading = useMarketStore((s) => s.isLoading);

  const [view, setView] = useState<'search' | 'create'>('search');
  const [searchQuery, setSearchQuery] = useState('');
  const [newGuildName, setNewGuildName] = useState('');
  const [newGuildTag, setNewGuildTag] = useState('');
  const [depositAmount, setDepositAmount] = useState('');
  const [depositDone, setDepositDone] = useState<string | null>(null);
  const [chatMessage, setChatMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  useEffect(() => {
    fetchMyGuild();
    fetchGuilds();
    // Взнос берётся из сейфа биржи: остаток показываем рядом с полем, поэтому он нужен свежим.
    void fetchVault();
  }, [fetchMyGuild, fetchGuilds, fetchVault]);

  const myGuildId = myGuild?.id;
  useEffect(() => {
    if (myGuildId) {
      fetchGuildChat();
      // Обновляем чат каждые 10 секунд
      const interval = setInterval(fetchGuildChat, 10000);
      return () => clearInterval(interval);
    }
  }, [myGuildId, fetchGuildChat]);

  useEffect(() => {
    const interval = setInterval(() => {
      void fetchGuilds(searchQuery);
      // Об усилении гильдия узнаёт событием, а о чужом взносе и новом участнике — только так.
      if (!myGuildId) return;
      void refreshMyGuild();
      // Сделка могла пополнить сейф: по старому остатку форма взноса отказала бы зря.
      void fetchVault();
    }, 30_000);
    return () => clearInterval(interval);
  }, [fetchGuilds, refreshMyGuild, fetchVault, searchQuery, myGuildId]);

  const partners = guilds.filter(guild => guild.membershipClosed).map(guild => (
    <GuildDevelopmentCard key={guild.id} guild={guild} />
  ));

  const handleSearch = () => {
    fetchGuilds(searchQuery);
  };

  /** Одно действие за раз; отказ показываем словами, а не кодом сервера. */
  const act = async (action: Promise<guildApi.GuildActionResult>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const result = await action;
    setBusy(false);
    if (!result.ok) setError(result.error ?? null);
    return result.ok;
  };

  const forgetGuild = () => {
    useMarketStore.setState({ myGuild: null, guildChat: [] });
    setView('search');
    void fetchGuilds(searchQuery);
  };

  const tagProblem = guildTagProblem(newGuildTag);
  const vaultFree = freeVaultCredits(vaultCredits, vaultLoadedAt);
  const deposit = checkDeposit(depositAmount, vaultFree);

  const handleCreateGuild = async () => {
    if (await act(guildApi.createGuild(newGuildName.trim(), newGuildTag))) {
      setNewGuildName('');
      setNewGuildTag('');
      setView('search');
      void fetchMyGuild();
    }
  };

  const handleJoinGuild = async (guildId: string) => {
    // Отказ значит, что список на экране устарел: места заняли или приём закрыли.
    if (await act(guildApi.joinGuild(guildId))) void fetchMyGuild();
    else void fetchGuilds(searchQuery);
  };

  const handleLeaveGuild = async () => {
    if (myGuild && (await act(guildApi.leaveGuild(myGuild.id)))) forgetGuild();
  };

  const handleDeposit = async () => {
    if (!myGuild || !deposit.amount) return;
    const amount = deposit.amount;
    setDepositDone(null);
    // Вопрос — всегда: вернуть взнос нельзя, а уходил он с одного нажатия (bigplan 73).
    if (!(await askConfirm(depositQuestion(amount, myGuild.name)))) return;
    if (await act(guildApi.depositToTreasury(myGuild.id, amount))) {
      setDepositAmount('');
      setDepositDone(`Внесено в казну: ${exactCredits(amount)} ₡.`);
      void fetchMyGuild();
      // Взнос списан из сейфа — его остаток на соседней вкладке устарел.
      void fetchVault();
    }
  };

  const errorAlert = error && (
    <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>
  );

  const handleSendMessage = async () => {
    if (!chatMessage.trim()) return;
    const { number: chapter } = currentChapter(selectChapterPrestige(useGameStore.getState()));
    const success = await sendGuildMessage(chatMessage, chapter);
    if (success) {
      setChatMessage('');
    }
  };

  // Если состоит в гильдии - показываем панель гильдии
  if (myGuild) {
    return (
      <div className="space-y-4">
        {errorAlert}
        {partners}
        {/* Информация о гильдии */}
        <div className="bg-gray-800 rounded-lg p-4">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-xl font-bold flex items-center gap-2">
                <span><GameIcon icon="🏰" /></span>
                <span>{myGuild.name}</span>
                <span className="text-purple-400">[{myGuild.tag}]</span>
              </h3>
              <p className="text-sm text-gray-400">
                Уровень {myGuild.level} • Ваша роль: <GuildRoleLabel role={myGuild.myRole ?? 'member'} />
              </p>
            </div>
            {/* Лидер уходит через передачу лидерства или роспуск — кнопки внизу списка участников. */}
            {myGuild.myRole !== 'leader' && !myGuild.membershipClosed && (
              <button
                onClick={() => setConfirmLeave(true)}
                disabled={busy}
                className="text-red-400 hover:text-red-300 text-sm px-3 py-1 bg-red-900/30 rounded"
              >
                Покинуть
              </button>
            )}
          </div>

          {/* Статистика */}
          <div className="grid grid-cols-3 gap-4 mb-4">
            <div className="bg-gray-700 rounded-lg p-3 text-center">
              <div className="text-xl font-bold text-yellow-400">
                {formatVolume(myGuild.treasury)} <GameIcon icon="💳" />
              </div>
              <div className="text-xs text-gray-400">Казна</div>
            </div>
            <div className="bg-gray-700 rounded-lg p-3 text-center">
              <div className="text-xl font-bold text-blue-400">
                {formatPoints(Number(myGuild.experience))}
                {myGuild.experienceForNextLevel && ` / ${formatPoints(Number(myGuild.experienceForNextLevel))}`}
              </div>
              <div className="text-xs text-gray-400">Опыт</div>
            </div>
            <div className="bg-gray-700 rounded-lg p-3 text-center">
              <div className="text-xl font-bold text-green-400">
                {formatVolume(myGuild.myContribution || '0')} <GameIcon icon="💳" />
              </div>
              <div className="text-xs text-gray-400">Мой вклад</div>
            </div>
          </div>

          {/* Бонусы */}
          <div className="mb-4">
            <div className="text-sm text-gray-400 mb-2">Бонусы гильдии:</div>
            <div className="flex flex-wrap gap-2">
              {myGuild.bonuses.map(bonus => (
                <div
                  key={bonus}
                  className="px-2 py-1 bg-purple-600/30 text-purple-300 rounded text-sm flex items-center gap-1"
                  title={BONUS_INFO[bonus]?.description}
                >
                  <span>{BONUS_INFO[bonus]?.emoji}</span>
                  <span>{BONUS_INFO[bonus]?.title}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Взнос в казну */}
          <div className="mb-1 flex flex-wrap items-center gap-x-2 text-xs text-gray-400">
            <span>В сейфе биржи: {vaultFree === null ? '…' : `${amountInText(vaultFree)} ₡`}</span>
            <button
              type="button"
              className="min-h-11 text-blue-400 underline underline-offset-2 md:min-h-0"
              onClick={() => setActiveTab('vault')}
            >
              Пополнить
            </button>
          </div>
          <div className="flex gap-2">
            <input
              inputMode="decimal"
              value={depositAmount}
              onChange={(e) => {
                setDepositAmount(e.target.value);
                setDepositDone(null);
              }}
              placeholder="Сумма взноса, ₡"
              aria-label="Сумма взноса в казну"
              className="flex-1 bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white"
            />
            <button
              onClick={handleDeposit}
              disabled={!deposit.amount || busy}
              className="px-4 py-2 bg-yellow-600 hover:bg-yellow-500 disabled:bg-gray-600 rounded-lg font-medium"
            >
              <GameIcon icon="💰" /> Внести
            </button>
          </div>
          {deposit.problem && <p className="mt-1 text-xs text-red-400">{deposit.problem}</p>}
          {depositDone && <p className="mt-1 text-xs text-green-400" role="status">{depositDone}</p>}
          <p className="mt-1 text-xs text-gray-400">
            Взнос списывается из вашего сейфа биржи и не возвращается. Опыт гильдии зависит от того, сколько внесено
            за всё время, поэтому делить взнос на части незачем, а траты казны опыт не уменьшают.
          </p>
        </div>

        <GuildTreasury guild={myGuild} onChanged={() => void fetchMyGuild()} />

        <GuildMembers guild={myGuild} onChanged={() => void fetchMyGuild()} onLeft={forgetGuild} />

        {/* Чат гильдии */}
        <div className="bg-gray-800 rounded-lg p-4">
          <h4 className="font-bold mb-3 flex items-center gap-2">
            <span><GameIcon icon="💬" /></span>
            <span>Чат гильдии</span>
          </h4>

          {/* Сообщения. Обратная колонка держит список у низа: иначе чат открывался на самых старых. */}
          <div className="h-48 overflow-y-auto bg-gray-900 rounded-lg p-2 mb-2 flex flex-col-reverse">
            <div className="mb-auto space-y-2">
              {guildChat.length === 0 && (
                <div className="text-center text-gray-500 py-8">
                  Нет сообщений
                </div>
              )}
              {guildChat.map(msg => (
                <div key={msg.id} className="text-sm break-words">
                  <span className="text-purple-400 font-medium">{msg.playerName}:</span>
                  <span className="text-gray-300 ml-2"><IconText>{msg.message}</IconText></span>
                </div>
              ))}
            </div>
          </div>

          {/* Ввод сообщения */}
          <div className="flex gap-2">
            <input
              type="text"
              value={chatMessage}
              onChange={(e) => setChatMessage(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
              placeholder="Написать сообщение..."
              maxLength={500}
              className="flex-1 bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white"
            />
            <button
              onClick={handleSendMessage}
              disabled={!chatMessage.trim()}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-600 rounded-lg"
            >
              <GameIcon icon="📤" />
            </button>
          </div>
        </div>

        <ConfirmDialog
          isOpen={confirmLeave}
          title="Покинуть гильдию?"
          message={leaveMessage(myGuild.boosts, myGuild.boosts?.serverNow ?? 0)}
          type="warning"
          confirmText="Покинуть"
          onConfirm={() => void handleLeaveGuild()}
          onCancel={() => setConfirmLeave(false)}
        />
      </div>
    );
  }

  // Если не состоит в гильдии
  return (
    <div className="space-y-4">
      {errorAlert}
      {partners}
      {/* Переключатель */}
      <div className="flex gap-2">
        <button
          onClick={() => setView('search')}
          className={`flex-1 py-2 px-4 rounded-lg font-medium transition-colors ${
            view === 'search'
              ? 'bg-blue-600 text-white'
              : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
          }`}
        >
          <GameIcon icon="🔍" /> Найти гильдию
        </button>
        <button
          onClick={() => setView('create')}
          className={`flex-1 py-2 px-4 rounded-lg font-medium transition-colors ${
            view === 'create'
              ? 'bg-blue-600 text-white'
              : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
          }`}
        >
          <GameIcon icon="➕" /> Создать гильдию
        </button>
      </div>

      {/* Поиск гильдий */}
      {view === 'search' && (
        <div className="bg-gray-800 rounded-lg p-4">
          <div className="flex gap-2 mb-4">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              placeholder="Название или тег..."
              className="flex-1 bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white"
            />
            <button
              onClick={handleSearch}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded-lg"
            >
              <GameIcon icon="🔍" />
            </button>
          </div>

          {isLoading && (
            <div className="text-center text-gray-400 py-4">Загрузка...</div>
          )}

          {!isLoading && guilds.length === 0 && (
            <div className="text-center text-gray-400 py-8">
              Гильдии не найдены
            </div>
          )}

          <div className="space-y-2">
            {guilds.filter(guild => !guild.membershipClosed).map(guild => {
              const room = guildApi.guildRoom(guild);
              return (
                <div
                  key={guild.id}
                  className="bg-gray-700 rounded-lg p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-bold break-words">
                      {guild.name} <span className="text-purple-400">[{guild.tag}]</span>
                    </div>
                    <div className="text-sm text-gray-400">
                      Уровень {guild.level} • участников: {room.text}
                    </div>
                  </div>
                  <button
                    onClick={() => handleJoinGuild(guild.id)}
                    disabled={busy || room.full}
                    className="shrink-0 px-3 py-1 bg-green-600 hover:bg-green-500 disabled:bg-gray-600 rounded text-sm font-medium"
                  >
                    {room.full ? 'Заполнена' : 'Вступить'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Создание гильдии */}
      {view === 'create' && (
        <div className="bg-gray-800 rounded-lg p-4">
          <h3 className="text-lg font-bold mb-4">Создать гильдию</h3>

          <div className="space-y-4">
            <div>
              <label className="block text-sm text-gray-400 mb-1">
                Название (3-24 символа)
              </label>
              <input
                type="text"
                value={newGuildName}
                onChange={(e) => setNewGuildName(e.target.value)}
                maxLength={24}
                placeholder="Моя гильдия"
                className="w-full bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white"
              />
            </div>

            <div>
              <label className="block text-sm text-gray-400 mb-1">
                Тег (2-4 символа, латинские буквы и цифры)
              </label>
              <input
                type="text"
                value={newGuildTag}
                onChange={(e) => setNewGuildTag(e.target.value.toUpperCase())}
                maxLength={4}
                placeholder="TAG"
                className="w-full bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white uppercase"
              />
              {/* Кириллица делала кнопку серой без единого слова (аудит 12.2026, п. 199). */}
              {tagProblem && <p className="mt-1 text-xs text-red-400">{tagProblem}</p>}
            </div>

            <div className="bg-gray-700 rounded-lg p-3 text-sm text-gray-400">
              <GameIcon icon="💡" /> Создание гильдии даёт доступ к бонусам торговли. 
              С повышением уровня открываются новые бонусы и увеличивается лимит участников.
            </div>

            <button
              onClick={handleCreateGuild}
              disabled={
                busy ||
                newGuildName.trim().length < 3 ||
                newGuildTag.length < 2 ||
                tagProblem !== null
              }
              className="w-full py-3 px-4 bg-purple-600 hover:bg-purple-500 disabled:bg-gray-600 rounded-lg font-bold"
            >
              <GameIcon icon="🏰" /> Создать гильдию
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
