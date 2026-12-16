import { SolarBrand, SolarPlant } from '../types/solar';

export const REAL_PLANTS_CACHE_KEY = 'orner_monitoramento_real_cache_v1';

export interface CachedPortfolio {
  plants: SolarPlant[];
  liveBrands: SolarBrand[];
  syncedAt: string;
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
