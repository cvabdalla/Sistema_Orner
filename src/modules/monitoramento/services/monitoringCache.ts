import { SolarBrand, SolarPlant } from '../types/solar';
import type { ConnectorSyncResponse } from './connectorApi';

export const REAL_PLANTS_CACHE_KEY = 'orner_monitoramento_real_cache_v1';

export interface FailedConnectorNotice {
  brand: SolarBrand;
  message: string;
}

export interface CachedPortfolio {
  plants: SolarPlant[];
  liveBrands: SolarBrand[];
  syncedAt: string;
  failedConnectors?: FailedConnectorNotice[];
}

export function readCachedRealPortfolio(): CachedPortfolio | null {
  try {
    const raw = window.localStorage.getItem(REAL_PLANTS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedPortfolio>;
    if (!Array.isArray(parsed.plants) || !Array.isArray(parsed.liveBrands)) {
      return null;
    }
    if (parsed.liveBrands.length === 0 || parsed.plants.length === 0) {
      return null;
    }
    return {
      plants: parsed.plants,
      liveBrands: parsed.liveBrands,
      syncedAt: typeof parsed.syncedAt === 'string' ? parsed.syncedAt : '',
      failedConnectors: Array.isArray(parsed.failedConnectors)
        ? parsed.failedConnectors
        : [],
    };
  } catch {
    return null;
  }
}

export function writeCachedRealPortfolio(data: CachedPortfolio): void {
  try {
    window.localStorage.setItem(REAL_PLANTS_CACHE_KEY, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

export function isCacheFresh(
  cache: CachedPortfolio | null,
  maxAgeMs: number,
): boolean {
  if (!cache || !cache.syncedAt || cache.plants.length === 0) return false;
  const syncedMs = Date.parse(cache.syncedAt);
  if (Number.isNaN(syncedMs)) return false;
  return Date.now() - syncedMs < maxAgeMs;
}

/**
 * Merges a new server sync response with previously cached real plants on a per-brand basis.
 * If a configured brand temporarily fails (e.g., APsystems quota code 2005), its last known
 * real plants are preserved instead of vanishing from the UI.
 */
export function mergeSyncedPortfolio(
  previous: CachedPortfolio | null,
  response: ConnectorSyncResponse,
  freshPlants: SolarPlant[],
): CachedPortfolio {
  const succeededBrands = new Set<SolarBrand>(response.liveBrands);
  const failedConnectors: FailedConnectorNotice[] = [];
  const failedConfiguredBrands = new Set<SolarBrand>();

  for (const res of response.results ?? []) {
    if (res.configured && !res.ok) {
      failedConfiguredBrands.add(res.brand);
      failedConnectors.push({
        brand: res.brand,
        message: res.message,
      });
    }
  }

  // Keep cached plants ONLY for configured brands that failed in this sync
  const preservedPlants = (previous?.plants ?? []).filter(
    (p) => !succeededBrands.has(p.brand) && failedConfiguredBrands.has(p.brand),
  );

  const mergedPlants = [...freshPlants, ...preservedPlants];
  const mergedLiveBrands = Array.from(
    new Set<SolarBrand>([
      ...response.liveBrands,
      ...preservedPlants.map((p) => p.brand),
    ]),
  );

  return {
    plants: mergedPlants,
    liveBrands: mergedLiveBrands,
    syncedAt: response.syncedAt,
    failedConnectors,
  };
}
