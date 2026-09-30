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

Тесты: `firstRun.test.ts` (таблица «на каждом шаге нужный раздел уже открыт»), `sectionLines.test.ts`.

## Престиж — финал главы и расчёт по производству

| Что | Где |
|---|---|
| Пик стоимости производства за забег (`prestige.runPeakValuePerSec`), QP = ⌊√(₡/с)⌋ | `src/core/systems/runPeak.ts`, обновление в тике после ставок ресурсов |
| Разложение формулы, награда за главу `CHAPTER_CLEAR_QP`, прогноз по ставкам валют | `src/core/constants/prestige.ts` — `quantumPointBreakdown`, `forecastQuantumPointsInput` |
| Вход формулы и множители — одни на кнопку и экран | `gameStore.ts` — `quantumPointsInputOf`, `prestigeGainMultiplier` |
| Ворота: невыполненные шаги текущей главы | `chapters.ts` — `chapterStepsRemaining`; `performPrestige` без них — пустой вызов |
| Экран «останется / уйдёт / получишь», прогноз через 30 мин / 2 ч | `src/components/game/PrestigeRunSummary.tsx` |

Тесты: `runPeak.test.ts`, `prestige.test.ts`, `prestigeBreakdown.test.ts`, `gameStore.runPeak.test.ts`,
`gameStore.chapterGate.test.ts`.

## Дедлайны и «почему стоит»

| Что | Где |
|---|---|
| Бейдж «ВОЛНА m:ss» с первой минуты, чип «₡/с · держит: X» (то же число, что пик престижа) | `TopBar.tsx`; узкое место — `utils/bottleneckDetector` раз в секунду |
| «Стоит: нет ресурса / склад полон» с кнопкой «Где взять» | `inspector/OverviewTab.tsx` |
| Ярче покрытие энергосети, когда в каталоге выбран потребитель | `FactoryGrid.tsx` — `coverageEmphasis` |
| Реплики за три минуты до волны и о жиле на исходе (`DEPOSIT_LOW_RATIO`) | `icarus/lines.ts` |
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

## Что не покрыто тестами

Компоненты (по конфигу vitest без jsdom): плашка «Стоит: …», чип в шапке, панели престижа, демонов
и карты дня проверялись вручную в браузере (скрипты playwright — в скрэтчпаде сессии, не в репо).
