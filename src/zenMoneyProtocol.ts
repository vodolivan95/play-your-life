export type ZenOperation = {
  id: string;
  type: 'income' | 'expense';
  amount: number;
  date: string;
  createdAt: string;
  note?: string;
  category?: string;
  categoryId?: string;
};

export type ZenSnapshot = {
  from: string;
  operations: ZenOperation[];
  excluded: number;
  syncedAt: string;
  excludedBy?: { transfers: number; currencies: number; pending: number; amounts: number };
};

export type ZenPreview = ZenSnapshot & { previewId: string; reviewRequired: boolean };
export type ZenStatus = { connected: false } | { connected: true; from: string };
export type ZenErrorCode = 'zen-auth' | 'app-auth' | 'rate-limit' | 'not-connected' | 'not-configured' | 'stale-preview' | 'unavailable';

export const zenId = /^[a-zA-Z0-9_-]{1,60}$/;

export function zenDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}
