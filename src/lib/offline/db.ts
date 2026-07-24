/**
 * IndexedDB (Dexie) — offline cache cho các GET API.
 * Giai đoạn 1: chỉ cache response theo endpoint để đọc lại khi mất mạng.
 */
import Dexie, { Table } from 'dexie';

export interface CachedResponse {
  endpoint: string;         // key: full path bao gồm query string, vd: '/rooms'
  payload: unknown;         // JSON data trả về từ backend
  cachedAt: number;         // Date.now()
}

export interface QueuedMutation {
  id?: number;
  endpoint: string;
  method: string;
  body?: string;
  tempId?: string;          // UUID phía client cho record tạo offline
  createdAt: number;
  attempts: number;
  lastError?: string;
}

class OfflineDB extends Dexie {
  responses!: Table<CachedResponse, string>;
  mutations!: Table<QueuedMutation, number>;

  constructor() {
    super('hotel_offline');
    this.version(1).stores({
      responses: 'endpoint, cachedAt',
      mutations: '++id, createdAt',
    });
  }
}

export const offlineDb = new OfflineDB();
