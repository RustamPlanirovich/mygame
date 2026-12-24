-- Удаление таблиц, которыми игра больше не пользуется (аудит 12.2026, п. 201).
--
-- Остались от облачной синхронизации (cloud_saves, save_backups, sync_*, user_devices) и от заявок
-- в гильдию. Код их не читает и с декабря 2026 не создаёт. Сам сервер их не удаляет никогда:
-- применяет владелец, один раз, сняв перед этим копию базы.
--
--   psql "$DATABASE_URL" -f server/migration_drop_unused_tables.sql
--
-- Хоть в одной таблице есть строки — не удаляется ничего: в сообщении будет, в какой и сколько.
-- Повторный запуск безвреден. CASCADE нет намеренно: чужая ссылка на таблицу — повод разобраться.

\set ON_ERROR_STOP on

BEGIN;
-- Игра в этот момент работает: ждать занятую таблицу дольше незачем, проще повторить.
SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
  -- save_backups ссылается на cloud_saves, поэтому стоит раньше.
  unused CONSTANT TEXT[] := ARRAY['save_backups', 'cloud_saves', 'sync_conflicts', 'sync_history', 'user_devices', 'guild_applications'];
  t TEXT;
  n BIGINT;
  filled TEXT := '';
BEGIN
  FOREACH t IN ARRAY unused LOOP
    CONTINUE WHEN to_regclass(t) IS NULL;
    -- Сначала блокировка, потом счёт: иначе строка успела бы появиться между проверкой и удалением.
    EXECUTE format('LOCK TABLE %I IN ACCESS EXCLUSIVE MODE', t);
    EXECUTE format('SELECT COUNT(*) FROM %I', t) INTO n;
    IF n > 0 THEN filled := filled || format(' %s — строк: %s;', t, n); END IF;
  END LOOP;

  IF filled <> '' THEN
    RAISE EXCEPTION 'Таблицы не пусты, ничего не удалено:%', filled;
  END IF;

  FOREACH t IN ARRAY unused LOOP
    CONTINUE WHEN to_regclass(t) IS NULL;
    EXECUTE format('DROP TABLE %I', t);
    RAISE NOTICE 'удалена %', t;
  END LOOP;
END $$;

-- Их служебные функции: первая чистила save_backups, вторая — триггер cloud_saves.
DROP FUNCTION IF EXISTS cleanup_expired_backups();
DROP FUNCTION IF EXISTS update_cloud_save_timestamp();

COMMIT;
