import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import type { Page, User } from '../types';
import { createSafeStage1DataProvider } from '../services/solarV2Stage1Provider';
import { BrandCatalogView } from '../src/modules/novo-orcamento/components/BrandCatalogView';
import {
  DEFAULT_BRAND_PREFERENCES,
  FALLBACK_BATTERIES,
  FALLBACK_HYBRID_INVERTERS,
  FALLBACK_INVERTERS,
  FALLBACK_MODULES,
  parseBrandPreferencesFromConfigs,
} from '../src/modules/novo-orcamento/data/solarReference';
import type {
  BrandCatalogPreferences,
  CatalogSyncHistoryEntry,
  CatalogSyncRequestOptions,
  CatalogSyncSource,
  OrnerStockItem,
  OrnerSupplier,
  OrnerSystemConfig,
} from '../src/modules/novo-orcamento';
import {
  parseCatalogSyncHistoryFromConfigs,
  saveBrandPreferencesToConfigs,
  syncBrazilianSolarCatalog,
} from '../src/modules/novo-orcamento/utils/catalogSync';

interface CatalogoSolarPageProps {
  currentUser: User;
  setCurrentPage: (page: Page) => void;
}

const CatalogoSolarPage: React.FC<CatalogoSolarPageProps> = ({
  currentUser,
  setCurrentPage,
}) => {
  const dataProvider = useMemo(
    () => createSafeStage1DataProvider(String(currentUser.id)),
    [currentUser.id],
  );

  const [loading, setLoading] = useState(true);
  const [stockItems, setStockItems] = useState<OrnerStockItem[]>([]);
  const [suppliers, setSuppliers] = useState<OrnerSupplier[]>([]);
  const [systemConfigs, setSystemConfigs] = useState<OrnerSystemConfig[]>([]);
  const [brandPreferences, setBrandPreferences] = useState<BrandCatalogPreferences>(
    DEFAULT_BRAND_PREFERENCES,
  );
  const [catalogSyncing, setCatalogSyncing] = useState(false);
  const [catalogSyncError, setCatalogSyncError] = useState<string | null>(null);
  const [catalogSyncSources, setCatalogSyncSources] = useState<CatalogSyncSource[]>([]);
  const [lastSyncRun, setLastSyncRun] = useState<CatalogSyncHistoryEntry | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const triggerFeedback = useCallback((msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => {
      setFeedback((curr) => (curr === msg ? null : curr));
    }, 3000);
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const [stockRes, suppliersRes, configsRes] = await Promise.all([
          dataProvider.getAll<OrnerStockItem>('stock_items'),
          dataProvider.getAll<OrnerSupplier>('suppliers'),
          dataProvider.getAll<OrnerSystemConfig>('system_configs'),
        ]);
        if (!active) return;
        setStockItems(stockRes);
        setSuppliers(suppliersRes);
        setSystemConfigs(configsRes);
        setBrandPreferences(parseBrandPreferencesFromConfigs(configsRes));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [dataProvider]);

  const allModulesCatalog = useMemo(() => {
    const mods = stockItems.filter((i) => i.category === 'modulo');
    return mods.length > 0 ? mods : FALLBACK_MODULES;
  }, [stockItems]);

  const allInvertersCatalog = useMemo(() => {
    const invs = stockItems.filter((i) => i.category === 'inversor');
    const base = invs.length > 0 ? invs : FALLBACK_INVERTERS;
    const baseIds = new Set(base.map((i) => i.id));
    const missingHybrids = FALLBACK_HYBRID_INVERTERS.filter((h) => !baseIds.has(h.id));
    return [...base, ...missingHybrids];
  }, [stockItems]);

  const batteriesCatalog = useMemo(() => {
    const storedBats = stockItems.filter((i) => i.category === 'bateria');
    const storedIds = new Set(storedBats.map((b) => b.id));
    const missingFallbacks = FALLBACK_BATTERIES.filter((b) => !storedIds.has(b.id));
    return [...storedBats, ...missingFallbacks];
  }, [stockItems]);

  const syncHistory = useMemo(
    () => parseCatalogSyncHistoryFromConfigs(systemConfigs),
    [systemConfigs],
  );

  const handleSaveBrandPreferences = async (nextPrefs: BrandCatalogPreferences) => {
    const updatedConfigs = await saveBrandPreferencesToConfigs(
      dataProvider,
      systemConfigs,
      nextPrefs,
    );
    setSystemConfigs(updatedConfigs);
    setBrandPreferences(nextPrefs);
    triggerFeedback('Marcas preferenciais salvas');
  };

  const handleSyncCatalogNow = async (
    overridePrefs?: BrandCatalogPreferences,
    options?: CatalogSyncRequestOptions,
  ) => {
    const prefsToUse = overridePrefs ?? brandPreferences;
    const scope = options?.scope ?? 'selected';
    setCatalogSyncing(true);
    setCatalogSyncError(null);
    try {
      const { updatedStock, updatedConfigs, summary } = await syncBrazilianSolarCatalog({
        endpoint: '/api/solar-catalog/sync',
        preferences: prefsToUse,
        currentStock: stockItems,
        currentConfigs: systemConfigs,
        dataProvider,
        force: true,
        scope,
        specificQuery: options?.specificQuery,
        specificCategory: options?.specificCategory,
      });
      setStockItems(updatedStock);
      setSystemConfigs(updatedConfigs);
      setBrandPreferences(parseBrandPreferencesFromConfigs(updatedConfigs));
      setCatalogSyncSources(summary.sources);
      setLastSyncRun(summary.entry);
      triggerFeedback(
        summary.addedCount > 0
          ? `Catálogo salvo: ${summary.addedCount} novo(s) e ${summary.updatedCount} atualizado(s)`
          : `Catálogo salvo: ${summary.updatedCount} modelo(s) atualizado(s)`,
      );
    } catch (err) {
      setCatalogSyncError(
        err instanceof Error
          ? err.message
          : 'Não foi possível sincronizar o catálogo de distribuidores.',
      );
    } finally {
      setCatalogSyncing(false);
    }
  };

  const handleAddCustomEquipments = async (items: OrnerStockItem[]) => {
    if (!items || items.length === 0) return;
    const savedList: OrnerStockItem[] = [];
    for (const item of items) {
      const saved = await dataProvider.save<OrnerStockItem>('stock_items', item);
      savedList.push(saved);
    }
    const savedIds = new Set(savedList.map((s) => s.id));
    setStockItems((prev) => [...savedList, ...prev.filter((x) => !savedIds.has(x.id))]);
    triggerFeedback(
      savedList.length === 1
        ? 'Equipamento adicionado ao catálogo'
        : `${savedList.length} equipamentos adicionados ao catálogo`,
    );
  };

  const handleUpdateCustomEquipment = async (item: OrnerStockItem) => {
    const saved = await dataProvider.save<OrnerStockItem>('stock_items', item);
    setStockItems((prev) =>
      prev.some((x) => x.id === saved.id)
        ? prev.map((x) => (x.id === saved.id ? saved : x))
        : [saved, ...prev],
    );
    triggerFeedback('Equipamento atualizado com o datasheet');
  };

  if (loading) {
    return (
      <div className="min-h-[320px] flex items-center justify-center text-slate-500 dark:text-slate-400 text-sm gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        Carregando catálogo solar...
      </div>
    );
  }

  return (
    <div className="space-y-3 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-100/90 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
        <span>
          <strong className="font-semibold text-slate-800 dark:text-slate-100">
            Catálogo Solar
          </strong>{' '}
          · Configurações de marcas, módulos, inversores e baterias usadas no Orçamento Solar V2
        </span>
        {feedback && (
          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
            <Check className="w-3.5 h-3.5" />
            {feedback}
          </span>
        )}
      </div>

      <BrandCatalogView
        preferences={brandPreferences}
        modulesCatalog={allModulesCatalog}
        invertersCatalog={allInvertersCatalog}
        batteriesCatalog={batteriesCatalog}
        suppliers={suppliers}
        datasheetAnalyzeEndpoint="/api/solar-module/analyze-datasheet"
        syncing={catalogSyncing}
        syncError={catalogSyncError}
        syncSources={catalogSyncSources}
        lastSyncRun={lastSyncRun}
        syncHistory={syncHistory}
        onDismissLastSync={() => setLastSyncRun(null)}
        onChangePreferences={handleSaveBrandPreferences}
        onSyncNow={handleSyncCatalogNow}
        onAddEquipments={handleAddCustomEquipments}
        onUpdateEquipment={handleUpdateCustomEquipment}
        onNavigateDimensioning={() => setCurrentPage('ORCAMENTO_SOLAR_V2')}
      />
    </div>
  );
};

export default CatalogoSolarPage;
