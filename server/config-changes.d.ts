/** Типы для проверки, что клиент и сервер находят одни и те же правки (src/core/tuning/configChanges.test.ts). */
import type { ConfigChanges } from '../src/core/tuning/configChanges';

interface Tables {
  entries: Record<string, unknown>;
  tuning: Record<string, unknown>;
}

export const MAX_CHANGES: number;
export function configChanges(before: Tables, after: Tables): ConfigChanges;
