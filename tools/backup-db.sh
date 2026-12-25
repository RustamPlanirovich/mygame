#!/usr/bin/env bash
# Копия базы игры. Ставится на сервер как /root/bin/mygame-backup.sh и запускается
# из cron раз в сутки; перед выкаткой её же запускают руками.
#
# Почему копия лежит вне репозитория: сломанная выкатка или `git reset` не должны
# оставить базу без копий.
#
# Хранится не больше трёх последних копий (решение владельца, 23.12.2026) — вместе
# с теми, что сняты руками. Старая удаляется, только когда новая снята и целиком
# прочитана: битый дамп вытеснил бы ротацией последний хороший.
#
# Копия лежит на том же сервере: спасает от ошибочного удаления и порчи данных,
# от потери самого сервера — нет.
#
#   MYGAME_ENV_FILE     откуда брать DATABASE_URL, по умолчанию /root/mygame/.env
#   MYGAME_BACKUP_DIR   куда класть, по умолчанию /root/backups/mygame
#   MYGAME_BACKUP_KEEP  сколько копий хранить, по умолчанию 3
#
# Восстановление — в DEPLOY_DEBIAN.md, раздел «Копии базы».
set -euo pipefail

env_file="${MYGAME_ENV_FILE:-/root/mygame/.env}"
dir="${MYGAME_BACKUP_DIR:-/root/backups/mygame}"
keep="${MYGAME_BACKUP_KEEP:-3}"

fail() { echo "$(date -Is) ОШИБКА: $*" >&2; exit 1; }

[[ "$keep" =~ ^[1-9][0-9]*$ ]] || fail "MYGAME_BACKUP_KEEP должно быть целым числом от 1, а не «$keep»"
[[ -r "$env_file" ]] || fail "не читается $env_file"

umask 077
mkdir -p "$dir"

# Две копии одновременно (cron и ручная перед выкаткой) спорили бы за ротацию.
exec 9>"$dir/.lock"
flock -w 600 9 || fail "другая копия снимается дольше 10 минут"

# Адрес базы разбирается в переменные PG*, а не передаётся аргументом: аргументы
# видны всем в `ps`, а в адресе лежит пароль.
read_pg_env() {
  python3 - "$env_file" <<'PY'
import shlex, sys
from urllib.parse import unquote, urlsplit
url = None
for line in open(sys.argv[1], encoding='utf-8'):
    line = line.strip()
    if line.startswith('DATABASE_URL='):
        url = line.split('=', 1)[1].strip().strip('"\'')
if not url:
    sys.exit('в файле настроек нет DATABASE_URL')
u = urlsplit(url)
for key, value in (('PGHOST', u.hostname), ('PGPORT', u.port), ('PGUSER', u.username),
                   ('PGPASSWORD', u.password), ('PGDATABASE', u.path.lstrip('/'))):
    if value:
        print(f'export {key}={shlex.quote(unquote(str(value)))}')
PY
}
pg_env="$(read_pg_env)" || fail "не удалось прочитать адрес базы из $env_file"
eval "$pg_env"

file="$dir/mygame-$(date +%Y%m%d-%H%M%S).dump"
part="$file.part"
trap 'rm -f "$part"' EXIT

# nice/ionice: на сервере живут ещё десятки проектов.
nice -n 10 ionice -c2 -n7 pg_dump -Fc --file="$part" || fail "pg_dump не снял копию, старые не тронуты"

# Полное чтение, а не `--list`: оглавление цело и у дампа, обрезанного на данных.
nice -n 10 pg_restore --file=/dev/null "$part" || fail "копия не читается, старые не тронуты"
# Не `| grep -q`: он закрывает трубу на первом совпадении, и с pipefail целая копия
# изредка считалась бы битой.
contents="$(pg_restore --list "$part")"
[[ "$contents" == *'TABLE DATA public game_save '* ]] || fail "в копии нет сохранений игроков, старые не тронуты"

mv "$part" "$file"

# Имя содержит дату и время, поэтому порядок имён — это порядок копий.
find "$dir" -maxdepth 1 -type f -name 'mygame-[0-9]*.dump' | sort -r | tail -n +"$((keep + 1))" | while IFS= read -r old; do
  rm -f -- "$old"
  echo "$(date -Is) удалена старая копия: $(basename "$old")"
done

bytes="$(stat -c %s "$file")"
copies="$(find "$dir" -maxdepth 1 -type f -name 'mygame-[0-9]*.dump' | wc -l)"
echo "$(date -Is) копия снята: $file ($bytes байт), всего копий: $copies"

# Отметка для вкладки «Сервер» в админке: по ней видно, что копии перестали сниматься (bigplan 77).
# Копия к этому времени уже лежит на месте, поэтому неудача здесь её не отменяет.
psql -qX -v ON_ERROR_STOP=1 -v bytes="$bytes" -v copies="$((copies))" <<'SQL' || echo "$(date -Is) отметка о копии не записана" >&2
CREATE TABLE IF NOT EXISTS ops_marks (key TEXT PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT NOW(), details JSONB NOT NULL DEFAULT '{}'::jsonb);
INSERT INTO ops_marks (key, at, details) VALUES ('backup', NOW(), jsonb_build_object('bytes', :bytes::bigint, 'copies', :copies::int))
ON CONFLICT (key) DO UPDATE SET at = EXCLUDED.at, details = EXCLUDED.details;
SQL
