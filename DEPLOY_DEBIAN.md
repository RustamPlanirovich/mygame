# Запуск на Debian через PM2

В production один Node.js-процесс отдаёт собранную игру и API на одном порту. Запросы `/api/*` больше не зависят от dev-proxy Vite.

## 1. Один раз: пакеты и PostgreSQL

Нужен Node.js 20 или 22, npm, Git и PostgreSQL. После их установки:

```bash
sudo systemctl enable --now postgresql
sudo -u postgres psql -c "CREATE USER mygame WITH PASSWORD 'CHANGE_ME';"
sudo -u postgres createdb -O mygame mygame
sudo npm install -g pm2
```

`CHANGE_ME` должен быть длинным случайным паролем. Если пользователь/БД уже созданы, эти две SQL-команды повторять не нужно.

## 2. Первый запуск

```bash
git clone <URL_РЕПОЗИТОРИЯ> mygame
cd mygame
cp .env.production.example .env
nano .env
npm ci
npm run build
pm2 start ecosystem.config.cjs --env production
pm2 save
```

В `.env` обязательно задать тот же пароль PostgreSQL. Для адреса `http://23.26.124.34:8080/` оставить `PORT=8080` и `HOST=0.0.0.0`.

Чтобы игроки могли сами восстановить пароль, в `.env` нужны `PUBLIC_URL` (адрес игры), `SMTP_URL`
и `MAIL_FROM` (почтовый ящик для отправки), и желательно `SUPPORT_CONTACT` — куда писать, если
письмо не пришло. Без SMTP форма «Забыли пароль?» отправляет к администрации, а ссылку сброса
выдают в админке: карточка игрока → «Ссылка для сброса пароля». Подробности —
[docs/AUTH_SYSTEM.md](docs/AUTH_SYSTEM.md).

После `pm2 save` выполнить выведенную PM2 команду `sudo env ... pm2 startup ...`, затем ещё раз `pm2 save`. Это вернёт игру после перезагрузки Debian.

## 3. Обновление из Git

```bash
cd ~/mygame
git pull --ff-only
npm ci
npm run deploy:pm2
pm2 save
```

`npm run deploy:pm2` собирает игру в `dist.next`, подменяет `dist` и в конце сам проверяет, что сервер
исправен и запущен именно с новой сборкой (`tools/check-deploy.mjs`, ждёт до 90 с). Завершился с
ошибкой — выкатка не удалась, даже если `pm2 status` показывает `online`. Файлы прошлых сборок лежат в
`dist/assets` ещё неделю, чтобы открытые вкладки не ломались.

Перед выкаткой, которая меняет схему базы или `SAVE_VERSION`, сделать копию:

```bash
set -a; . ./.env; set +a
pg_dump -Fc "$DATABASE_URL" -f ~/backups/mygame/mygame-$(date +%Y%m%d-%H%M%S).dump
```

**Возврат к прежней сборке** возможен, только если новая не подняла `SAVE_VERSION`: иначе сервер
откажется записывать поверх новых сейвов старым форматом, и прогресс игроков не будет сохраняться.

## Проверка

```bash
curl -f http://127.0.0.1:8080/api/health
npm run deploy:check
pm2 status
pm2 logs mygame --lines 100
```

Health-check отвечает 200 и `"ok":true`, когда база доступна и файлы сборки на месте; иначе — 503, и в
теле видно, что не так: `database`, `build.missing`, `market.stale`. Нет базы — первым делом
`pm2 logs mygame` и строка `DATABASE_URL`: сервер ждёт базу сам и перезапускать его не нужно.

## Firewall

Если UFW включён и порт закрыт:

```bash
sudo ufw allow 8080/tcp
```

Не коммитить `.env`: он уже игнорируется Git. Ключ DeepSeek, опубликованный в чате или Git, нужно отозвать и заменить.
