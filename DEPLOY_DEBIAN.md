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

В `.env` обязательно задать тот же пароль PostgreSQL. Порт и адрес — `PORT` и `HOST`: в шаблоне `8080` и `0.0.0.0`, то
есть игра открывается прямо по адресу сервера. Стоит за nginx или другим прокси — `HOST=127.0.0.1` и любой
свободный порт; команды ниже написаны для 8080.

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

Перед выкаткой, которая меняет схему базы или `SAVE_VERSION`, сделать копию: `/root/bin/mygame-backup.sh`
(раздел «Копии базы»).

**Возврат к прежней сборке** — `npm run deploy:rollback`. Прошлая сборка лежит рядом, в `dist.prev` (одна,
около 20 МБ): команда меняет её местами с `dist`, перезапускает сервер, ждёт проверку и печатает, как вернуть
код самого сервера. Пересборки нет, это секунды; повторный запуск возвращает всё обратно.

Если формат сейва в сборках разный, команда остановится и объяснит почему: старая игра запишет партию без
новых полей, и то, что в них лежало, пропадёт, а при поднятом `SAVE_VERSION` сервер вовсе откажет ей в записи.
Согласны на это — `npm run deploy:rollback -- --force`.

## Копии базы

Копию снимает `tools/backup-db.sh`. На сервере он стоит отдельно от репозитория, чтобы неудачная выкатка
не оставила базу без копий; после правки скрипта его нужно поставить заново:

```bash
install -m 700 tools/backup-db.sh /root/bin/mygame-backup.sh
crontab -e
# 10 4 * * * /root/bin/mygame-backup.sh >> /var/log/mygame-backup.log 2>&1
```

Копии лежат в `/root/backups/mygame`, хранятся **три последние**, считая снятые руками. Старая удаляется,
только когда новая снята и прочитана целиком; при любом сбое старые остаются, а в журнале появляется
строка с `ОШИБКА`. Копия лежит на том же сервере: от потери самого сервера она не спасает.

Проверить: `tail /var/log/mygame-backup.log; ls -la /root/backups/mygame`.

**Восстановление** — в новую базу, прежнюю не трогая: если копия окажется не той, будет к чему вернуться.

```bash
pm2 stop mygame
cd /root/mygame && set -a && . ./.env && set +a
psql "$DATABASE_URL" -c 'CREATE DATABASE mygame_restored'        # нет прав — от имени postgres
pg_restore --no-owner --exit-on-error -d "${DATABASE_URL%/*}/mygame_restored" /root/backups/mygame/ФАЙЛ.dump
# в .env заменить имя базы в DATABASE_URL на mygame_restored, затем:
pm2 restart mygame && npm run deploy:check
```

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
