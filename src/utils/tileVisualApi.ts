/**
 * Клиент редактора тайлов: обёртки над /api/tiles/*.
 *
 * Чтение доступно любому вошедшему игроку (это внешний вид карты), запись и работа с файлами —
 * только администратору; права проверяет сервер (server/tile-visuals.js), интерфейс лишь
 * прячет недоступное.
 */

import type { TileVisual } from '../core/tiles/tileVisual';
import { getAuthHeaders } from './settingsApi';

const API_URL = import.meta.env.VITE_API_URL || '';

export interface TileVisualConfig {
  version: number;
  /** Какой сохранённый набор сейчас на карте; null — набор удалён или его не было. */
  appliedPresetId: number | null;
  entries: Record<string, TileVisual>;
}

/** Строка истории: сохранённая конфигурация целиком, со своим названием. */
export interface TilePreset {
  id: number;
  name: string;
  /** true — служебный снимок «сохранение без названия»; такие чистятся по лимиту. */
  auto: boolean;
  entryCount: number;
  createdAt: string;
  updatedAt: string;
  createdBy: number | null;
}

export interface TilePresetWithEntries extends TilePreset {
  entries: Record<string, TileVisual>;
}

export interface TileAsset {
  name: string;
  url: string;
  bytes: number;
  source: 'builtin' | 'upload';
}

/** Ошибка запроса с кодом сервера — вызывающему хватает `message`, чтобы показать её игроку. */
export class TileApiError extends Error {
  // Поля объявлены явно: параметр-свойство в конструкторе запрещено (erasableSyntaxOnly).
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = 'TileApiError';
    this.code = code;
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        ...getAuthHeaders(),
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new TileApiError('NETWORK_ERROR', 0, 'Сервер недоступен.');
  }

  // Читаем текстом: пустое тело или ответ прокси не должны падать на JSON.parse.
  const raw = await response.text();
  let body: unknown = null;
  if (raw) {
    try {
      body = JSON.parse(raw);
    } catch {
      body = null;
    }
  }

  const record = (body ?? {}) as Record<string, unknown>;
  if (!response.ok || record.ok !== true) {
    const code = typeof record.error === 'string' ? record.error : `HTTP_${response.status}`;
    const message =
      typeof record.message === 'string' && record.message.trim() !== ''
        ? record.message
        : 'Запрос не выполнен.';
    throw new TileApiError(code, response.status, message);
  }
  return body as T;
}

type ConfigResponse = {
  version: number;
  appliedPresetId: number | null;
  entries: Record<string, TileVisual>;
};

function toConfig(body: ConfigResponse): TileVisualConfig {
  return {
    version: body.version ?? 0,
    appliedPresetId: body.appliedPresetId ?? null,
    entries: body.entries ?? {},
  };
}

export async function fetchTileVisuals(): Promise<TileVisualConfig> {
  return toConfig(await request<ConfigResponse>('/api/tiles/visuals'));
}

/**
 * Применить набор ко всем игрокам.
 *
 * `label` — название, под которым сохранение попадёт в историю (пусто — снимок по дате).
 * `presetId` — «применяем ТО ЖЕ, что уже лежит в истории»: возврат к прошлой конфигурации
 * не должен плодить в списке копию за копией.
 */
export async function saveTileVisuals(
  entries: Record<string, TileVisual>,
  options: { label?: string; presetId?: number } = {},
): Promise<TileVisualConfig> {
  const body = await request<ConfigResponse>('/api/tiles/visuals', {
    method: 'PUT',
    body: JSON.stringify({ entries, label: options.label ?? null, presetId: options.presetId ?? null }),
  });
  return toConfig(body);
}

export async function fetchTilePresets(): Promise<{
  presets: TilePreset[];
  appliedPresetId: number | null;
}> {
  const body = await request<{ presets: TilePreset[]; appliedPresetId: number | null }>(
    '/api/tiles/presets',
  );
  return { presets: body.presets ?? [], appliedPresetId: body.appliedPresetId ?? null };
}

export async function fetchTilePreset(id: number): Promise<TilePresetWithEntries> {
  const body = await request<{ preset: TilePresetWithEntries }>(`/api/tiles/presets/${id}`);
  return body.preset;
}

/** Сохранить набор под именем, НЕ применяя его игрокам. */
export async function createTilePreset(
  name: string,
  entries: Record<string, TileVisual>,
): Promise<TilePreset> {
  const body = await request<{ preset: TilePreset }>('/api/tiles/presets', {
    method: 'POST',
    body: JSON.stringify({ name, entries }),
  });
  return body.preset;
}

export async function renameTilePreset(id: number, name: string): Promise<TilePreset> {
  const body = await request<{ preset: TilePreset }>(`/api/tiles/presets/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });
  return body.preset;
}

export async function deleteTilePreset(id: number): Promise<void> {
  await request(`/api/tiles/presets/${id}`, { method: 'DELETE' });
}

export async function fetchTileAssets(): Promise<TileAsset[]> {
  const body = await request<{ assets: TileAsset[] }>('/api/tiles/assets');
  return body.assets ?? [];
}

/** `data` — base64 или data:URL из FileReader; сервер принимает оба вида. */
export async function uploadTileAsset(name: string, data: string): Promise<TileAsset> {
  const body = await request<{ asset: TileAsset }>('/api/tiles/assets', {
    method: 'POST',
    body: JSON.stringify({ name, data }),
  });
  return body.asset;
}
