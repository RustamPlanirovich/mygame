# Первая глава, престиж и мета: где что живёт

Актуальное состояние систем, появившихся по плану [Scens/19](../Scens/19-Первая-глава-как-обучение-и-азарт.md)
(bigplan 49). Разбор решений и «почему именно так» — там; здесь — карта кода.

## Разделы первого забега открываются шагами цепочки

| Что | Где |
|---|---|
| Шаги цепочки, поле `opens` (разделы и вкладки каталога, которые шаг открывает) | `src/core/constants/scenario.ts` |
| Замки `isSectionOpen` / `isBuildCategoryOpen` (глава И шаг; шаг — только при нуле престижей и без `scenario.unlockedAll`) | `src/core/constants/chapters.ts` |
| Вызывающие: меню разделов, рельса, каталог | `SidePanel.tsx`, `QuickRail.tsx`, `BuildPanel.tsx` |
| «Не нужно» = `dismissed` + `unlockedAll`; цепочка идёт и при закрытой подсказке | `gameStore.dismissScenario`, блок «ПРОДВИЖЕНИЕ СЦЕНАРИЯ» в тике |
| Реплики ИКАРа при открытии раздела и в конце главы | `src/core/icarus/lines.ts` — `sectionOpenedLines()`, `chapter_cleared` |

| Карточка цели: первой строкой задание со счётчиком и тем, чего не хватает; после шагов главы — перезапуск или вознесение (bigplan 71) | `core/systems/scenarioGoal.ts`, `ScenarioGuide.tsx` |
| Вспышка «✓ +300 ₡» считается от времени уведомления, а не хранится: другое уведомление её больше не «замораживает» | `core/systems/scenarioFlash.ts` |
| Окно «Глава N» после перезапуска: что открылось и первая цель. В сейв не пишется | `ChapterIntroModal.tsx`, `scenario.introChapter` |

Тесты: `firstRun.test.ts` (таблица «на каждом шаге нужный раздел уже открыт»), `sectionLines.test.ts`.

## Престиж — финал главы и расчёт по производству

| Что | Где |
|---|---|
| Пик стоимости производства за забег (`prestige.runPeakValuePerSec`), QP = ⌊√(₡/с)⌋ | `src/core/systems/runPeak.ts`, обновление в тике после ставок ресурсов |
| Разложение формулы, награда за главу `CHAPTER_CLEAR_QP`, прогноз по ставкам валют | `src/core/constants/prestige.ts` — `quantumPointBreakdown`, `forecastQuantumPointsInput` |
| Вход формулы и множители — одни на кнопку и экран | `gameStore.ts` — `quantumPointsInputOf`, `prestigeGainMultiplier` |
| Валюты: до порога — по тарифу, выше — `порог × (2√(очки / порог) − 1)`. Пороги в QP: кредиты и очки исследований 1 000, влияние 50 000 (bigplan 72) | `prestige.ts` — `softenedPoints`, параметры `prestige.qp.*_knee` |
| Галактика платит за первое открытие, раз за цикл вознесения: `prestige.paidGalaxies` | `core/systems/galaxyReward.ts` |
| Ворота: невыполненные шаги текущей главы | `chapters.ts` — `chapterStepsRemaining`; `performPrestige` без них — пустой вызов |
| Новый шаг в главе, которую уже проходят: `addedIn` у шага и `SCENARIO_STEP_SET` — иначе у прошедших главу закроется «Престиж» (bigplan 72) | `scenario.ts`; сверка при чтении сейва — `scenarioCycle.ts`, `settleAddedSteps` |
| Вехи Сферы Дайсона в главе 7: доля взносов, награды и счёт часов | `megastructureFunding.ts` — `fundingProgress`; `chapterSeven.test.ts` |
| Экран «останется / уйдёт / получишь», прогноз через 30 мин / 2 ч | `src/components/game/PrestigeRunSummary.tsx` |

Тесты: `runPeak.test.ts`, `prestige.test.ts`, `prestigeBreakdown.test.ts`, `galaxyReward.test.ts`, `gameStore.runPeak.test.ts`,
`gameStore.chapterGate.test.ts`, `gameStore.chapterSteps.test.ts` (шаги глав 6–7 и сейвы, начатые до них).

## Улучшения престижа действуют в забеге (bigplan 59)

| Что | Где |
|---|---|
| Сумма эффектов купленных улучшений | `prestige.ts` — `getTotalPrestigeBonuses` |
| Что из этого применяет забег: производство (с переключателем ×2), исследования, расход и выработка энергии, влияние, цена здания, время мегаструктур | `prestige.ts` — `prestigeRunMultipliers` (кэш по ссылке на `upgrades`) |
| Где применяется | тик: `dtFacilities`, `computeEnergyBalance`, `energyMult` клетки и обороны, `outputMultiplier` (энергия), `generateCurrencies`; `calculateCost` через `buildingCostMultiplierOf`; `startMegastructure` |
| Стартовые валюты и очки исследований (не считаются в QP) | `gameStore.ts` — `getRunStartCurrency`, `quantumPointsInputOf` |
| Награда тира 4 — своя концовка (`endingId`), концовки цикла — прошлые забеги плюс текущий | `prestige.ts` — `canBuyPrestigeUpgrade`, `endingRewardUpgrade`; `megastructures.ts` — `achievedEndingIds` |
| Улучшение без механики закрыто (`unavailableReason`), QP за «Квантовую Оптимизацию» возвращены | `prestige.ts`; миграция сейва v4 → v5 в `gameSave.ts` |

Тесты: `gameStore.prestigeBonuses.test.ts` (настоящий тик и буфер), `prestigeEndings.test.ts`,
`gameSave.autoPoliciesRefund.test.ts`.

## Дедлайны и «почему стоит»

| Что | Где |
|---|---|
| Бейдж «ВОЛНА m:ss» с первой минуты, чип «₡/с · держит: X» (то же число, что пик престижа) | `TopBar.tsx`; узкое место — `utils/bottleneckDetector` раз в секунду |
| «Стоит: нет ресурса / склад полон» с кнопкой «Где взять» | `inspector/OverviewTab.tsx` |
| Ярче покрытие энергосети, когда в каталоге выбран потребитель | `FactoryGrid.tsx` — `coverageEmphasis` |
| Реплики за три минуты до волны и о жиле на исходе (`DEPOSIT_LOW_RATIO`) | `icarus/lines.ts` |
| Первая волна самого первого забега — через 20 минут (дальше 10), первые три волны слабее; шаг «оборона» идёт сразу после стали | `combatParams.ts` — `firstWaveDelaySeconds`, `FIRST_RUN_SOFT_WAVES` |
| Волны растут с угрозой и главой, у слабой базы — слабеют (bigplan 72); что будет на следующей — раздел «Бой» | `core/systems/waveThreat.ts`, расчёт наперёд — `waveForecast.ts` |
| Чего не хватает накопителю, чтобы поставить турель или щит | `core/systems/defenseAdvice.ts` |
| Проба «честная цепочка успевает поставить турель до волны» (характеризационный тест) | `gameStore.firstSteel.test.ts` |

## Подпрограммы за мастерство

Требования по счётчикам ручных действий — `src/core/systems/demonMastery.ts` (`DEMON_MASTERY`),
счётчики — `stats.mastery` (пожизненные), растут в `placeSelectedBuildAt`, `researchTechnology`,
`upgradeBuildingAt`, `removeBuildingAt`, `sellResource`, `sellToTrader`, `buyResource`.
`toggleDemon` включает только освоенную; карточки «откроется после…» — `DemonsPanel.tsx`.

## Биржа: история цены и «моя маржа»

- Снимок котировок симулятора синтетикой в `market_price_history` на каждом тике —
  `server/market-sim/persistence.js` (`seedResourceQuotes`), чистка старше 7 дней раз в сутки.
- `GET /api/market/prices/:resource/history?hours=24` — корзины `server/market-price-history.js`.
- Клиент: `marketStore.fetchPriceHistory`, `market/PriceHistoryChart.tsx` во вкладке «Цены»;
  `core/market/tradeMargin.ts` и плитки в `market/TradeHistory.tsx` (история отдаёт `buyerFee`/`sellerFee`).

## Карта дня

- Сервер: `server/daily.js` — день по UTC, seed из даты, таблица `daily_runs`, `GET /api/daily`,
  `POST /api/daily/score` (лучший за день; сегодня и вчера).
- Клиент: `GameState.daily`, `gameStore.startDailyRun` (= `resetGame` + `mapRunPatch` с seed; жилы —
  из `core/math/seededRng.ts`), отправка пика через `DAILY_RUN_MINUTES` из `useOptimizedGameLoop`,
  панель `DailyMapPanel.tsx`. Забег живёт в отдельном слоте: панель переключает слот, кладёт
  метку в `sessionStorage` (`utils/dailyApi.ts`) и перезагружает страницу; `App.tsx` после
  `loadGame` запускает забег в свежем слоте или новую попытку, если счёт уже отправлен.
- Раздел открыт весь забег, что бы ни говорила глава (`core/systems/sectionAccess.ts`): в нём часы, пик и «В основную игру».

## Что не покрыто тестами

Компоненты (по конфигу vitest без jsdom): плашка «Стоит: …», чип в шапке, панели престижа, демонов
и карты дня проверялись вручную в браузере (скрипты playwright — в скрэтчпаде сессии, не в репо).
