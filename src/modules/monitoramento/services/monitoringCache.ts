import { dataService } from '../../../../services/dataService';
import { SolarBrand, SolarPlant } from '../types/solar';
import {
  computePlantTodayPr,
  getExpectedDailyKwh,
} from '../utils/solarPerformance';
import {
  ConnectorSyncResponse,
  convertExternalPlantsToPortfolio,
  fetchConnectorStatuses,
  syncServerConnectors,
} from './connectorApi';

export const REAL_PLANTS_CACHE_KEY = 'orner_monitoramento_real_cache_v2';
export const APSYSTEMS_DAILY_STORAGE_KEY = 'orner_apsystems_daily_v2';
export const APSYSTEMS_DAILY_CLOUD_CONFIG_ID = 'monitoramento_apsystems_daily_v1';
export const MONITORING_CACHE_UPDATED_EVENT = 'orner:monitoring-cache-updated';

export const NON_APSYSTEMS_BRANDS: SolarBrand[] = [
  'growatt',
  'foxess',
  'deye',
  'goodwe',
  'intelbras',
];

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

export interface ApSystemsDailySnapshot {
  dateKey: string;
  syncedAt: string;
  plants: SolarPlant[];
}

export interface SmartSyncResult {
  portfolio: CachedPortfolio;
  response: ConnectorSyncResponse;
  apSystemsSnapshot: ApSystemsDailySnapshot | null;
  apSystemsFetchedLive: boolean;
}

/**
 * Returns the current calendar date key (YYYY-MM-DD) in America/Sao_Paulo timezone,
 * matching the server-side daily APsystems lock.
 */
export function getBrazilDateKey(now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function isApSystemsSnapshotFromToday(
  snapshot: ApSystemsDailySnapshot | null,
): boolean {
  if (!snapshot || !snapshot.dateKey || snapshot.plants.length === 0) {
    return false;
  }
  return snapshot.dateKey === getBrazilDateKey();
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
    const normalizedPlants = parsed.plants.map((plant) => {
      const expectedTodayKwh = getExpectedDailyKwh(plant.installedKwp);
      const performanceRatio = computePlantTodayPr({
        status: plant.status,
        installedKwp: plant.installedKwp,
        todayEnergyKwh: plant.todayEnergyKwh,
        currentPowerKw: plant.currentPowerKw,
        monthEnergyKwh: plant.monthEnergyKwh,
        expectedFullDayKwh: expectedTodayKwh,
        lastSyncAt: plant.lastSyncAt,
      });
      return {
        ...plant,
        expectedTodayKwh,
        performanceRatio,
      };
    });
    return {
      plants: normalizedPlants,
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
    window.dispatchEvent(new CustomEvent(MONITORING_CACHE_UPDATED_EVENT));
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

function normalizeApSystemsSnapshot(
  raw: unknown,
): ApSystemsDailySnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<ApSystemsDailySnapshot>;
  if (
    typeof obj.dateKey !== 'string' ||
    !obj.dateKey ||
    typeof obj.syncedAt !== 'string' ||
    !Array.isArray(obj.plants)
  ) {
    return null;
  }
  const plants = obj.plants.filter(
    (p): p is SolarPlant => Boolean(p && typeof p === 'object' && p.brand === 'apsystems'),
  );
  if (plants.length === 0) return null;
  return {
    dateKey: obj.dateKey,
    syncedAt: obj.syncedAt,
    plants,
  };
}

export function readLocalApSystemsSnapshot(): ApSystemsDailySnapshot | null {
  try {
    const raw = window.localStorage.getItem(APSYSTEMS_DAILY_STORAGE_KEY);
    if (!raw) return null;
    return normalizeApSystemsSnapshot(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writeLocalApSystemsSnapshot(
  snapshot: ApSystemsDailySnapshot,
): void {
  try {
    window.localStorage.setItem(
      APSYSTEMS_DAILY_STORAGE_KEY,
      JSON.stringify(snapshot),
    );
  } catch {
    // ignore storage quota errors
  }
}

function pickNewestSnapshot(
  a: ApSystemsDailySnapshot | null,
  b: ApSystemsDailySnapshot | null,
): ApSystemsDailySnapshot | null {
  if (!a) return b;
  if (!b) return a;
  if (a.dateKey !== b.dateKey) {
    return a.dateKey > b.dateKey ? a : b;
  }
  const aMs = Date.parse(a.syncedAt) || 0;
  const bMs = Date.parse(b.syncedAt) || 0;
  return aMs >= bMs ? a : b;
}

/**
 * Loads the shared daily APsystems snapshot from Supabase `system_configs`
 * (falling back to and syncing with localStorage) so all users, browsers, and
 * Vercel cold starts share the single daily APsystems credit.
 */
export async function loadApSystemsDailySnapshotFromCloud(): Promise<ApSystemsDailySnapshot | null> {
  const local = readLocalApSystemsSnapshot();
  try {
    const configs = await dataService.getAll<{ id: string; value?: string }>(
      'system_configs',
      undefined,
      true,
    );
    const entry = (configs || []).find(
      (c) => c.id === APSYSTEMS_DAILY_CLOUD_CONFIG_ID,
    );
    if (entry?.value) {
      const cloud = normalizeApSystemsSnapshot(JSON.parse(entry.value));
      const winner = pickNewestSnapshot(local, cloud);
      if (winner) {
        writeLocalApSystemsSnapshot(winner);
      }
      return winner;
    }
  } catch {
    // offline or Supabase read error — fall back to local snapshot
  }
  return local;
}

export async function saveApSystemsDailySnapshotToCloud(
  snapshot: ApSystemsDailySnapshot,
): Promise<void> {
  writeLocalApSystemsSnapshot(snapshot);
  try {
    await dataService.save('system_configs', {
      id: APSYSTEMS_DAILY_CLOUD_CONFIG_ID,
      value: JSON.stringify(snapshot),
    });
  } catch {
    // keep local snapshot even if Supabase write fails
  }
}

/**
 * Merges a new server sync response with previously cached real plants on a per-brand basis.
 * Preserves:
 *  - Brands intentionally skipped on this sync (e.g., APsystems daily cache) without flagging error.
 *  - Configured brands that temporarily failed (e.g., quota error), preventing plants from vanishing.
 */
export function mergeSyncedPortfolio(
  previous: CachedPortfolio | null,
  response: ConnectorSyncResponse,
  freshPlants: SolarPlant[],
  options?: {
    preservedBrands?: Partial<Record<SolarBrand, SolarPlant[]>>;
  },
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

  const preservedByBrand = new Map<SolarBrand, SolarPlant[]>();

  // 1. Explicitly preserved brands (e.g., APsystems daily snapshot when skipped or on failure)
  if (options?.preservedBrands) {
    for (const [brandKey, brandPlants] of Object.entries(options.preservedBrands)) {
      const brand = brandKey as SolarBrand;
      if (
        !succeededBrands.has(brand) &&
        Array.isArray(brandPlants) &&
        brandPlants.length > 0
      ) {
        preservedByBrand.set(brand, brandPlants);
      }
    }
  }

  // 2. Fallback to previous cache for any other configured brand that failed in this sync
  for (const plant of previous?.plants ?? []) {
    if (
      !succeededBrands.has(plant.brand) &&
      failedConfiguredBrands.has(plant.brand) &&
      !preservedByBrand.has(plant.brand)
    ) {
      const existing = preservedByBrand.get(plant.brand) ?? [];
      existing.push(plant);
      preservedByBrand.set(plant.brand, existing);
    }
  }

  const preservedPlants = Array.from(preservedByBrand.values()).flat();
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

let activeSmartSyncPromise: Promise<SmartSyncResult> | null = null;
let activeSmartSyncIsAdmin = false;
let hasTriggeredDailyAdminPrefetch = false;

/**
 * Smart portfolio sync that protects APsystems Lv0 monthly credits:
 * - Always syncs Growatt, FoxESS, Deye, and GoodWe on demand.
 * - Includes APsystems ONLY when `isAdmin` is true AND either no APsystems snapshot
 *   exists for today (America/Sao_Paulo) in Supabase OR `forceApSystems` is explicitly true.
 * - Deduplicates concurrent in-flight syncs across Dashboard, Monitoring, and Admin startup prefetch.
 */
let apSystemsDirectModeCache: { expiresAt: number; active: boolean } | null = null;

export async function isApSystemsDirectLoginActive(): Promise<boolean> {
  if (apSystemsDirectModeCache && Date.now() < apSystemsDirectModeCache.expiresAt) {
    return apSystemsDirectModeCache.active;
  }
  try {
    const status = await fetchConnectorStatuses();
    const ap = status.connectors.find((c) => c.brand === 'apsystems');
    const active = Boolean(ap?.configured && ap.authMode === 'direct_login');
    apSystemsDirectModeCache = {
      expiresAt: Date.now() + 5 * 60_000,
      active,
    };
    return active;
  } catch {
    return false;
  }
}

export function syncPortfolioSmart(options: {
  isAdmin: boolean;
  forceApSystems?: boolean;
}): Promise<SmartSyncResult> {
  const { isAdmin, forceApSystems = false } = options;

  if (activeSmartSyncPromise && !forceApSystems) {
    if (!isAdmin || activeSmartSyncIsAdmin) {
      return activeSmartSyncPromise;
    }
    // An earlier non-admin sync is in flight (e.g. while permissions were still resolving);
    // wait for it to settle and then perform the admin check so APsystems daily sync isn't skipped.
    const prior = activeSmartSyncPromise;
    return prior
      .catch(() => null)
      .then(() => syncPortfolioSmart({ isAdmin: true, forceApSystems: false }));
  }

  const run = (async (): Promise<SmartSyncResult> => {
    const todayKey = getBrazilDateKey();
    const prevCache = readCachedRealPortfolio();
    const [existingApSnapshot, isDirectAp] = await Promise.all([
      loadApSystemsDailySnapshotFromCloud(),
      isApSystemsDirectLoginActive(),
    ]);
    const alreadySyncedToday = isApSystemsSnapshotFromToday(existingApSnapshot);

    const shouldFetchApSystems = Boolean(
      isDirectAp || (isAdmin && (forceApSystems || !alreadySyncedToday)),
    );
    const brandsToFetch: SolarBrand[] = shouldFetchApSystems
      ? [...NON_APSYSTEMS_BRANDS, 'apsystems']
      : [...NON_APSYSTEMS_BRANDS];

    const response = await syncServerConnectors(brandsToFetch, {
      forceApSystems: Boolean(isAdmin && forceApSystems),
    });
    const freshPlants = convertExternalPlantsToPortfolio(response.plants);

    let latestApSnapshot = existingApSnapshot;
    const apResult = (response.results ?? []).find((r) => r.brand === 'apsystems');
    const freshApPlants = freshPlants.filter((p) => p.brand === 'apsystems');

    if (shouldFetchApSystems && apResult?.ok && freshApPlants.length > 0) {
      latestApSnapshot = {
        dateKey: todayKey,
        syncedAt: apResult.syncedAt || response.syncedAt,
        plants: freshApPlants,
      };
      await saveApSystemsDailySnapshotToCloud(latestApSnapshot);
    }

    const fallbackApPlants =
      latestApSnapshot?.plants ??
      (prevCache?.plants ?? []).filter((p) => p.brand === 'apsystems');

    const merged = mergeSyncedPortfolio(prevCache, response, freshPlants, {
      preservedBrands:
        fallbackApPlants.length > 0 ? { apsystems: fallbackApPlants } : undefined,
    });

    if (merged.liveBrands.length > 0 && merged.plants.length > 0) {
      writeCachedRealPortfolio(merged);
    }

    return {
      portfolio: merged,
      response,
      apSystemsSnapshot: latestApSnapshot,
      apSystemsFetchedLive: Boolean(
        shouldFetchApSystems && apResult?.ok && freshApPlants.length > 0,
      ),
    };
  })();

  if (!forceApSystems) {
    activeSmartSyncPromise = run;
    activeSmartSyncIsAdmin = isAdmin;
    void run.finally(() => {
      if (activeSmartSyncPromise === run) {
        activeSmartSyncPromise = null;
        activeSmartSyncIsAdmin = false;
      }
    });
  }

  return run;
}

/**
 * Merges the shared Supabase APsystems daily snapshot into the local portfolio cache
 * if the local cache is missing APsystems plants or has older APsystems data.
 * Consumes 0 APsystems API credits.
 */
export async function hydrateApSystemsIntoLocalCache(): Promise<ApSystemsDailySnapshot | null> {
  const snapshot = await loadApSystemsDailySnapshotFromCloud();
  if (!snapshot || snapshot.plants.length === 0) return snapshot;

  const existing = readCachedRealPortfolio();
  if (!existing) {
    writeCachedRealPortfolio({
      plants: snapshot.plants,
      liveBrands: ['apsystems'],
      syncedAt: snapshot.syncedAt,
      failedConnectors: [],
    });
    return snapshot;
  }

  const nonApPlants = existing.plants.filter((p) => p.brand !== 'apsystems');
  const existingApPlants = existing.plants.filter((p) => p.brand === 'apsystems');
  const existingApTime = Date.parse(existingApPlants[0]?.lastSyncAt || '') || 0;
  const snapshotTime = Date.parse(snapshot.syncedAt) || 0;

  if (existingApPlants.length === 0 || snapshotTime > existingApTime) {
    writeCachedRealPortfolio({
      ...existing,
      plants: [...nonApPlants, ...snapshot.plants],
      liveBrands: Array.from(new Set<SolarBrand>([...existing.liveBrands, 'apsystems'])),
    });
  }

  return snapshot;
}

/**
 * Triggered automatically when an Administrator opens the system.
 * Checks Supabase first: if today's APsystems update already ran, consumes 0 credits.
 * Otherwise runs the single daily sync once in the background and shares the snapshot
 * in Supabase for every user during the rest of the day.
 */
export async function triggerDailyAdminApSystemsPrefetchIfNeeded(
  isAdmin: boolean,
): Promise<void> {
  if (!isAdmin || hasTriggeredDailyAdminPrefetch) return;
  hasTriggeredDailyAdminPrefetch = true;

  try {
    const snapshot = await loadApSystemsDailySnapshotFromCloud();
    if (isApSystemsSnapshotFromToday(snapshot)) {
      await hydrateApSystemsIntoLocalCache();
      return;
    }
    await syncPortfolioSmart({ isAdmin: true });
  } catch (err) {
    // Allow retry if initial prefetch threw a transient network error
    hasTriggeredDailyAdminPrefetch = false;
    console.warn('[Monitoramento] Falha no pré-carregamento diário APsystems:', err);
  }
}
