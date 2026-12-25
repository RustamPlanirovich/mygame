/**
 * МЕСТА ИГРЫ: чем они подписаны, как о них спрашивают и куда нажать (bigplan 77).
 *
 * «Как увеличить поле?» — в меню такого слова нет: улучшение лежит в «Ядре ИКАРа» на вкладке «Производство», и нашли
 * его по коду, а не по экрану. Поиск по справке показывал статью, но до места не доводил: закрой справку, открой меню,
 * раздел, вкладку. Поэтому у каждого места, которое ищут, а в меню его нет, здесь одна строка; сами разделы — ниже.
 *
 * Список один на поиск (help/helpSearch.ts) и на ссылки в статьях (help/helpLinks.ts). Новую вкладку или настройку,
 * которую будут искать, дописывают сюда; `asks` — слова игрока, а не названия из кода.
 */
import type { DemonId, GameState } from '../gameTypes';
import type { PanelSectionId } from '../../features/uiStore';
import { canOpenSection } from '../systems/sectionAccess';
import { targetSection, type GoalTarget } from '../systems/goalLinks';
import { isDemonUnlocked, isFeatureUnlocked } from './chapters';
import { DEMON_DEFS } from './progression';
import { SECTION_LABEL } from './sectionLabels';

export interface Place {
  id: string;
  title: string;
  /** Дорога к месту теми словами, что стоят на экране: «Настройки → Звук». */
  path: string;
  /** Как о нём спрашивают: через пробел, в любой форме. */
  asks: string;
  target: GoalTarget;
  /** Чего ещё ждёт место, кроме открытого раздела. */
  isOpen?: (state: GameState, prestige: number) => boolean;
}

const settings = (tab: 'gameplay' | 'audio' | 'hotkeys'): GoalTarget => ({ to: 'settings', tab });
const icarus = (tab: 'automation' | 'defense' | 'production' | 'recon'): GoalTarget => ({ to: 'icarus', tab });
const PROFILE: GoalTarget = { to: 'window', window: 'profile' };
const SAVES: GoalTarget = { to: 'window', window: 'saves' };
/** Настройка здания лежит в его карточке, поэтому ведём к списку стоящих зданий. */
const BUILDINGS: GoalTarget = { to: 'section', section: 'inspector' };

const DEMON_ASKS: Record<DemonId, string> = {
  smart_broker: 'автоматически продавать автопродажа всего лишнего со склада сама',
  overclocker: 'ускорить всё сразу быстрее вдвое ускорение',
  oracle: 'прогноз когда накопится',
  supplier: 'автоматически покупать автозакупка докупать сырьё сама',
  scrubber: 'убирать мусор отходы чистить автоматически экология',
  geologist: 'жила дольше медленнее кончается истощение',
  archivist: 'лишняя энергия в очки исследований ои',
  night_shift: 'отлучка без меня ночью офлайн больше выпуск пока не играю',
};

const INNER: readonly Place[] = [
  // ——— настройки и счёт
  { id: 'sound', title: 'Звук и музыка', path: 'Настройки → Звук', asks: 'звук музыка не слышно громкость тише громче выключить мелодия шум', target: settings('audio') },
  { id: 'hotkeys', title: 'Горячие клавиши', path: 'Настройки → Клавиши', asks: 'клавиши горячие хоткеи клавиатура управление сочетания', target: settings('hotkeys') },
  { id: 'fps', title: 'Плавность карты', path: 'Настройки → Игра', asks: 'тормозит лагает плавность кадры fps фпс графика батарея греется медленно', target: settings('gameplay') },
  { id: 'motion', title: 'Меньше мигания и движения', path: 'Настройки → Игра', asks: 'мигает мигание рябит движение на экране анимация выключить укачивает', target: settings('gameplay') },
  { id: 'goal-card', title: 'Карточка цели на карте', path: 'Настройки → Игра', asks: 'что делать дальше убрать скрыть вернуть цель задание подсказка карточка обучение', target: settings('gameplay') },
  { id: 'random-events', title: 'Случайные события: включить и выключить', path: 'Настройки → Игра', asks: 'случайные события отключить выключить сигналы', target: settings('gameplay') },
  { id: 'icarus-voice', title: 'Как часто говорит ИКАР', path: 'Настройки → Игра', asks: 'икар говорит реплики болтает замолчать голос тише реже', target: settings('gameplay') },
  { id: 'ask-demolish', title: 'Спрашивать перед сносом', path: 'Настройки → Игра', asks: 'снос подтверждение вопрос спрашивать', target: settings('gameplay') },
  { id: 'name', title: 'Имя в игре', path: 'Профиль', asks: 'имя ник никнейм поменять сменить изменить переименовать назвать', target: PROFILE },
  { id: 'password', title: 'Сменить пароль', path: 'Профиль', asks: 'пароль поменять сменить изменить забыл взломали', target: PROFILE },
  { id: 'devices', title: 'Выйти на других устройствах', path: 'Профиль', asks: 'выйти устройства аккаунт выход сеанс вход чужой телефон', target: PROFILE },
  { id: 'stats', title: 'Статистика партии', path: 'Профиль → Статистика', asks: 'статистика сколько построил наиграл время итоги', target: PROFILE },
  { id: 'save-back', title: 'Вернуться назад', path: 'Сохранения', asks: 'откатить откат вернуть назад отменить прошлое копия вчера ошибся восстановить', target: SAVES },
  { id: 'save-new', title: 'Новая игра', path: 'Сохранения → Новая игра', asks: 'новая игра начать заново сначала вторая партия другая слот удалить партию', target: SAVES },
  { id: 'save-file', title: 'Сохранить партию в файл', path: 'Сохранения', asks: 'файл скачать перенести экспорт импорт загрузить', target: SAVES },
  { id: 'sandbox', title: 'Песочница', path: 'Сохранения → Новая игра → Песочница', asks: 'песочница творческий режим бесконечные ресурсы эксперимент', target: SAVES },

  // ——— фабрика
  { id: 'warehouse', title: 'Склад', path: 'Склад', asks: 'ресурсы сколько есть запас хранится копится полный заполнен вместимость лимит', target: { to: 'warehouse' } },
  { id: 'pin', title: 'Закрепить ресурс в верхней строке', path: 'Склад', asks: 'закрепить ресурс шапка верхняя строка показывать убрать', target: { to: 'warehouse' } },
  { id: 'more-storage', title: 'Построить склад', path: 'Строительство → Склады', asks: 'склад увеличить расширить вместимость место мало полный конденсатор хранилище накопитель', target: { to: 'catalog', category: 'storage' } },
  { id: 'more-energy', title: 'Построить электростанцию', path: 'Строительство → Энергия', asks: 'энергия электричество свет ток не хватает генератор станция солнечная минус дефицит', target: { to: 'catalog', category: 'energy' } },
  { id: 'more-ore', title: 'Построить добычу', path: 'Строительство → Добыча', asks: 'шахта добыча бур руда железо лёд углерод жила копать', target: { to: 'catalog', category: 'mining' } },
  { id: 'more-factories', title: 'Построить завод', path: 'Строительство → Переработка', asks: 'завод фабрика плавильня переработка построить поставить', target: { to: 'catalog', category: 'processing' } },
  { id: 'more-science', title: 'Построить лабораторию', path: 'Строительство → Наука', asks: 'лаборатория наука ои очки исследований быстрее центр', target: { to: 'catalog', category: 'science' } },
  { id: 'repair', title: 'Починить корпус базы', path: 'Бой', asks: 'починить ремонт корпус базы прочность разбит разрушена восстановить', target: { to: 'section', section: 'combat' } },
  { id: 'more-defense', title: 'Построить оборону', path: 'Строительство → Оборона', asks: 'турель турели щит оборона пушка защита поставить', target: { to: 'catalog', category: 'defense' } },
  { id: 'expand-field', title: 'Расширить поле', path: 'Ядро ИКАРа → Производство', asks: 'поле увеличить расширить больше мало места карта клетки размер', target: icarus('production') },
  { id: 'matrix', title: 'Производственная матрица', path: 'Ядро ИКАРа → Производство', asks: 'матрица детали', target: icarus('production') },
  { id: 'ecology', title: 'Экология', path: 'Энергия и экология', asks: 'экология загрязнение мусор отходы грязь переработчик', target: { to: 'ecology' } },
  { id: 'stuck', title: 'Здания, которые стоят', path: 'Здания → Простаивают', asks: 'стоит не работает простаивает стоят завод здание почему сломалось', target: { to: 'buildings', filter: 'stuck' } },
  { id: 'upgrade', title: 'Улучшить здание', path: 'Здания → карточка здания', asks: 'улучшить улучшение уровень апгрейд поднять повысить цена', target: BUILDINGS },
  { id: 'demolish', title: 'Снести здание', path: 'Здания → карточка здания', asks: 'снос снести удалить убрать разобрать сломать', target: BUILDINGS },
  { id: 'modes', title: 'Режим здания: форсаж, экономия, выключить', path: 'Здания → карточка здания', asks: 'режим форсаж экономия выключить отключить включить завод здание остановить ускорить', target: BUILDINGS },
  { id: 'rules', title: 'Правила здания и автопродажа', path: 'Здания → карточка здания → Настройки', asks: 'автоматизация правила условие автопродажа автозакупка сценарий если', target: BUILDINGS },
  { id: 'output', title: 'Сколько ресурса прибывает и убывает', path: 'Аналитика → Производство', asks: 'сколько производится делает тратится расход приход ресурса в минуту баланс', target: { to: 'analytics', tab: 'production' } },
  { id: 'payback', title: 'Окупаемость', path: 'Аналитика → Окупаемость', asks: 'окупаемость выгодно окупится roi что строить', target: { to: 'analytics', tab: 'roi' } },
  { id: 'income', title: 'Доход и расход в час', path: 'Аналитика → Кредиты', asks: 'доход расход зарабатываю кредиты деньги заработок сколько в час график', target: { to: 'analytics', tab: 'credits' } },

  // ——— ядро ИКАРа и престиж
  { id: 'demons', title: 'Подпрограммы', path: 'Ядро ИКАРа → Автоматика', asks: 'подпрограмма помощник автоматика демон аренда', target: icarus('automation') },
  ...(Object.keys(DEMON_DEFS) as DemonId[]).map(
    (id): Place => ({
      id: `demon-${id}`,
      title: DEMON_DEFS[id].name,
      path: 'Ядро ИКАРа → Автоматика',
      asks: `подпрограмма ${DEMON_ASKS[id]}`,
      target: icarus('automation'),
      isOpen: (_state, prestige) => isDemonUnlocked(id, prestige),
    }),
  ),
  { id: 'aegis', title: 'Эгида', path: 'Ядро ИКАРа → Оборона', asks: 'эгида помехи турели усилить автоматический ремонт', target: icarus('defense') },
  { id: 'nanoswarm', title: 'Нано-рой', path: 'Ядро ИКАРа → Оборона', asks: 'нано рой наноботы боты ремонт щита атака', target: icarus('defense') },
  { id: 'star-chart', title: 'Навигационная карта', path: 'Ядро ИКАРа → Разведка', asks: 'навигация звёздные карты аномалии быстрее экспедиция', target: icarus('recon') },
  { id: 'qp-upgrades', title: 'Улучшения за QP', path: 'Престиж → Улучшения', asks: 'qp квантовые очки потратить улучшения навсегда постоянные', target: { to: 'prestige', tab: 'upgrades' } },
  { id: 'blueprints', title: 'Чертежи', path: 'Престиж → Чертежи', asks: 'чертежи чертёж открыть здание купить qp', target: { to: 'prestige', tab: 'blueprints' } },
  { id: 'restart', title: 'Перезапуск', path: 'Престиж → Перезапуск', asks: 'перезапуск сбросить начать заново следующая глава забег', target: { to: 'prestige', tab: 'prestige' } },
  { id: 'planet', title: 'Сменить планету', path: 'Престиж → Перезапуск', asks: 'планета другая сменить перелететь перейти улететь карта', target: { to: 'prestige', tab: 'prestige' }, isOpen: (_state, prestige) => isFeatureUnlocked('maps', prestige) },
  { id: 'ascension', title: 'Вознесение', path: 'Престиж → Вознесение', asks: 'вознесение вознестись ap очки', target: { to: 'prestige', tab: 'ascension' } },
  { id: 'technologies', title: 'Технологии', path: 'Исследования → Технологии', asks: 'технологии дерево изучить открыть здание', target: { to: 'research', tab: 'tree' } },
  { id: 'repeatable', title: 'Повторяемые исследования', path: 'Исследования → Повторяемые', asks: 'повторяемые бесконечные взнос', target: { to: 'research', tab: 'repeatable' }, isOpen: (state) => state.ascension?.unlocks?.infiniteResearch === true },
  { id: 'mega-build', title: 'Строить мегаструктуру', path: 'Мегаструктуры → Стройка', asks: 'мегаструктура взнос внести сфера дайсона', target: { to: 'megastructures', tab: 'build' } },
  { id: 'endings', title: 'Концовки', path: 'Мегаструктуры → Концовки', asks: 'концовка финал конец игры пройти', target: { to: 'megastructures', tab: 'endings' } },

  // ——— деньги
  { id: 'trade', title: 'Продать или купить ресурс', path: 'Рынок → Торговля', asks: 'продать купить ресурс сырьё деньги заработать кредиты цена котировка докупить', target: { to: 'market', tab: 'spot' } },
  { id: 'contracts', title: 'Контракты', path: 'Рынок → Контракты', asks: 'контракт заказ доставка влияние заработать сдать', target: { to: 'market', tab: 'contracts' } },
  { id: 'orders', title: 'По своей цене', path: 'Рынок → По своей цене', asks: 'своя цена дождаться дешевле дороже отложенный ордер лимит', target: { to: 'market', tab: 'trading' } },
  { id: 'players-market', title: 'Торговля с игроками', path: 'Рынок → Игроки', asks: 'игроки биржа общая заявка ордер продать игроку', target: { to: 'market', tab: 'global', players: 'orders' } },
  { id: 'vault', title: 'Сейф', path: 'Рынок → Игроки → Сейф', asks: 'сейф внести вывести хранилище биржа спрятать', target: { to: 'market', tab: 'global', players: 'vault' } },
  { id: 'offers', title: 'Предложение одному игроку', path: 'Рынок → Игроки → Одному игроку', asks: 'обмен бартер другу передать подарить отправить игроку предложение', target: { to: 'market', tab: 'global', players: 'offers' } },
  { id: 'savings', title: 'Вклад', path: 'Финансы → Вклад', asks: 'вклад положить проценты копилка накопить банк', target: { to: 'finance', tab: 'savings' } },
  { id: 'invest', title: 'Фонды и акции', path: 'Финансы → Вложения', asks: 'фонды акции вложить инвестиции дивиденды котировка портфель', target: { to: 'finance', tab: 'invest' } },
  { id: 'bank-loan', title: 'Взять кредит в банке', path: 'Финансы → Займы', asks: 'заём займ кредит взять долг банк вернуть деньги', target: { to: 'finance', tab: 'loans', loans: 'bank' } },
  { id: 'player-loan', title: 'Займы у игроков', path: 'Финансы → Займы → У игроков', asks: 'займ заём у игроков игрок взять долг', target: { to: 'finance', tab: 'loans', loans: 'players' } },
  { id: 'lend', title: 'Дать в долг', path: 'Финансы → Займы → Я дал в долг', asks: 'дать долг одолжить займ игроку проценты', target: { to: 'finance', tab: 'loans', loans: 'lent' } },
  { id: 'advisor', title: 'Советник', path: 'Финансы → Советник', asks: 'советник совет куда вложить', target: { to: 'finance', tab: 'advisor' } },

  // ——— люди и записи
  { id: 'messages', title: 'Прошедшие сообщения', path: 'Журнал → Сообщения', asks: 'сообщение уведомление пропустил прочитать пропало исчезло история плашка', target: { to: 'journal', tab: 'messages' } },
  { id: 'lines', title: 'Что говорил ИКАР', path: 'Журнал → Реплики', asks: 'икар сказал реплика перечитать пропустил', target: { to: 'journal', tab: 'lines' } },
  { id: 'fragments', title: 'Архив ИКАРа', path: 'Журнал → Архив', asks: 'архив фрагменты сюжет история записи', target: { to: 'journal', tab: 'fragments' } },
  { id: 'find-guild', title: 'Вступить в гильдию', path: 'Гильдия → Найти', asks: 'гильдия вступить найти создать клан', target: { to: 'guild', tab: 'find' } },
];

/** Как спрашивают о разделах. Без «Меню» и самой «Справки»: их не ищут, стоя в них. */
const SECTION_ASKS: Record<Exclude<PanelSectionId, 'menu' | 'help'>, string> = {
  build: 'построить поставить здание каталог стройка завод',
  inspector: 'список зданий мои постройки улучшить уровень апгрейд',
  chains: 'цепочка из чего делается рецепт',
  power: 'энергия электричество баланс экология загрязнение почему минус',
  analytics: 'график аналитика производство сколько делает',
  research: 'исследование наука технология изучить открыть',
  demons: 'икар ядро улучшения',
  prestige: 'престиж перезапуск qp',
  culture: 'культура счастье достаток настроение жители',
  politics: 'политика влияние указ потратить',
  artifacts: 'артефакт надеть находка',
  megastructures: 'мегаструктура сфера дайсона',
  combat: 'бой волна враги напали атака оборона корпус угроза глитчи',
  fleet: 'флот корабль верфь боевой',
  expedition: 'экспедиция вылет корабль отправить',
  galaxies: 'галактика открыть перелёт',
  platforms: 'платформа построить космос',
  logistics: 'караван перевозка доставка платформа топливо логистика',
  market: 'рынок продать купить цена',
  trader: 'торговец обмен',
  finance: 'финансы банк деньги',
  quests: 'поручение задание квест награда',
  rewards: 'ежедневный подарок награда бонус забрать каждый день',
  plans: 'план список что построить заметка',
  daily: 'карта дня соревнование раз в день',
  achievements: 'достижение ачивка',
  archive: 'журнал события',
  chat: 'чат написать игрокам общение',
  guild: 'гильдия клан казна',
  contact: 'связь спросить помощь поддержка разработчик ошибка баг сломалось написать',
  settings: 'настройки',
};

const SECTIONS: readonly Place[] = (Object.keys(SECTION_ASKS) as (keyof typeof SECTION_ASKS)[]).map((section) => ({
  id: `section-${section}`,
  title: SECTION_LABEL[section],
  path: SECTION_LABEL[section],
  asks: SECTION_ASKS[section],
  target: { to: 'section', section },
}));

export const PLACES: readonly Place[] = [...SECTIONS, ...INNER];

/** Места, куда сейчас можно попасть: закрытого раздела в игре «нет», и поиск о нём молчит. */
export function openPlaces(state: GameState, prestige: number): Place[] {
  return PLACES.filter((place) => {
    const section = targetSection(place.target);
    return (section === null || canOpenSection(state, section, prestige)) && (place.isOpen?.(state, prestige) ?? true);
  });
}
