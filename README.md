# PROTOCOL: YGGDRASIL (Фаза Бесконечной Игры)

> 🎉 **Проект "Бесконечная Игра" Завершен!** - Все 6 фаз реализованы  
> 📚 См. полный отчет: [docs/INFINITELY_COMPLETE.md](docs/INFINITELY_COMPLETE.md)

## Технический Стек
- **Core:** TypeScript + Vite
- **UI:** React 18 + Tailwind CSS
- **State:** Zustand
- **Math:** break_eternity.js (поддержка чисел до e1e308)
- **Icons:** Lucide React

## Запуск
1. Установите зависимости:
   ```bash
   npm install
   ```
2. Запустите сервер разработки:
   ```bash
   npm run dev
   ```
3. Откройте ссылку в браузере (обычно http://localhost:5173).

Запуск production-сборки на Debian через PM2 описан в [DEPLOY_DEBIAN.md](DEPLOY_DEBIAN.md).

## Структура
- `src/core`: Игровая логика, типы, математика.
- `src/features`: Zustand сторы (состояние игры).
- `src/components`: React компоненты UI.
- `src/hooks`: Игровой цикл и другие хуки.
- `docs/`: Полная документация всех систем.

## Текущий статус
✅ **Полностью реализована "Бесконечная Игра":**
- [x] Ресурсная система с поддержкой больших чисел (до e1e308).
- [x] Покупка и улучшение зданий с динамической ценой.
- [x] Игровой цикл (Tick system).
- [x] Сохранение на сервере: автосохранение, ручные копии, история версий ([docs/MULTIPLE_SAVES_SYSTEM.md](docs/MULTIPLE_SAVES_SYSTEM.md)).
- [x] Киберпанк UI с современным дизайном.
- [x] **Phase 1:** Big Numbers System (break_eternity.js)
- [x] **Phase 2:** Ascension (2-уровневый престиж)
- [x] **Phase 3:** Repeatable Research (6 бесконечных исследований)
- [x] **Phase 4:** Building Evolution (42 эволюции зданий)
- [x] **Phase 5:** Procedural Galaxies (бесконечная генерация)
- [x] **Phase 6:** Artifacts System (5 редкостей, 10 типов эффектов)

### Дополнительные Механики:
- [x] Daily Login Rewards (календарь на 7 дней)
- [x] Time-based Rewards (контейнеры каждые 4 часа)
- [x] Signal Interception (Golden Cookie style)
- [x] Contract Analysis (умный анализ контрактов)
- [x] Production Chains (Factorio-style визуализация)
- [x] Power Grid (интегрированная энергосистема)
- [x] Достижения (50+ уникальных достижений)
- [x] Политики (33 политики в 6 категориях)
- [x] Флот и бои (корабли, враги, боссы)

## 🎯 Особенности Игры

### Бесконечная Прогрессия
- **Процедурные Галактики:** Бесконечная генерация уникальных галактик
- **Повторяемые Исследования:** Бесконечное улучшение 6 исследований
- **Эволюция Зданий:** Улучшение зданий до ×10 множителя
- **Артефакты:** Коллекционирование артефактов 5 редкостей

### Многослойный Престиж
1. **Prestige** (Quantum Points) - 18 улучшений
2. **Ascension** (Ascension Points) - глобальные множители

### Большие Числа
Поддержка чисел до **e1e308** (10^10^308) благодаря break_eternity.js

## 📚 Документация
- [Торговая гильдия](docs/TRADING_GUILD_IMPLEMENTATION.md) — торговля при малом онлайне, развитие и кредиты; [план реализации](docs/TRADING_GUILD_PLAN.md)
- [INFINITELY_COMPLETE.md](docs/INFINITELY_COMPLETE.md) - Полный отчет о завершении
- [BIG_NUMBERS.md](docs/BIG_NUMBERS.md) - Система больших чисел
- [ASCENSION.md](docs/ASCENSION.md) - Система вознесения
- [REPEATABLE_RESEARCH_IMPLEMENTATION.md](docs/REPEATABLE_RESEARCH_IMPLEMENTATION.md)
- [BUILDING_EVOLUTION_IMPLEMENTATION.md](docs/BUILDING_EVOLUTION_IMPLEMENTATION.md)
- [PROCEDURAL_GALAXIES_IMPLEMENTATION.md](docs/PROCEDURAL_GALAXIES_IMPLEMENTATION.md)
- [ARTIFACTS_IMPLEMENTATION.md](docs/ARTIFACTS_IMPLEMENTATION.md)
- [DAILY_REWARDS_IMPLEMENTATION.md](docs/DAILY_REWARDS_IMPLEMENTATION.md)
- [SIGNAL_INTERCEPTION_IMPLEMENTATION.md](docs/SIGNAL_INTERCEPTION_IMPLEMENTATION.md)

## 🚀 Игра Готова!
Цель достигнута: из игры на 8-10 часов создана игра с **бесконечным** контентом и прогрессией!

## 🎨 Оформление
Тёмная схема и иконки повторяют [Industry Idle](https://play.industryidle.com):
палитра Dracula (`#282a36` фон, `#f8f8f2` текст), плоские панели с волосяными
границами, радиусы 5px, без свечения.

Иконки — **Material Icons (filled)** от Google, [Apache License 2.0](https://github.com/google/material-design-icons/blob/master/LICENSE),
тот же набор, что использует Industry Idle. Контуры лежат в
[src/components/ui/icons/glyphs.ts](src/components/ui/icons/glyphs.ts) — это
сгенерированный файл, править его руками не нужно:

```bash
node tools/gen-glyphs.mjs   # берёт SVG из @material-design-icons/svg (devDependency)
```

Чтобы добавить иконку, впишите её в `MAP` (старое имя → имя Material) или в
`EXTRA` (имя Material как есть) в [tools/gen-glyphs.mjs](tools/gen-glyphs.mjs) и
перегенерируйте.
