# Где живёт правило

Одно правило игры считается в одном месте, а экраны его только показывают. Здесь — куда идти за правилом и что сломается, если
завести второе. Общая картина и обязательные соглашения — в [CLAUDE.md](../CLAUDE.md), причины решений — в `bigplan.md`.

## Переходы между разделами

- **Дорога назад** — `core/systems/panelTrail.ts` и `features/panelBack.ts`. Раздел открывают через `open*` из `uiStore`, вкладку
  называют там же. `set*Tab` перед `open*` теряет прежнюю вкладку: «Назад» вернёт не туда.
- Меню, нижняя полоса и шапка начинают новый путь: они зовут `clearTrail()`.
- Каталог по ссылке открывает только `openCatalog(вкладка, здание)`: порознь прежняя ссылка оставляла своё здание, и новая
  меняла под ним вкладку. Фильтр в `uiPrefs` ссылка не трогает: игрок эту категорию не выбирал.
- Тяжёлый раздел грузится через `lazyWithRetry` (`components/ui`): оборванная загрузка предлагает повторить, а не роняет экран.
- Автофокус поля — только при `hasMouse()` (`utils/pointer.ts`): на телефоне он поднимает клавиатуру поверх раздела.

## Цель и ИКАР

- Что сделать до шага цели и в каком порядке — `core/systems/goalPlan.ts`; само задание — `scenarioGoal.ts`, куда ведёт —
  `goalLinks.ts`.
- Шаг засчитывается по достроенному зданию (`builtCount`). Освободить руку надо раньше — по `isStepAnswered`: он отвечает, хватит
  ли уже начатого.
- Паузы между репликами — `gapBefore` (`core/icarus/icarus.ts`): обычные, `news`, `alarm`. Исполненная реплика (`settled`,
  `obsolete`) над картой не висит.
- Совет о волне при нехватке энергии — `waveAdvice.ts`: «поставьте турель» там, где стоящим нечем стрелять, — плохой совет.

## Карта и рука

- Когда здание уходит из руки, решает только `features/placement.ts`: закрыт шаг цели, открыт другой раздел, ссылка ведёт к жиле.
- Какую жилу выделить и что приглушить — `core/systems/mapFocus.ts`; граница энергосети — `core/systems/powerZone.ts`, отдельным
  слоем.
- Заливки и грани клеток — спрайтами (`cellTexture.ts`), а не `Graphics`: на базе из 123 зданий перерисовка подешевела на треть.
- Хранится центр камеры (`cameraCenter`), а не сдвиг: сдвиг на другом экране открывал карту не там.
- Полосы внизу карты (`.hud-dock`) отступают на измеренную высоту угла — `useCornerRoom`. Мигание на карте — через
  `motionReduced()`: его выключает настройка «Движение на экране».

## Шапка, уведомления, журнал

- «Выпуск» в шапке — `core/systems/outputValue.ts`. Новый чип шапки получает подсказку через `hint()`.
- Плашки показывает только `core/systems/noticeQueue.ts`: срок считается от показа, а не от события.
- Записи — `core/systems/noticeLog.ts` и `features/noticeJournal.ts`; рядовое помечают `routine`, место — `link` или `tile`.
- Награда сигнала — `core/systems/signalReward.ts`: число на кнопке и начисленное берутся из одного расчёта.
- Серия ежедневных наград — от `dailyLogin.lastSeenAt` (по часам сервера): с прошлого захода не больше двух суток.

## Отлучка и время

- Порядок: `awayPlan.ts` (что стоит и что идёт) → `awayRun.ts` (счёт отрезками) → `offlineProgress.ts` (итог). Ставки — из
  измерителя шага (`meter.away`), слова — `awayText.ts`, прогноз «на сколько хватит» — `awayForecast.ts`.
- Сколько игрока не было, решает только `features/awayClock.ts` — по часам сервера. До его ответа не начисляется ничего.
- Новый срок в `GameState` («когда закончится») добавляют в `shiftTimers` (`core/systems/timeShift.ts`), «когда было» — в список
  истории сторожа `features/timeShift.test.ts`. Забытое поле после перевода часов останется в будущем.
- `ErrorBoundary` не импортирует игровой стор: он нужен и форме входа. Связь — через `setCrashReporter` и `setReloadSave`.

## Сохранения

Подробно — [MULTIPLE_SAVES_SYSTEM.md](MULTIPLE_SAVES_SYSTEM.md).

- Сброс забега — только через `restartRun` (`features/saveActions.ts`).
- Партия из файла помечена `file_run` (`server/file-run.js`). Новый путь взноса в общее — сейф, казна, заём — обязан её учитывать.
- Причину версии в истории пишет `save-history.js` (`detail`), слова игроку — `versionNote`.
- Можно ли прочитать сейв — `isReadableSave`.

## Рынок, биржа, банк

- Уведомления рынка — `server/market-notices.js`, займов — `server/p2p-notices.js`. Запись делают в транзакции события, рассылку
  (`pushNotices`, `pushLoanNotices`) — после COMMIT: иначе игрок узнаёт об откатившейся сделке.
- В тексте с сервера ресурс и число пишут как `{steel}`, `{882.13}`: раскрывает `core/i18n/noticeText.ts`. Готовое русское имя
  ресурса на сервере — вторая копия словаря.
- Сдача контрактов — `core/systems/contractDelivery.ts`; ввод сумм («1,5к», «половина») — `core/math/amountDraft.ts`.
- Предел дохода вложений — `core/systems/incomeCap.ts` и `incomeRoom` в `financeStore`; платёж банку — `collectDueLoans`.
- Советы инвестиций — `core/systems/advisorAdvice.ts`. Советник обещает только то, что умеет делать сам.

## Здания и оборона

- Раскладка и поиск каталога — `core/systems/catalogList.ts`; сколько жил свободно — `freeVeins.ts`; чем занять пункт «Планов» —
  `features/planSteps.ts`.
- Цена и нехватка — `formatPrice` (до тысячи целым, вверх), запас — `formatNumber`. Иначе «нужно 80.0» при запасе «80.0» —
  и купить нельзя.
- Настройка сразу многим — `core/systems/bulkSettings.ts`; простой клеток вне графа — `idleField` (`liveProduction.ts`).
- «Держит» — кнопка: что поможет и куда вести, решает `features/holdCure.ts`.
- Ответ о волне — `WaveOutlook` и `facedWave` (`waveForecast.ts`): один вердикт и один цвет на шапку, плашку, «Бой» и ИКАРа.
  Оборону, которая достроится к волне, прогноз считает. Состав живой волны случаен, поэтому у границы бой бывает легче и тяжелее:
  прогноз стоит на середине (замер на 25 жребиях, bigplan 77). «Прислать корабль» — `platforms/SendShip.tsx`.
- Сила одной турели и щита базы — `baseDefenseUnit` (`waveForecast.ts`), карточка здания — `defenseForce.ts`.
- Бой платформы — `platformFight.ts`, прогноз — `platformForecast.ts`, подвоз топлива — `platformExport.ts`, постройка —
  `features/platformBuild.ts`.
- Что не ставится на чужую сетку — `gridRefusal` (`defensePlacement.ts`, список `BASE_SUPPORT`). Ссылка, нажатая на платформе,
  остаётся на платформе — `stayOnGrid`.
- Новому зданию — значок в `core/constants/buildingEmoji.ts`.

## Престиж и покупки за очки

- Подарок нового забега — `core/systems/runStart.ts` (`prestige.runStart`); прогноз QP — `features/prestigeForecast.ts`.
- Несколько уровней разом — `prestigeLevelsFor` и `repeatableBulk`: цена и число уровней из одного счёта.
- Карточки, которые покупают подряд, не переставляют под курсором (`keepShopLayout`); невозвратную трату защищает
  `useClickGuard`.

## Админка

- Числа редактора показывают и разбирают только через `core/tuning/tuningText.ts`.
- Список правок — `core/tuning/configChanges.ts` и `server/config-changes.js`. Запись идёт с `baseVersion`: чужую правку сервер
  не затирает, а отвечает 409 `CONFIG_OUTDATED`.
- Админку открывает `openAdmin` (`features/adminWindow.ts`); версию сейва игрока возвращает `server/admin-saves.js`.
- Новому действию журнала — подпись в `ACTION_LABELS`: сторожит `auditSummary.test.ts`.
