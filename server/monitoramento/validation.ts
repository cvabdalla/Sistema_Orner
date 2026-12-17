import type { ServerSolarBrand } from './connectors.ts';
import type { HistoryPeriod } from './plantDetails.ts';

export const ALLOWED_BRANDS: readonly ServerSolarBrand[] = [
  'growatt',
  'foxess',
  'deye',
  'apsystems',
  'goodwe',
  'intelbras',
];

export const ALLOWED_PERIODS: readonly HistoryPeriod[] = [
  'day',
  'week',
  'month',
  'year',
];

export const SAFE_ID_REGEX = /^[a-zA-Z0-9._:-]{1,128}$/;
export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function getFirstQueryValue(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return undefined;
}

export function isAllowedBrand(value: unknown): value is ServerSolarBrand {
  return (
    typeof value === 'string' &&
    (ALLOWED_BRANDS as readonly string[]).includes(value)
  );
}

export function isAllowedPeriod(value: unknown): value is HistoryPeriod {
  return (
    typeof value === 'string' &&
    (ALLOWED_PERIODS as readonly string[]).includes(value)
  );
}

export function parseSafeIdentifier(value: unknown): string | undefined {
  const first = getFirstQueryValue(value);
  if (!first) return undefined;
  const trimmed = first.trim();
  if (!trimmed) return undefined;
  return SAFE_ID_REGEX.test(trimmed) ? trimmed : undefined;
}

export function parseSafeIsoDate(value: unknown): string | undefined {
  const first = getFirstQueryValue(value);
  if (!first) return undefined;
  const trimmed = first.trim();
  if (!trimmed) return undefined;
  return ISO_DATE_REGEX.test(trimmed) ? trimmed : undefined;
}

// Lightweight sliding-window rate limiter to protect manufacturer OpenAPI quotas
const rateBuckets = new Map<string, number[]>();
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_CALLS = 40;

export function checkConnectorRateLimit(clientKey: string): boolean {
  const key = clientKey || 'local';
  const now = Date.now();
  const timestamps = (rateBuckets.get(key) ?? []).filter(
    (ts) => now - ts < RATE_WINDOW_MS,
  );
  if (timestamps.length >= RATE_MAX_CALLS) {
    rateBuckets.set(key, timestamps);
    return false;
  }
  timestamps.push(now);
  rateBuckets.set(key, timestamps);
  return true;
}

export interface VercelRequestLike {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

export interface VercelResponseLike {
  status: (code: number) => VercelResponseLike;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string | string[]) => void;
}

export function getClientIpFromHeaders(req: VercelRequestLike): string {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'vercel';
}

export function parseJsonBody(rawBody: unknown): Record<string, unknown> {
  if (!rawBody) return {};
  if (typeof rawBody === 'object' && !Array.isArray(rawBody)) {
    return rawBody as Record<string, unknown>;
  }
  if (typeof rawBody === 'string') {
    try {
      const parsed = JSON.parse(rawBody);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}
