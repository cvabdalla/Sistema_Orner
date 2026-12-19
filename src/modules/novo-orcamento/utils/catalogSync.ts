import {
  BR_HYBRID_INVERTER_BRANDS,
  BR_MICRO_INVERTER_BRANDS,
  BR_MODULE_BRANDS,
  BR_SOLAR_DISTRIBUTORS,
  BR_STRING_INVERTER_BRANDS,
  DEFAULT_BRAND_PREFERENCES,
} from '../data/solarReference';
import {
  BrandCatalogPreferences,
  CatalogSyncHistoryEntry,
  CatalogSyncItemSnapshot,
  CatalogSyncScope,
  CatalogSyncSource,
  CatalogSyncSpecificCategory,
  CatalogSyncSummary,
  OrnerDataProvider,
  OrnerStockItem,
  OrnerSystemConfig,
} from '../types';

export const CATALOG_SYNC_HISTORY_CONFIG_KEY = 'catalogo_historico_atualizacoes';
const MAX_CATALOG_SYNC_HISTORY = 25;

function mergeUniqueBrands(...lists: string[][]): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const list of lists) {
    for (const raw of list) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(trimmed);
      }
    }
  }
  return merged;
}

interface ApiSyncedModule {
  brand: string;
  model: string;
  power_wp: number;
  efficiency: number;
  temp_coeff_pmax: number;
  degradation_annual_pct: number;
  area_m2: number;
  weight_kg: number;
  technology: string;
  warranty_product_years: number;
  warranty_performance_years: number;
  unit_cost_brl: number;
  distributors: string[];
}

interface ApiSyncedInverter {
  brand: string;
  model: string;
  inverter_type: 'String' | 'Microinversor' | 'Híbrido';
  nominal_power_kw: number;
  max_dc_power_kw: number;
  mppt_count: number;
  inverter_efficiency_pct: number;
  voltage: '127V' | '220V' | '380V';
  phase: 'monofasico' | 'trifasico';
  warranty_years: number;
  unit_cost_brl: number;
  distributors: string[];
}

interface ApiCatalogSyncResponse {
  syncedAt: string;
  modules: ApiSyncedModule[];
  stringInverters: ApiSyncedInverter[];
  microInverters: ApiSyncedInverter[];
  hybridInverters?: ApiSyncedInverter[];
  sources: CatalogSyncSource[];
  cached?: boolean;
  error?: string;
}

function slugifyId(prefix: string, brand: string, model: string): string {
  const clean = `${brand}-${model}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return `${prefix}-${clean}`;
}

function makeItemKey(category: string, brand: string, model: string): string {
  return `${category}::${brand.trim().toLowerCase()}::${model.trim().toLowerCase()}`;
}

function getCategorySortWeight(item: CatalogSyncItemSnapshot): number {
  if (item.category === 'modulo') return 0;
  if (item.category === 'inversor') {
    if (item.inverter_type === 'Microinversor') return 2;
    if (item.inverter_type === 'Híbrido') return 3;
    return 1;
  }
  return 4;
}

export function parseCatalogSyncHistoryFromConfigs(
  configs: OrnerSystemConfig[],
): CatalogSyncHistoryEntry[] {
  const found = configs.find((c) => c.key === CATALOG_SYNC_HISTORY_CONFIG_KEY);
  if (!found || typeof found.value !== 'string' || !found.value.trim()) {
    return [];
  }
  try {
    const parsed = JSON.parse(found.value);
    if (!Array.isArray(parsed)) return [];
    const valid: CatalogSyncHistoryEntry[] = [];
    for (const raw of parsed) {
      if (!raw || typeof raw !== 'object' || typeof raw.syncedAt !== 'string') continue;
      const items: CatalogSyncItemSnapshot[] = Array.isArray(raw.items)
        ? raw.items.filter(
            (it: unknown): it is CatalogSyncItemSnapshot =>
              Boolean(it) &&
              typeof it === 'object' &&
              typeof (it as CatalogSyncItemSnapshot).brand === 'string' &&
              typeof (it as CatalogSyncItemSnapshot).model === 'string',
          )
        : [];
      const sources: CatalogSyncSource[] = Array.isArray(raw.sources)
        ? raw.sources.filter(
            (s: unknown): s is CatalogSyncSource =>
              Boolean(s) &&
              typeof s === 'object' &&
              typeof (s as CatalogSyncSource).uri === 'string',
          )
        : [];
      const addedCount =
        typeof raw.addedCount === 'number'
          ? raw.addedCount
          : items.filter((i) => i.action === 'added').length;
      const updatedCount =
        typeof raw.updatedCount === 'number'
          ? raw.updatedCount
          : items.filter((i) => i.action === 'updated').length;
      const totalCount =
        typeof raw.totalCount === 'number' ? raw.totalCount : addedCount + updatedCount;
      valid.push({
        id: typeof raw.id === 'string' ? raw.id : `sync-${raw.syncedAt}`,
        syncedAt: raw.syncedAt,
        scope:
          raw.scope === 'all'
            ? 'all'
            : raw.scope === 'specific'
              ? 'specific'
              : 'selected',
        specificQuery:
          typeof raw.specificQuery === 'string' && raw.specificQuery.trim()
            ? raw.specificQuery.trim()
            : undefined,
        addedCount,
        updatedCount,
        totalCount,
        modulesCount: typeof raw.modulesCount === 'number' ? raw.modulesCount : 0,
        stringInvertersCount:
          typeof raw.stringInvertersCount === 'number' ? raw.stringInvertersCount : 0,
        microInvertersCount:
          typeof raw.microInvertersCount === 'number' ? raw.microInvertersCount : 0,
        hybridInvertersCount:
          typeof raw.hybridInvertersCount === 'number' ? raw.hybridInvertersCount : 0,
        items,
        sources,
        cached: Boolean(raw.cached),
      });
    }
    return valid.sort(
      (a, b) => new Date(b.syncedAt).getTime() - new Date(a.syncedAt).getTime(),
    );
  } catch {
    return [];
  }
}

async function saveCatalogSyncHistoryToConfigs(
  dataProvider: OrnerDataProvider,
  existingConfigs: OrnerSystemConfig[],
  history: CatalogSyncHistoryEntry[],
): Promise<OrnerSystemConfig[]> {
  const trimmed = history.slice(0, MAX_CATALOG_SYNC_HISTORY);
  const serialized = JSON.stringify(trimmed);
  const label = 'Histórico de atualizações do catálogo solar';
  const existing = existingConfigs.find((c) => c.key === CATALOG_SYNC_HISTORY_CONFIG_KEY);

  if (existing) {
    const updated = await dataProvider.update<OrnerSystemConfig>(
      'system_configs',
      existing.id,
      { value: serialized, label },
    );
    if (updated) {
      return existingConfigs.map((c) => (c.id === updated.id ? updated : c));
    }
    return existingConfigs.map((c) =>
      c.id === existing.id ? { ...c, value: serialized, label } : c,
    );
  }

  const created = await dataProvider.save<OrnerSystemConfig>('system_configs', {
    id: `cfg-${CATALOG_SYNC_HISTORY_CONFIG_KEY}`,
    key: CATALOG_SYNC_HISTORY_CONFIG_KEY,
    value: serialized,
    label,
  });
  return [...existingConfigs, created];
}

export async function saveBrandPreferencesToConfigs(
  dataProvider: OrnerDataProvider,
  existingConfigs: OrnerSystemConfig[],
  prefs: BrandCatalogPreferences,
): Promise<OrnerSystemConfig[]> {
  const entries: Array<{ key: string; value: string | boolean; label: string }> = [
    {
      key: 'marcas_modulos',
      value: JSON.stringify(prefs.moduleBrands),
      label: 'Marcas preferenciais de módulos',
    },
    {
      key: 'marcas_inversores_string',
      value: JSON.stringify(prefs.stringInverterBrands),
      label: 'Marcas preferenciais de inversores string',
    },
    {
      key: 'marcas_microinversores',
      value: JSON.stringify(prefs.microInverterBrands),
      label: 'Marcas preferenciais de microinversores',
    },
    {
      key: 'marcas_inversores_hibridos',
      value: JSON.stringify(prefs.hybridInverterBrands),
      label: 'Marcas preferenciais de inversores híbridos',
    },
    {
      key: 'marcas_baterias',
      value: JSON.stringify(
        prefs.batteryBrands ?? DEFAULT_BRAND_PREFERENCES.batteryBrands ?? [],
      ),
      label: 'Marcas preferenciais de baterias',
    },
    {
      key: 'fornecedores_br_ativos',
      value: JSON.stringify(prefs.distributors),
      label: 'Distribuidores solares no Brasil',
    },
    {
      key: 'catalogo_auto_sync',
      value: prefs.autoSyncOnLoad,
      label: 'Atualizar catálogo automaticamente ao acessar',
    },
  ];

  if (prefs.lastSyncedAt) {
    entries.push({
      key: 'catalogo_ultima_atualizacao',
      value: prefs.lastSyncedAt,
      label: 'Última atualização do catálogo de distribuidores',
    });
  }

  let nextConfigs = [...existingConfigs];

  for (const entry of entries) {
    const existing = nextConfigs.find((c) => c.key === entry.key);
    if (existing) {
      const updated = await dataProvider.update<OrnerSystemConfig>(
        'system_configs',
        existing.id,
        { value: entry.value, label: entry.label },
      );
      if (updated) {
        nextConfigs = nextConfigs.map((c) => (c.id === updated.id ? updated : c));
      }
    } else {
      const created = await dataProvider.save<OrnerSystemConfig>('system_configs', {
        id: `cfg-${entry.key}`,
        key: entry.key,
        value: entry.value,
        label: entry.label,
      });
      nextConfigs = [...nextConfigs, created];
    }
  }

  return nextConfigs;
}

export async function syncBrazilianSolarCatalog(params: {
  endpoint: string;
  preferences: BrandCatalogPreferences;
  currentStock: OrnerStockItem[];
  currentConfigs: OrnerSystemConfig[];
  dataProvider: OrnerDataProvider;
  force?: boolean;
  scope?: CatalogSyncScope;
  specificQuery?: string;
  specificCategory?: CatalogSyncSpecificCategory;
}): Promise<{
  updatedStock: OrnerStockItem[];
  updatedConfigs: OrnerSystemConfig[];
  summary: CatalogSyncSummary;
}> {
  const {
    endpoint,
    preferences,
    currentStock,
    currentConfigs,
    dataProvider,
    force,
    scope = 'selected',
    specificQuery,
    specificCategory = 'auto',
  } = params;

  const trimmedSpecificQuery = specificQuery?.trim() || '';
  if (scope === 'specific' && trimmedSpecificQuery.length < 2) {
    throw new Error('Informe a marca ou modelo do equipamento que deseja buscar.');
  }

  const requestModuleBrands =
    scope === 'all'
      ? mergeUniqueBrands(BR_MODULE_BRANDS, preferences.moduleBrands)
      : preferences.moduleBrands;
  const requestStringBrands =
    scope === 'all'
      ? mergeUniqueBrands(BR_STRING_INVERTER_BRANDS, preferences.stringInverterBrands)
      : preferences.stringInverterBrands;
  const requestMicroBrands =
    scope === 'all'
      ? mergeUniqueBrands(BR_MICRO_INVERTER_BRANDS, preferences.microInverterBrands)
      : preferences.microInverterBrands;
  const requestHybridBrands =
    scope === 'all'
      ? mergeUniqueBrands(
          BR_HYBRID_INVERTER_BRANDS,
          BR_STRING_INVERTER_BRANDS,
          preferences.stringInverterBrands,
          preferences.hybridInverterBrands,
        )
      : preferences.stringInverterBrands;
  const requestDistributors =
    scope === 'all' || scope === 'specific'
      ? mergeUniqueBrands(BR_SOLAR_DISTRIBUTORS, preferences.distributors)
      : preferences.distributors;

  const requestBody =
    scope === 'specific'
      ? {
          specificQuery: trimmedSpecificQuery,
          specificCategory,
          distributors: requestDistributors,
          force: true,
        }
      : {
          moduleBrands: requestModuleBrands,
          stringInverterBrands: requestStringBrands,
          microInverterBrands: requestMicroBrands,
          hybridInverterBrands: requestHybridBrands,
          distributors: requestDistributors,
          force: Boolean(force),
        };

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(requestBody),
  });

  const payload = (await response.json().catch(() => ({}))) as ApiCatalogSyncResponse;
  if (!response.ok) {
    throw new Error(
      payload.error || `Erro HTTP ${response.status} ao sincronizar catálogo.`,
    );
  }

  const existingByKey = new Map<string, OrnerStockItem>();
  for (const item of currentStock) {
    existingByKey.set(makeItemKey(item.category, item.brand, item.model), item);
  }

  const syncedById = new Map<string, OrnerStockItem>();

  for (const mod of payload.modules ?? []) {
    const key = makeItemKey('modulo', mod.brand, mod.model);
    const prev = existingByKey.get(key);
    const id = prev?.id ?? slugifyId('mod-sync', mod.brand, mod.model);
    syncedById.set(id, {
      id,
      category: 'modulo',
      brand: mod.brand,
      model: mod.model,
      sku: prev?.sku ?? slugifyId('SKU', mod.brand, mod.model).toUpperCase().slice(0, 18),
      supplier_id: prev?.supplier_id,
      quantity: prev?.quantity ?? 120,
      unit_cost: prev?.catalog_source === 'local' ? prev.unit_cost : mod.unit_cost_brl,
      power_wp: mod.power_wp,
      efficiency: mod.efficiency,
      temp_coeff_pmax: mod.temp_coeff_pmax,
      degradation_annual_pct: mod.degradation_annual_pct,
      area_m2: mod.area_m2,
      weight_kg: mod.weight_kg,
      technology: mod.technology,
      warranty_product_years: mod.warranty_product_years,
      warranty_performance_years: mod.warranty_performance_years,
      distributors: mod.distributors,
      catalog_source: 'synced',
      synced_at: payload.syncedAt,
    });
  }

  const allInverters: ApiSyncedInverter[] = [
    ...(payload.stringInverters ?? []),
    ...(payload.microInverters ?? []),
    ...(payload.hybridInverters ?? []),
  ];

  for (const inv of allInverters) {
    const key = makeItemKey('inversor', inv.brand, inv.model);
    const prev = existingByKey.get(key);
    const id = prev?.id ?? slugifyId('inv-sync', inv.brand, inv.model);
    syncedById.set(id, {
      id,
      category: 'inversor',
      brand: inv.brand,
      model: inv.model,
      sku: prev?.sku ?? slugifyId('SKU', inv.brand, inv.model).toUpperCase().slice(0, 18),
      supplier_id: prev?.supplier_id,
      quantity: prev?.quantity ?? (inv.inverter_type === 'Microinversor' ? 40 : 12),
      unit_cost: prev?.catalog_source === 'local' ? prev.unit_cost : inv.unit_cost_brl,
      inverter_type: inv.inverter_type,
      nominal_power_kw: inv.nominal_power_kw,
      max_dc_power_kw: inv.max_dc_power_kw,
      mppt_count: inv.mppt_count,
      inverter_efficiency_pct: inv.inverter_efficiency_pct,
      voltage: inv.voltage,
      phase: inv.phase,
      warranty_years: inv.warranty_years,
      distributors: inv.distributors,
      catalog_source: 'synced',
      synced_at: payload.syncedAt,
    });
  }

  const syncedItems = Array.from(syncedById.values());

  const originalIds = new Set<string>(currentStock.map((item) => item.id));
  const stockMap = new Map<string, OrnerStockItem>();
  for (const item of currentStock) {
    stockMap.set(item.id, item);
  }

  const itemSnapshots: CatalogSyncItemSnapshot[] = [];
  let addedCount = 0;
  let updatedCount = 0;

  for (const item of syncedItems) {
    const existedBefore = originalIds.has(item.id);
    let persisted: OrnerStockItem;
    if (existedBefore) {
      const updated = await dataProvider.update<OrnerStockItem>('stock_items', item.id, item);
      persisted = updated ?? item;
      stockMap.set(item.id, persisted);
      updatedCount += 1;
    } else {
      const saved = await dataProvider.save<OrnerStockItem>('stock_items', item);
      persisted = saved;
      stockMap.set(saved.id, saved);
      addedCount += 1;
    }

    itemSnapshots.push({
      id: persisted.id,
      action: existedBefore ? 'updated' : 'added',
      category: persisted.category,
      inverter_type: persisted.inverter_type,
      brand: persisted.brand,
      model: persisted.model,
      power_wp: persisted.power_wp,
      nominal_power_kw: persisted.nominal_power_kw,
      efficiency: persisted.efficiency,
      inverter_efficiency_pct: persisted.inverter_efficiency_pct,
      mppt_count: persisted.mppt_count,
      voltage: persisted.voltage,
      phase: persisted.phase,
      technology: persisted.technology,
      unit_cost: persisted.unit_cost,
      distributors: persisted.distributors,
    });
  }

  itemSnapshots.sort((a, b) => {
    if (a.action !== b.action) return a.action === 'added' ? -1 : 1;
    const catDiff = getCategorySortWeight(a) - getCategorySortWeight(b);
    if (catDiff !== 0) return catDiff;
    const brandDiff = a.brand.localeCompare(b.brand, 'pt-BR');
    if (brandDiff !== 0) return brandDiff;
    return a.model.localeCompare(b.model, 'pt-BR');
  });

  const modulesCount = itemSnapshots.filter((i) => i.category === 'modulo').length;
  const stringInvertersCount = itemSnapshots.filter(
    (i) =>
      i.category === 'inversor' &&
      i.inverter_type !== 'Microinversor' &&
      i.inverter_type !== 'Híbrido',
  ).length;
  const microInvertersCount = itemSnapshots.filter(
    (i) => i.category === 'inversor' && i.inverter_type === 'Microinversor',
  ).length;
  const hybridInvertersCount = itemSnapshots.filter(
    (i) => i.category === 'inversor' && i.inverter_type === 'Híbrido',
  ).length;

  const syncedAt = payload.syncedAt || new Date().toISOString();
  const sources = (payload.sources ?? []).slice(0, 8);

  const historyEntry: CatalogSyncHistoryEntry = {
    id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    syncedAt,
    scope,
    specificQuery: scope === 'specific' ? trimmedSpecificQuery : undefined,
    addedCount,
    updatedCount,
    totalCount: itemSnapshots.length,
    modulesCount,
    stringInvertersCount,
    microInvertersCount,
    hybridInvertersCount,
    items: itemSnapshots,
    sources,
    cached: payload.cached,
  };

  const updatedPrefs: BrandCatalogPreferences = {
    ...preferences,
    lastSyncedAt: syncedAt,
  };
  let updatedConfigs = await saveBrandPreferencesToConfigs(
    dataProvider,
    currentConfigs,
    updatedPrefs,
  );

  const previousHistory = parseCatalogSyncHistoryFromConfigs(updatedConfigs);
  updatedConfigs = await saveCatalogSyncHistoryToConfigs(dataProvider, updatedConfigs, [
    historyEntry,
    ...previousHistory,
  ]);

  return {
    updatedStock: Array.from(stockMap.values()),
    updatedConfigs,
    summary: {
      syncedAt,
      scope,
      specificQuery: scope === 'specific' ? trimmedSpecificQuery : undefined,
      addedCount,
      updatedCount,
      totalCount: itemSnapshots.length,
      modulesCount,
      stringInvertersCount,
      microInvertersCount,
      hybridInvertersCount,
      sources,
      cached: payload.cached,
      entry: historyEntry,
    },
  };
}
