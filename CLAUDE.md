# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Язык проекта — русский: комментарии, подписи в UI, планы и коммиты пишутся по-русски.

## Что это

Idle/factory-игра «PROTOCOL: YGGDRASIL». Клиент — React 18 + TypeScript + Vite + Tailwind + Zustand,
рендер сетки — pixi.js, большие числа — break_eternity.js. Сервер — Express 5 + PostgreSQL:
аутентификация, серверные сейвы и слоты, общая биржа, гильдии, чат, админка, P2P-кредиты,
AI-оракул (DeepSeek). В production один процесс Node раздаёт `dist/` и `/api/*` с одного порта.

## Команды

```bash
npm run dev            # vite (5173) + node server/index.js (5174) через concurrently
npm run dev:web        # только фронт; /api проксируется на VITE_DEV_API_TARGET (по умолчанию 127.0.0.1:5174)
npm run dev:api        # только API
npm run typecheck      # tsc -b (strict, noUnusedLocals/Parameters)
npm test               # vitest run — ~460 файлов, ~4700 тестов; интеграционные на PostgreSQL без TEST_GUILD_DATABASE_URL пропускаются
npm run test:watch
npm run lint           # lint:labels + eslint .
npm run build          # tools/build.mjs: vite build в dist.next → карты кода в sourcemaps/ → подмена dist (прежняя — в dist.prev)
npm start              # NODE_ENV=production node server/index.js
npm run deploy:pm2     # build + pm2 startOrReload + deploy:check (падает, если сервер не ожил с новой сборкой)
npm run deploy:rollback  # вернуть dist.prev без пересборки; при другом формате сейва требует -- --force
node tools/gen-glyphs.mjs   # регенерация src/components/ui/icons/glyphs.ts
# сто виртуальных игроков против настоящего сервера; только на копии базы, в названии которой есть load
LOAD_DATABASE_URL=postgres://…/mygame_load node tools/load-test/run.mjs --players=100 --seconds=60 [--restart|--storm]
```

Один тест / фильтр по имени:

```bash
npx vitest run src/features/gameStore.tick.test.ts
npx vitest run -t "за 5 секунд редкие подсистемы"
# тесты на базе — по одному файлу: общий advisory lock биржи даёт под нагрузкой ложные таймауты
TEST_GUILD_DATABASE_URL=postgres://… npx vitest run --no-file-parallelism server
```

`.env` обязателен даже локально: `server/db.js` бросает исключение без `DATABASE_URL`, а игра
за формой входа (`AuthForm`) — без API поиграть нельзя. Шаблон — `.env.example`, деплой —
[DEPLOY_DEBIAN.md](DEPLOY_DEBIAN.md).

## Архитектура клиента

Где живёт каждое правило и что сломается от второго такого же — [docs/WHERE_RULES_LIVE.md](docs/WHERE_RULES_LIVE.md): смотреть туда,
прежде чем заводить новый расчёт, переход между разделами, уведомление или срок.

**`src/features/gameStore.ts` (~10 700 строк) — один Zustand-стор со всем игровым состоянием**
(`GameState` из `src/core/gameTypes*.ts`). Ориентироваться в нём по grep, а не чтением целиком:
`tick: (dt) => {` на строке ~2450 — весь игровой шаг, внутри крупные фазы помечены капсом
(`ЭНЕРГОБАЛАНС`, `ГЕНЕРАЦИЯ ВАЛЮТ`, `ЗАГРЯЗНЕНИЕ`, `КУЛЬТУРА И СЧАСТЬЕ`, …).

Каталоги и начальное состояние — в ядре, а не в сторе: здания — `core/constants/buildings.ts`, секции новой
игры — `constants/initialState.ts`, бой базы — `constants/combatParams.ts` и `systems/waveEnemies.ts`, рынок —
`systems/baseMarket.ts`, сетка и жилы — `systems/baseGrid.ts`, вместимость — `systems/baseStorage.ts`, оплата и
возврат — `systems/baseStock.ts`. Ядро не берёт значений из `features/`: сторожит `features/layers.test.ts`.

Подсистемы тика вынесены в чистые модули `src/core/systems/` (`gridScan`, `energyBalance`,
`productionOutput`, `currencyGeneration`, `pollution`, `construction`, `jobs`, `demolition`,
`deposits`, `tickBuffers`, `tickSchedule`, `randomEventSchedule`, `adminGrant`) — там же лежат
их тесты. Новую логику тика добавлять туда, а не наращивать `gameStore`.

**Энергия** считается в одном месте — `energyBalance.ts`: оттуда берут числа и шапка, и панели, и списание
(в тике — один раз, в `settleEnergy`). При нехватке у всех зданий одна доля. Здания без выпуска (склады,
лаборатории, фермы, культура) платят долю паспортного расхода, которая растёт с часами игры, —
`supportUpkeep.ts`; предел доли (по умолчанию половина) стоит в редакторе, 0 выключает эту плату.

**Скорость шага.** Обычные числа считаются мимо библиотеки (`core/math/fastDecimal.ts`), поэтому `Decimal`
нельзя менять на месте: объект бывает общим. Между шагами живут вместимость складов (`storageCaps.ts`),
разбор буферов (`tickBuffers.ts`) и маршруты (`logisticsRoutes.ts`); ключ каждого кэша — всё, из чего он
посчитан, и сбрасывать их руками не нужно. Районы и соседство ищут через `core/math/hexCellIndex.ts`.

**Месторождения** (`src/core/systems/deposits.ts`, bigplan 38) — раскладка жилами и их
истощение. Единственное место, где живут веса редкости, размеры пятен, запасы клеток и таблица
«какому зданию нужна какая жила». Запас клетки задаётся в ЧАСАХ работы добытчика первого
уровня, а не в единицах: ставки у зданий разные. Выработанная жила = разрушенное здание;
отдельного флага в сейве нет, состояние вычисляется из остатка (`isTileRuined`).

**Два правила, нарушение которых уже приводило к молчаливой потере прогресса:**

1. Никакого вложенного `set()` внутри апдейтера `set((state) => …)`: внешний `return state`
   вернёт снимок до вложенного вызова и откатит начисление.
2. Действия-побочки (`completeMap`, достижения, сигналы) вызываются из игрового цикла, а не
   из `tick` — см. `src/hooks/useOptimizedGameLoop.ts`.

**Вход и игра — разные файлы.** `App.tsx` — только форма входа и экраны до игры, сама игра — `GameApp.tsx`,
грузится следом (`hooks/useGameModule.ts`). Импорт в `App.tsx` чего-то, что тянет игровой стор, возвращает
форме входа весь мегабайт игры; сторожит `App.imports.test.ts`.

**Игровой цикл** — `useOptimizedGameLoop`: rAF на полной частоте для UI, `tick()` с фиксированным
шагом 5 раз/с, а пока идёт бой у базы или платформы — 10 (оба числа в редакторе). Непосчитанное время догоняется, но не больше 3 с и не больше половины
кадра — `core/systems/stepClock.ts`. Формула в тике не должна зависеть от длины шага: проверяет
`gameStore.stepRate.test.ts` на 20, 10 и 5 шагах/с. Редкие проверки (достижения,
финансы, завершение карты, автосейв) идут по своим интервалам.

**Сохранения — `src/features/gameSave.ts` (единственный владелец сериализации).**
Все Decimal пишутся через `encD` / читаются через `decD` (у `Decimal.toJSON` есть `toString`,
поэтому «сырой» спред даёт валидный JSON и ломается позже как `x.sub is not a function`).
`deserializeGame` тотальна: у каждой секции есть fallback на `INITIAL_*`, она не бросает и не
пишет `undefined`. Схема версионируется (`SAVE_VERSION`, таблица `MIGRATIONS`). `gameSave` не
ссылается на `gameStore`: начальные значения он берёт из ядра.

Снимок финансов подмешивается к payload в `gameStore` (`serializeFinance`/`hydrateFinance`),
потому что `serializeGame` работает только с `GameState`.

`src/features/saveRevision.ts` — что вкладка знает о своём сейве: слот, рабочая строка, ревизия и
`loaded`. Слот и строка живут в памяти вкладки (слот — ещё в sessionStorage, для F5), а не в localStorage: он один на все вкладки. Без
`loaded` не пишется ничего; расхождение ревизии → 409 и вопрос игроку, а не тихая перезапись.

**Персистентность живёт на сервере, а не в localStorage.** Настройки, закреплённые ресурсы,
текущий слот — через `src/utils/settingsApi.ts`; UI-префы и фильтры — секция `uiPrefs` в сейве
слота. Список ключей, вычищаемых из localStorage, и причины — в `src/utils/cleanupLocalStorage.ts`.

**Сейв становится состоянием в одном месте — `applyLoadedSave` (`gameStore`).** Через него идут и
вход в игру, и открытие копии. Он сначала собирает весь патч, потом применяет его одним `setState`;
нечитаемый сейв — исключение, а не новая партия. Когда можно писать, решает
`src/features/savePolicy.ts`, порядок записи и история — [docs/MULTIPLE_SAVES_SYSTEM.md](docs/MULTIPLE_SAVES_SYSTEM.md).
Новое поле `GameState` добавляют ещё и в `saveRoundtrip.fixture.ts`.

**Сейф биржи меняется только вместе с сейвом** — `PUT /api/saves` с полем `vaultOp` (`server/vault-ops.js`,
на клиенте `saveWriter.ts` + `vaultBridge.ts`): ресурс перекладывает сервер, одной транзакцией. Отдельного
запроса «внести» нет намеренно: он удваивал ресурс при сбое и в двух вкладках. Старую копию или версию из
истории открывает тоже сервер — `POST /api/saves/:id/open`: у каждой строки сейва свой `vault_seq`, и всё,
что проведено с сейфом после неё, отменяется той же транзакцией. Записать данные копии в рабочую строку
обычным `PUT` нельзя: внесённое останется и в партии, и в сейфе (bigplan 62). Заёмное у банка в сейф не вносится
(`borrowedDeposit.ts` и сервер, 400 `BORROWED_DEPOSIT`): сейф переживает престиж, а долг — нет.

**Деньги и склад базы.** `resources[*].amount` — зеркало `grid.buffers.base`, и ближайший шаг его
перетирает: списывать и возвращать только через `payFromBase`/`refundToBase`. Лимит склада не даёт
копить, но не отбирает лежащее (`core/systems/stockCeiling.ts`). Награды ресурсами — через
`core/systems/rewardGrant.ts`: что не влезло, приходит кредитами. Действия над клеткой идут на
АКТИВНУЮ сетку — базу или платформу (`core/systems/activeGrid.ts`).

**Здание стоит и ресурсов, и ₡** (`calculateCost` + `calculateCreditCost`, обе — через `buildingCostMultiplierOf`:
политики, престиж, планета). Уплаченные ₡ помнит клетка (`grid.tilePaidCredits`, за улучшения — `tileUpgradeCredits`), и возврат
считается от них, а не от нынешней цены: здания, поставленные до списания, кредитов не вернут. Множитель цены — в редакторе, 0 выключает.

**Поставить здание** — только через `features/placement.ts`: карта и каталог обязаны задать один и тот же вопрос. Мимо него строили
молча вне энергосети (bigplan 71). «Переставить» — та же рука (`takeToMove`), цена и запрет для шахт — `moveBuilding.ts` (bigplan 80). Открыт ли раздел, решает `core/systems/sectionAccess.ts`: ссылку в закрытый не показывают.

**Цена на рынке базы одна** — `core/systems/marketPrice.ts`: её берут ручная торговля, автопродажа,
Брокер и ордера. Покупка всегда дороже продажи, иначе круг «купил — продал» печатает кредиты.
Акции торгуются только по ценам сервера (`financeParams.ts` — лимиты и условия).

**Доход вложений** — `core/systems/investmentIncome.ts`: ставки за час, выплата раз в полчаса, потолок суммы, время сервера, а долги
банку и игрокам вычитаются из вложенного. Любая новая доходность обязана пройти через это же, иначе «занял и вложил» печатает кредиты.

**Остальные сторы** (`src/features/`): `financeStore`, `marketStore`, `uiStore` (какая панель
открыта + массовое выделение клеток), `advisorStore`, `adminStore`, `analyticsStore`,
`chatStore`, `plansStore`. Культура живёт в `gameStore` (`state.culture`): отдельный
`cultureStore` никто не обновлял, и панель культуры показывала вечные нули (bigplan 52).

**Показанные ставки берут у шага, а не считают второй раз.** «Цепочки», «Аналитика», шапка и прогноз престижа
читают `core/systems/outputMeter.ts` — множители, которые шаг записал сам. Новый множитель выпуска добавляют в
`multiplierOf` (`gameStore`), и экраны узнают о нём сами. Бонусы планет — `mapBonuses.ts`, счастье —
`happinessProduction.ts`, временные бусты — `activeBoosts.ts`.

**Песочница** («Творческий режим») не даёт QP, вознесения и взноса в сейф биржи: иначе ×10 к выпуску уходит в
настоящую игру. Что запрещено и что об этом написано игроку — `SANDBOX_RULES`.

**Перезапуск забега** (престиж, вознесение, смена карты) идёт через `restartRun` (`saveActions.ts`): прежняя станция остаётся в «Вернуться
назад». Сбрасывает и банк: вклады, кредиты, акции — `resetRunFinance`. Мегаструктуры оплачивают взносами (`megastructureFunding.ts`): внесённое лежит отдельно от склада.

**Взносы** — общий счёт в `core/systems/funding.ts`: мегаструктуры отдают внесённое назад и сгорают с престижем, повторяемые исследования
(`repeatableFunding.ts`) переживают престиж и назад не отдают — иначе это сейф мимо «Квантовой Памяти».

**Новый шаг сценария в главе, которую уже кто-то проходит**, получает `addedIn` и увеличенный `SCENARIO_STEP_SET` (`constants/scenario.ts`):
без этого у прошедших главу закроется «Престиж». Сверка при чтении сейва — `settleAddedSteps`.

**Флот** в бою один на базу, платформы и караваны — `fleetBattle.ts`: корабль в каждый момент в одном месте.

**Оборона базы и платформы — разные здания.** Бой базы считает только `turret_mk1`/`shield_mk1`,
бой платформы — турели, щитовые генераторы и бронепластины платформы; где что работает —
`core/systems/defensePlacement.ts`, и ставить оборону на чужую сетку нельзя. Саму платформу
можно построить, только когда открыта турель платформы (`platformBuildLock`, bigplan 58): иначе
первая волна сносит её за минуты.

**Волны базы растут от угрозы** (`core/systems/waveThreat.ts`, bigplan 72): отбитая волна её поднимает, пробитая база опускает. Исход
следующей волны наперёд считает `waveForecast.ts` — новый множитель обороны добавляют и в `waveDefenseOf`, иначе «Бой» разойдётся с боем.

**Списки производства** (`plansStore` + `src/components/game/plans/`, bigplan 37) — свои чек-листы
игрока «что построить» с заметками. Живут в отдельных таблицах на сервере (`server/plans.js`),
а НЕ в сейве: сейв целиком перезаписывается автосейвом с оптимистичной блокировкой ревизии, и
отметка «сделано» из второй вкладки терялась бы вместе с конфликтом. Развёртку «что нужно, чтобы
это сделать» (какие здания построить, что добыть) считает чистый `src/core/plans/planChain.ts`;
клик по ресурсу в ней добавляет подплан — пункт с `parent_item_id`, дерево собирает
`src/core/plans/planTree.ts` (глубина не больше 4, удаление уносит подпланы).

**Размер поля** меняет только «Расширить поле» (`runGridSize` в gameStore: размер карты +
2×уровень). Загрузка сейва и зум поле не растят; при расширении база закрепляется на своей клетке
(`grid.basePos`, `getBasePos`), а не уезжает в новый центр.

## Обязательные соглашения

**Подписи.** В JSX никогда не попадает сырой игровой id. Только `resourceLabel()`,
`depositLabel()`, `technologyLabel()` и т.п. из `src/core/i18n/label.ts`; словари — в
`src/core/constants/labels.ts`. Самодельная «локализация» через `id.replace(/_/g, ' ')` запрещена.
Проверяет `npm run lint:labels` (`tools/check-raw-labels.mjs`) с явным allowlist.

**Названо место — оно нажимается** (bigplan 73). Здание, технология, раздел или причина в совете, цели и тревоге — это `PlaceLink` или
кнопка на `GoalTarget` (`core/systems/goalLinks.ts` решает «куда», `features/goalNavigation.ts` открывает). Меню — `constants/menu.ts`,
названия разделов — `constants/sectionLabels.ts`: второй подписи раздела в коде быть не должно. Второй заголовок внутри раздела не ставят.
«Что держит выпуск» — одно на все экраны (`core/systems/productionHold.ts`), улучшения «Ядра» — `icarus/UpgradeRow.tsx`. Уведомление с
клеткой (`tile`) ведёт к ней карту, рядовое (`routine`) на телефоне не показывают.

**Числа.** Всё крупное — `Decimal` (break_eternity). Создание — `D()`, вывод — `formatNumber`,
`formatExact`, `formatPercent`, `formatMultiplier`, `formatRate`, `formatTime` из
`src/core/math/format.ts`.

**Параметры игры.** Число баланса, цвет или подпись, которые может захотеть поменять
администратор, объявляются через `defineNumber`/`defineInt`/`defineColor`/`defineText` из
`src/core/tuning/tuning.ts` и читаются `PARAM.get()` в месте использования (не копией в
модульную константу). Объявление само появляется в «Редакторе игры» админки; правки каталога
зданий — `src/core/tuning/buildingTuning.ts`. Подробно — [docs/TILE_EDITOR.md](docs/TILE_EDITOR.md).

**Сетка гексагональная у всех карт (квадратов нет с bigplan 50), плоский верх, раскладка odd-q.**
Логика соседства — `core/math/hexGeometry.ts`,
пиксели — `core/math/hexLayout.ts`; координата клетки всегда означает ЦЕНТР. Рендер —
`components/game/FactoryGrid.tsx` на pixi.js. Карта рисуется, только когда изменилось видимое:
решает `core/systems/mapRedraw.ts`, а что именно видно из буферов и запасов жил — `mapSignature.ts`.
Новое, что рисуется на клетке, обязано попасть в подпись или в зависимости сцены, иначе не обновится.

**UI.** Тёмная палитра в духе Industry Idle (Dracula), плоские панели. Готовые примитивы —
`src/components/ui` (`Panel`, `Stat`, `Meter`, `Tabs`, `Modal`, `PanelBoundary`, `GameIcon`).
Иконки — Material Icons из сгенерированного `icons/glyphs.ts`: файл руками не правят, новые
иконки добавляют в `MAP`/`EXTRA` в `tools/gen-glyphs.mjs` и перегенерируют.
Тяжёлые и редко открываемые модалки грузятся через `lazy()` и монтируются только когда открыты.

**Комментарии объясняют ПОЧЕМУ**, часто с ссылкой на пункт `bigplan.md` и на то, что было
сломано раньше. Этот стиль стоит сохранять: он и есть основная документация решений.

## Сервер

`server/index.js` — точка входа: middleware (`http-middleware.js`: security headers, таймаут
запроса, compression, rate limit), auth (сессионные токены, `auth-password.js`), settings/
preferences, слоты (`/api/slots`) и сейвы (`/api/saves`), SSE-поток `/api/stream`
(`realtime.js`), health-check `/api/health` (503, если нет базы или файлов сборки). Слоты и сейвы —
`saves.js` + `save-history.js`, раздача `dist/` — `static-site.js`, ожидание базы при старте и пропуск
лишних `ALTER` — `db-startup.js`. Фичи подключаются фабриками маршрутов:
`market.js` + `market-sim/`, `market-vault.js`, `guilds.js`, `chat.js`, `admin.js`,
`p2p-lending.js`, `offline-trading.js`, `plans.js`, `ai.js` + `ai-oracle.js`,
`account-security.js` + `mailer.js` (сброс пароля по ссылке из письма, смена пароля, список
сессий; bigplan 55, [docs/AUTH_SYSTEM.md](docs/AUTH_SYSTEM.md)). E-mail ищется по `LOWER(email)`
и пишется в нижнем регистре (`auth-policy.js`): сравнение с учётом регистра не пускало игроков.

Лимит JSON-тела — 24 МБ: сейв развитой базы легко превышает 1 МБ, и старый дефолт express
давал 413, а автосейв на клиенте ответ не проверял.

Схема БД создаётся идемпотентно в `initDb()` (`CREATE TABLE IF NOT EXISTS` + `ALTER TABLE …
ADD COLUMN IF NOT EXISTS`) при старте сервера. Файлы `server/migration_*.sql` — разовые
миграции, применяются вручную через `psql $DATABASE_URL -f …`. Пул Postgres настроен под ~100
игроков (`PG_POOL_MAX`, `statement_timeout`) — параметры и обоснование в `server/db.js`.

В production express раздаёт `dist/`, отдаёт SPA-fallback на все не-`/api` пути и отвечает 404
на любой `*.map`; сами карты кода после сборки лежат в `sourcemaps/` вне раздаваемой папки
(`sourcemap: 'hidden'` в `vite.config.ts`). Отсутствующий `/assets/*` — тоже 404, а не index.html;
файлы прошлых сборок лежат рядом неделю, чтобы открытые вкладки пережили выкатку. Сжимаются они один раз
и отдаются из памяти (`packedAssets`, bigplan 70).

**Усиления за казну гильдии** (bigplan 64, [docs/GUILD_TREASURY_PLAN.md](docs/GUILD_TREASURY_PLAN.md)) — `guild-boosts.js`:
цена, сила и сроки считаются на сервере, шаг игры берёт готовый список из `core/systems/guildBoosts.ts`. Опыт гильдии — от
`guilds.treasury_total` (внесено за всё время), а не от остатка казны; за сделки — только с чужими и не больше десяти в сутки с одним
партнёром (`guild-progress.js`, bigplan 69).

**Персонаж в «Связи»** (bigplan 66, [docs/CHARACTERS_PLAN.md](docs/CHARACTERS_PLAN.md)) — `contact-character.js` решает, чья очередь
отвечать, `ai-character.js` — что ответить (чистый модуль, проверяет каждое число и название). Состояние диалога меняют только под
замком `withThread`. Знания — `ai-knowledge.json`: **поправили справку, здание или шаг сценария — `npm run gen:knowledge`**, иначе
не пройдёт `aiKnowledge.test.ts`. Качество ответов — `tools/ai-eval` (платные запросы к модели).

**Персонажи на бирже и в общем чате** (bigplan 67) — `server/characters/`: `roster.js` — кто они и готовые фразы, `economy.js` — чистый шаг
хозяйства, `lender.js` — займы, `index.js` — счета и заявки, `chat.js` — кому отвечать. Кредиты станция получает только до капитала и не
быстрее `character.trade_daily`: ослабил — деньги печатаются, сторожат 30-дневные симуляции. Числа в репликах берут из заявки, а не у модели.

**Гильдия персонажей** (bigplan 68) — `server/characters/guild.js`: обычная строка `guilds`, лидер — счёт Старшей смены. Персонажи не занимают
мест, не считаются активными, а их взносы не растят `treasury_total`: иначе ими накручивали бы силу и уровень. Сторожит `guild-abuse.test.js` —
30 суток, где вместе с `Date.now` подменён и `NOW()` в SQL.

**Другие игроки видят только «Имя в игре»** (bigplan 73) — `player-names.js`: почта, даже её начало, наружу не уходит; пока имя не выбрано —
«Игрок-4821». Сторож обходит ответы и поток, новый маршрут с именами берёт их оттуда же.

**Связь с разработчиком** (bigplan 65) — `contact.js` и `ContactPanel.tsx`: личный диалог, открытый с первой минуты, в отличие от
чата. «Ждёт ответа» считается по номеру сообщения (`handled_id`), а не флагом. Нейросеть — `ai-connection.js`: адрес, модель и ключ
задаёт администратор в админке; ключ шифруется паролем из `DATABASE_URL` и наружу не отдаётся.

Таблицы биржи и чатов чистит `market-retention.js` (сроки — в начале файла, `MARKET_RETENTION=0`
выключает). Удаление игрока начинается с расчёта его сделок и займов — `player-exchange-cleanup.js`.

`vite.config.ts` вручную режет вендорные чанки (pixi, charts, motion, icons, math, react).
Правила там неочевидны и защищают от циклов между чанками (react/use-sync-external-store/
commonjsHelpers) — менять только прочитав комментарии.

## Тесты и линт

`vitest.config.ts` — окружение `node`, без jsdom: тестируется ЧИСТЫЙ слой (форматирование,
резолвер подписей, сериализация и миграции сейвов, кредиты, очередь стройки, подсистемы тика,
плюс серверные `server/**/*.test.js`). Компоненты и сторы намеренно не тянутся.

ESLint: часть правил — `warn` осознанно (накопленные `any`, `react-refresh/only-export-components`),
чтобы команда линта оставалась проходимой; ошибками остаются неиспользуемые переменные, правила
хуков и т.п. `argsIgnorePattern: '^_'` — принятый способ сказать «параметр нужен по сигнатуре».

## Планы и история

`bigplan.md` — рабочий список задач и разбор корневых причин (пункты нумерованные, `[x]` —
сделано); комментарии в коде и сообщения коммитов ссылаются на его пункты («bigplan 22»).
Остальные корневые `.md` (`PLANGLOBAL.md`, `NEW_GAME_PLAN.md`, `infinitely.md`, `balance.md`,
`ui-design.md`, …) — историческая проектная документация; актуальное состояние систем описано
в `docs/`.

## Протокол работы в паре

Подключён импортом, а не копией: копия молча отстаёт от сервера.
@aichat-protocol.md
