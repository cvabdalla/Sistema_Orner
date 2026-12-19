import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calculator,
  Check,
  DollarSign,
  Eye,
  FileText,
  Loader2,
  Lock,
  Package,
  Printer,
  Save,
  SlidersHorizontal,
  TrendingUp,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrandCatalogView } from './components/BrandCatalogView';
import { DimensioningView } from './components/DimensioningView';
import { EquipmentPricingView } from './components/EquipmentPricingView';
import { FinancialAnalysisView } from './components/FinancialAnalysisView';
import { KpiSummaryStrip } from './components/KpiSummaryStrip';
import {
  ProposalDocument,
  ProposalPreviewModal,
  ProposalPreviewView,
} from './components/ProposalPreviewView';
import { SavedQuotesView } from './components/SavedQuotesView';
import {
  BRAZIL_CITIES,
  DEFAULT_BRAND_PREFERENCES,
  DEFAULT_PAYMENT_CONDITIONS,
  DEFAULT_PROPOSAL_EXCLUSIONS,
  FALLBACK_BATTERIES,
  FALLBACK_HYBRID_INVERTERS,
  FALLBACK_INVERTERS,
  FALLBACK_MODULES,
  createInitialFormState,
  resolvePerformanceRatioPct,
  getConfigNumber,
  getConfigString,
  getDefaultGridVoltageForPhase,
  matchesBrandList,
  parseBrandPreferencesFromConfigs,
} from './data/solarReference';
import {
  ActiveTab,
  BrandCatalogPreferences,
  CatalogSyncHistoryEntry,
  CatalogSyncRequestOptions,
  CatalogSyncSource,
  NovoOrcamentoModuloProps,
  OrnerBudgetStatus,
  OrnerClient,
  OrnerInstalador,
  OrnerOrcamento,
  OrnerStockItem,
  OrnerSupplier,
  OrnerSystemConfig,
  QuoteFormState,
} from './types';
import {
  parseCatalogSyncHistoryFromConfigs,
  saveBrandPreferencesToConfigs,
  syncBrazilianSolarCatalog,
} from './utils/catalogSync';
import {
  buildOrnerOrcamento,
  calculateSolarQuote,
  formatBRL,
  formatNumber,
} from './utils/solarEngine';

type WorkflowStepId = 'formacao' | 'dimensionamento' | 'equipamentos' | 'financeiro' | 'proposta';

const WORKFLOW_STEPS: {
  id: WorkflowStepId;
  stepNumber: number;
  label: string;
  shortLabel: string;
  icon: typeof Calculator;
}[] = [
  {
    id: 'dimensionamento',
    stepNumber: 1,
    label: 'Cliente e dimensionamento',
    shortLabel: 'Dimensionamento',
    icon: Calculator,
  },
  {
    id: 'equipamentos',
    stepNumber: 2,
    label: 'Equipamentos',
    shortLabel: 'Equipamentos',
    icon: Package,
  },
  {
    id: 'financeiro',
    stepNumber: 3,
    label: 'Análise financeira',
    shortLabel: 'Financeiro',
    icon: TrendingUp,
  },
  {
    id: 'proposta',
    stepNumber: 4,
    label: 'Proposta comercial',
    shortLabel: 'Proposta',
    icon: FileText,
  },
];

function generateNextCode(existing: OrnerOrcamento[]): string {
  const year = new Date().getFullYear();
  const maxNum = existing.reduce((max, q) => {
    const src = q.code ?? q.id ?? '';
    const match = src.match(/(\d+)$/);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 141);
  return `ORC-${year}-${String(maxNum + 1).padStart(4, '0')}`;
}

export function NovoOrcamentoModulo({
  currentUser,
  dataProvider,
  initialBudget,
  externalFinalPrice,
  catalogSyncEndpoint = '/api/solar-catalog/sync',
  billImportEndpoint = '/api/solar-bill/analyze',
  datasheetAnalyzeEndpoint = '/api/solar-module/analyze-datasheet',
  onSaved,
  onCancel,
  onOpenSavedList,
  renderPricingTab,
  topOptionsBar,
  activeVariantName,
  externalClientName,
  onSolarStateChange,
  solarControlRef,
  onBeforeSave,
  onSelectSavedQuote,
  onCreateNewQuote,
  pricingValidated = true,
  hideCatalogButton = false,
  isReadOnly = false,
}: NovoOrcamentoModuloProps) {
  const defaultWorkflowTab: ActiveTab = 'dimensionamento';
  const workflowSteps = useMemo(() => {
    if (!renderPricingTab) return WORKFLOW_STEPS;
    const [dimStep, equipStep, finStep, propStep] = WORKFLOW_STEPS;
    return [
      { ...dimStep, stepNumber: 1 },
      { ...equipStep, stepNumber: 2 },
      {
        id: 'formacao' as WorkflowStepId,
        stepNumber: 3,
        label: 'Formação de preço',
        shortLabel: 'Formação de preço',
        icon: DollarSign,
      },
      { ...finStep, stepNumber: 4 },
      { ...propStep, stepNumber: 5 },
    ];
  }, [renderPricingTab]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [savedQuotes, setSavedQuotes] = useState<OrnerOrcamento[]>([]);
  const [clients, setClients] = useState<OrnerClient[]>([]);
  const [stockItems, setStockItems] = useState<OrnerStockItem[]>([]);
  const [suppliers, setSuppliers] = useState<OrnerSupplier[]>([]);
  const [installers, setInstallers] = useState<OrnerInstalador[]>([]);
  const [systemConfigs, setSystemConfigs] = useState<OrnerSystemConfig[]>([]);
  const [brandPreferences, setBrandPreferences] = useState<BrandCatalogPreferences>(
    DEFAULT_BRAND_PREFERENCES,
  );
  const [catalogSyncing, setCatalogSyncing] = useState(false);
  const [catalogSyncError, setCatalogSyncError] = useState<string | null>(null);
  const [catalogSyncSources, setCatalogSyncSources] = useState<CatalogSyncSource[]>([]);
  const [lastCatalogSyncRun, setLastCatalogSyncRun] =
    useState<CatalogSyncHistoryEntry | null>(null);
  const autoSyncTriggeredRef = useRef(false);

  const [formState, setFormState] = useState<QuoteFormState>(() =>
    createInitialFormState(currentUser),
  );
  const handleFormStateChange = useCallback(
    (updater: QuoteFormState | ((prev: QuoteFormState) => QuoteFormState)) => {
      if (isReadOnly) return;
      setFormState(updater);
    },
    [isReadOnly],
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>(defaultWorkflowTab);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [showProposalPreview, setShowProposalPreview] = useState(false);
  const lastExternalClientRef = useRef<string | undefined>(undefined);
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;

  const triggerFeedback = useCallback((msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => {
      setFeedback((current) => (current === msg ? null : current));
    }, 2600);
  }, []);

  const executeCatalogSync = useCallback(
    async (
      prefs: BrandCatalogPreferences,
      baseStock: OrnerStockItem[],
      baseConfigs: OrnerSystemConfig[],
      force = false,
      silent = false,
      options?: CatalogSyncRequestOptions,
    ) => {
      setCatalogSyncing(true);
      setCatalogSyncError(null);
      try {
        const { updatedStock, updatedConfigs, summary } = await syncBrazilianSolarCatalog({
          endpoint: catalogSyncEndpoint,
          preferences: prefs,
          currentStock: baseStock,
          currentConfigs: baseConfigs,
          dataProvider,
          force,
          scope: options?.scope ?? 'selected',
          specificQuery: options?.specificQuery,
          specificCategory: options?.specificCategory,
        });
        setStockItems(updatedStock);
        setSystemConfigs(updatedConfigs);
        setBrandPreferences(parseBrandPreferencesFromConfigs(updatedConfigs));
        setCatalogSyncSources(summary.sources);
        setLastCatalogSyncRun(summary.entry);
        if (!silent) {
          triggerFeedback(
            summary.addedCount > 0
              ? `Catálogo salvo: ${summary.addedCount} novo(s) e ${summary.updatedCount} atualizado(s)`
              : `Catálogo salvo: ${summary.updatedCount} modelo(s) atualizado(s)`,
          );
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Não foi possível sincronizar o catálogo de distribuidores.';
        setCatalogSyncError(msg);
      } finally {
        setCatalogSyncing(false);
      }
    },
    [catalogSyncEndpoint, dataProvider, triggerFeedback],
  );

  // Carrega todas as coleções do Sistema Orner exclusivamente via dataProvider
  useEffect(() => {
    let active = true;
    async function bootstrap() {
      setLoading(true);
      setLoadError(null);
      try {
        const [
          quotesRes,
          clientsRes,
          stockRes,
          suppliersRes,
          installersRes,
          configsRes,
        ] = await Promise.all([
          dataProvider.getAll<OrnerOrcamento>('orcamentos'),
          dataProvider.getAll<OrnerClient>('lavagem_clients'),
          dataProvider.getAll<OrnerStockItem>('stock_items'),
          dataProvider.getAll<OrnerSupplier>('suppliers'),
          dataProvider.getAll<OrnerInstalador>('instaladores'),
          dataProvider.getAll<OrnerSystemConfig>('system_configs'),
        ]);

        if (!active) return;

        setSavedQuotes(quotesRes);
        setClients(clientsRes);
        setStockItems(stockRes);
        setSuppliers(suppliersRes);
        setInstallers(installersRes);
        setSystemConfigs(configsRes);

        const parsedPrefs = parseBrandPreferencesFromConfigs(configsRes);
        setBrandPreferences(parsedPrefs);

        const mods = stockRes.filter((i) => i.category === 'modulo');
        const invs = stockRes.filter((i) => i.category === 'inversor');
        const activeInst = installersRes.find((i) => i.ativo);

        const defaultModId = mods[0]?.id ?? FALLBACK_MODULES[0].id;
        const defaultInvId = invs[0]?.id ?? FALLBACK_INVERTERS[0].id;
        const defaultInstId = activeInst?.id ?? '';

        const hydrateForm = (rawForm: QuoteFormState): QuoteFormState => {
          const refCity =
            BRAZIL_CITIES.find((c) => c.id === rawForm.cityId) ?? BRAZIL_CITIES[0];
          const phase = rawForm.connectionPhase ?? 'bifasico';
          return {
            ...rawForm,
            connectionPhase: phase,
            gridVoltage: rawForm.gridVoltage ?? getDefaultGridVoltageForPhase(phase),
            shadingLevel: rawForm.shadingLevel ?? 'nenhum',
            performanceRatioPct: resolvePerformanceRatioPct(
              rawForm.performanceRatioPct,
              rawForm.performanceRatioCustomized,
            ),
            performanceRatioCustomized: Boolean(rawForm.performanceRatioCustomized),
            inverterTopology: rawForm.inverterTopology ?? 'string',
            batteryId: rawForm.batteryId ?? FALLBACK_BATTERIES[0].id,
            batteryQty: rawForm.batteryQty ?? 1,
            backupTargetHours: rawForm.backupTargetHours ?? 4,
            backupEssentialLoadKw: rawForm.backupEssentialLoadKw ?? 1.2,
            sellerName:
              rawForm.sellerName?.trim() || currentUser.name || '',
            sellerPhone:
              rawForm.sellerPhone?.trim() ||
              currentUser.phone?.trim() ||
              getConfigString(configsRes, 'consultor_telefone', ''),
            sellerEmail:
              rawForm.sellerEmail?.trim() ||
              currentUser.email?.trim() ||
              getConfigString(configsRes, 'consultor_email', ''),
            paymentConditions:
              rawForm.paymentConditions ??
              getConfigString(
                configsRes,
                'condicoes_pagamento_padrao',
                DEFAULT_PAYMENT_CONDITIONS,
              ),
            exclusionsText:
              rawForm.exclusionsText ??
              getConfigString(
                configsRes,
                'exclusoes_proposta_padrao',
                DEFAULT_PROPOSAL_EXCLUSIONS,
              ),
            internalNotes: rawForm.internalNotes ?? '',
            attachments: Array.isArray(rawForm.attachments) ? rawForm.attachments : [],
            billAudit:
              rawForm.billAudit &&
              (rawForm.billAudit.status === 'ok' ||
                rawForm.billAudit.status === 'alerta') &&
              Array.isArray(rawForm.billAudit.checks)
                ? rawForm.billAudit
                : null,
            client: {
              ...rawForm.client,
              neighborhood: rawForm.client?.neighborhood ?? '',
              city: rawForm.client?.city ?? '',
              uf: rawForm.client?.uf ?? '',
            },
          };
        };

        if (initialBudget?.formState) {
          setFormState(
            hydrateForm({
              ...createInitialFormState(
                currentUserRef.current,
                configsRes,
                defaultModId,
                defaultInvId,
                defaultInstId,
                initialBudget.code ?? initialBudget.formState.code,
              ),
              ...initialBudget.formState,
              id: initialBudget.id ?? initialBudget.formState.id,
              status: initialBudget.status ?? initialBudget.formState.status ?? 'Em Aberto',
            }),
          );
        } else {
          const nextCode = generateNextCode(quotesRes);
          setFormState(
            createInitialFormState(
              currentUserRef.current,
              configsRes,
              defaultModId,
              defaultInvId,
              defaultInstId,
              nextCode,
            ),
          );
        }

        // Atualização automática em segundo plano ao acessar (respeitando janela de 6h para preservar cota)
        const lastSyncMs = parsedPrefs.lastSyncedAt
          ? new Date(parsedPrefs.lastSyncedAt).getTime()
          : 0;
        const isCatalogStale = !lastSyncMs || Date.now() - lastSyncMs > 1000 * 60 * 60 * 6;
        if (parsedPrefs.autoSyncOnLoad && isCatalogStale && !autoSyncTriggeredRef.current) {
          autoSyncTriggeredRef.current = true;
          void executeCatalogSync(parsedPrefs, stockRes, configsRes, false, true, {
            scope: 'selected',
          });
        }
      } catch (err) {
        if (!active) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar os dados do módulo de orçamento.',
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    bootstrap();
    return () => {
      active = false;
    };
  }, [dataProvider, initialBudget, executeCatalogSync]);

  // Mantém nome, WhatsApp e e-mail do consultor sincronizados com o usuário logado quando vazios
  useEffect(() => {
    setFormState((prev) => {
      const nextSellerName = prev.sellerName?.trim() ? prev.sellerName : currentUser.name || '';
      const nextSellerPhone = prev.sellerPhone?.trim() ? prev.sellerPhone : currentUser.phone || '';
      const nextSellerEmail = prev.sellerEmail?.trim() ? prev.sellerEmail : currentUser.email || '';
      if (
        nextSellerName === prev.sellerName &&
        nextSellerPhone === prev.sellerPhone &&
        nextSellerEmail === prev.sellerEmail
      ) {
        return prev;
      }
      return {
        ...prev,
        sellerName: nextSellerName,
        sellerPhone: nextSellerPhone,
        sellerEmail: nextSellerEmail,
      };
    });
  }, [currentUser.name, currentUser.phone, currentUser.email]);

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

  const allBatteriesCatalog = useMemo(() => {
    const storedBats = stockItems.filter((i) => i.category === 'bateria');
    const storedIds = new Set(storedBats.map((b) => b.id));
    const missingFallbacks = FALLBACK_BATTERIES.filter((b) => !storedIds.has(b.id));
    return [...storedBats, ...missingFallbacks];
  }, [stockItems]);

  const catalogSyncHistory = useMemo(
    () => parseCatalogSyncHistoryFromConfigs(systemConfigs),
    [systemConfigs],
  );

  // Filtra o catálogo exibido no orçamento conforme as marcas escolhidas pelo integrador
  // (modelos incluídos manualmente permanecem sempre visíveis)
  const modulesCatalog = useMemo(() => {
    const filtered = allModulesCatalog.filter(
      (m) =>
        m.catalog_source === 'custom' ||
        matchesBrandList(m.brand, brandPreferences.moduleBrands),
    );
    return filtered.length > 0 ? filtered : allModulesCatalog;
  }, [allModulesCatalog, brandPreferences.moduleBrands]);

  const invertersCatalog = useMemo(() => {
    const stringPool = allInvertersCatalog.filter(
      (i) =>
        i.inverter_type !== 'Microinversor' &&
        i.inverter_type !== 'Híbrido' &&
        (i.catalog_source === 'custom' ||
          matchesBrandList(i.brand, brandPreferences.stringInverterBrands)),
    );
    const microPool = allInvertersCatalog.filter(
      (i) =>
        i.inverter_type === 'Microinversor' &&
        (i.catalog_source === 'custom' ||
          matchesBrandList(i.brand, brandPreferences.microInverterBrands)),
    );
    const hybridPool = allInvertersCatalog.filter(
      (i) =>
        i.inverter_type === 'Híbrido' &&
        (i.catalog_source === 'custom' ||
          matchesBrandList(i.brand, brandPreferences.stringInverterBrands)),
    );
    const fallbackString = allInvertersCatalog.filter(
      (i) => i.inverter_type !== 'Microinversor' && i.inverter_type !== 'Híbrido',
    );
    const fallbackMicro = allInvertersCatalog.filter(
      (i) => i.inverter_type === 'Microinversor',
    );
    const fallbackHybrid = allInvertersCatalog.filter(
      (i) => i.inverter_type === 'Híbrido',
    );
    return [
      ...(stringPool.length > 0 ? stringPool : fallbackString),
      ...(microPool.length > 0 ? microPool : fallbackMicro),
      ...(hybridPool.length > 0
        ? hybridPool
        : fallbackHybrid.length > 0
          ? fallbackHybrid
          : FALLBACK_HYBRID_INVERTERS),
    ];
  }, [
    allInvertersCatalog,
    brandPreferences.stringInverterBrands,
    brandPreferences.microInverterBrands,
  ]);

  const batteriesCatalog = useMemo(() => {
    const allowedBatteryBrands =
      brandPreferences.batteryBrands ?? DEFAULT_BRAND_PREFERENCES.batteryBrands ?? [];
    const filtered = allBatteriesCatalog.filter(
      (b) =>
        b.catalog_source === 'custom' ||
        matchesBrandList(b.brand, allowedBatteryBrands),
    );
    return filtered.length > 0 ? filtered : allBatteriesCatalog;
  }, [allBatteriesCatalog, brandPreferences.batteryBrands]);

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
    await executeCatalogSync(
      prefsToUse,
      stockItems,
      systemConfigs,
      true,
      false,
      options ?? { scope: 'selected' },
    );
  };

  const handleAddCustomEquipment = async (item: OrnerStockItem) => {
    if (isReadOnly) return;
    const saved = await dataProvider.save<OrnerStockItem>('stock_items', item);
    setStockItems((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)]);

    if (saved.category === 'modulo') {
      setFormState((prev) => ({
        ...prev,
        moduleId: saved.id,
        financial: {
          ...prev.financial,
          annualDegradationPct:
            typeof saved.degradation_annual_pct === 'number'
              ? saved.degradation_annual_pct
              : prev.financial.annualDegradationPct,
        },
      }));
      triggerFeedback('Modelo de placa salvo no banco e selecionado');
    } else if (saved.category === 'inversor') {
      const nextTopology =
        saved.inverter_type === 'Microinversor'
          ? 'microinversor'
          : saved.inverter_type === 'Híbrido'
            ? 'hibrido'
            : 'string';
      setFormState((prev) => ({
        ...prev,
        inverterTopology: nextTopology,
        autoSelectInverter: false,
        inverterId: saved.id,
        inverterQty: 1,
      }));
      triggerFeedback(
        nextTopology === 'microinversor'
          ? 'Microinversor incluído'
          : nextTopology === 'hibrido'
            ? 'Inversor híbrido incluído'
            : 'Inversor incluído',
      );
    } else if (saved.category === 'bateria') {
      setFormState((prev) => ({
        ...prev,
        inverterTopology: 'hibrido',
        batteryId: saved.id,
        batteryQty: prev.batteryQty ?? 2,
      }));
      triggerFeedback('Modelo de bateria incluído');
    }
  };

  const handleUpdateCatalogEquipment = async (item: OrnerStockItem) => {
    if (isReadOnly) return;
    const saved = await dataProvider.save<OrnerStockItem>('stock_items', item);
    setStockItems((prev) =>
      prev.some((x) => x.id === saved.id)
        ? prev.map((x) => (x.id === saved.id ? saved : x))
        : [saved, ...prev],
    );
    if (saved.category === 'modulo' && formState.moduleId === saved.id) {
      setFormState((prev) => ({
        ...prev,
        financial: {
          ...prev.financial,
          annualDegradationPct:
            typeof saved.degradation_annual_pct === 'number'
              ? saved.degradation_annual_pct
              : prev.financial.annualDegradationPct,
        },
      }));
    }
    triggerFeedback('Equipamento atualizado com o datasheet');
  };

  const handleAddCustomEquipments = async (items: OrnerStockItem[]) => {
    if (isReadOnly) return;
    if (!items || items.length === 0) return;
    if (items.length === 1) {
      await handleAddCustomEquipment(items[0]);
      return;
    }

    const savedList: OrnerStockItem[] = [];
    for (const item of items) {
      const saved = await dataProvider.save<OrnerStockItem>('stock_items', item);
      savedList.push(saved);
    }

    const savedIds = new Set(savedList.map((s) => s.id));
    setStockItems((prev) => [
      ...savedList.slice().reverse(),
      ...prev.filter((x) => !savedIds.has(x.id)),
    ]);

    const lastModule = [...savedList].reverse().find((s) => s.category === 'modulo');
    const lastInverter = [...savedList].reverse().find((s) => s.category === 'inversor');
    const lastBattery = [...savedList].reverse().find((s) => s.category === 'bateria');

    const moduleCountSaved = savedList.filter((s) => s.category === 'modulo').length;
    const inverterCountSaved = savedList.filter((s) => s.category === 'inversor').length;
    const batteryCountSaved = savedList.filter((s) => s.category === 'bateria').length;

    setFormState((prev) => {
      let next = prev;
      if (lastModule) {
        next = {
          ...next,
          moduleId: lastModule.id,
          financial: {
            ...next.financial,
            annualDegradationPct:
              typeof lastModule.degradation_annual_pct === 'number'
                ? lastModule.degradation_annual_pct
                : next.financial.annualDegradationPct,
          },
        };
      }
      if (lastInverter) {
        const nextTopology =
          lastInverter.inverter_type === 'Microinversor'
            ? 'microinversor'
            : lastInverter.inverter_type === 'Híbrido'
              ? 'hibrido'
              : 'string';
        next = {
          ...next,
          inverterTopology: lastBattery ? 'hibrido' : nextTopology,
          autoSelectInverter: false,
          inverterId: lastInverter.id,
          inverterQty: 1,
        };
      }
      if (lastBattery) {
        next = {
          ...next,
          inverterTopology: 'hibrido',
          batteryId: lastBattery.id,
          batteryQty: next.batteryQty ?? 2,
        };
      }
      return next;
    });

    if (moduleCountSaved > 0 && inverterCountSaved === 0 && batteryCountSaved === 0) {
      triggerFeedback(
        `${moduleCountSaved} modelos de placa salvos no banco e disponíveis para futuros orçamentos`,
      );
    } else if (inverterCountSaved > 0 && batteryCountSaved > 0) {
      triggerFeedback(
        `${inverterCountSaved} ${inverterCountSaved === 1 ? 'inversor' : 'inversores'} e ${batteryCountSaved} ${batteryCountSaved === 1 ? 'bateria' : 'baterias'} salvos no banco e selecionados`,
      );
    } else if (inverterCountSaved > 0) {
      triggerFeedback(
        `${inverterCountSaved} modelos de inversor salvos no banco e disponíveis para futuros orçamentos`,
      );
    } else if (batteryCountSaved > 0) {
      triggerFeedback(
        `${batteryCountSaved} modelos de bateria salvos no banco e disponíveis para futuros orçamentos`,
      );
    }
  };

  const selectedInstaller = useMemo(
    () => installers.find((i) => i.id === formState.pricing.installerId) ?? null,
    [installers, formState.pricing.installerId],
  );

  const defaultValorKm = useMemo(
    () => getConfigNumber(systemConfigs, 'valor_km_padrao', 2.4),
    [systemConfigs],
  );

  const result = useMemo(
    () =>
      calculateSolarQuote(
        formState,
        modulesCatalog,
        invertersCatalog,
        selectedInstaller,
        defaultValorKm,
        externalFinalPrice,
        batteriesCatalog,
      ),
    [
      formState,
      modulesCatalog,
      invertersCatalog,
      selectedInstaller,
      defaultValorKm,
      externalFinalPrice,
      batteriesCatalog,
    ],
  );

  // Limpa aviso de cliente obrigatório assim que o usuário informa ou seleciona um cliente
  useEffect(() => {
    if (saveError && (formState.client.name.trim() || formState.client.clientId)) {
      setSaveError(null);
    }
  }, [saveError, formState.client.name, formState.client.clientId]);

  const handleSaveQuote = async () => {
    if (isReadOnly) return;

    const matchedRegistered = formState.client.clientId
      ? clients.find((c) => String(c.id) === String(formState.client.clientId))
      : undefined;
    const resolvedClientName =
      formState.client.name.trim() ||
      matchedRegistered?.name?.trim() ||
      (externalClientName || '').trim();

    if (!resolvedClientName) {
      setSaveError(
        'Não é possível salvar o orçamento sem informar um cliente. Preencha o nome do cliente ou selecione um cliente cadastrado.',
      );
      setActiveTab('dimensionamento');
      window.setTimeout(() => {
        const nameInput = document.getElementById('client-name') as HTMLInputElement | null;
        if (nameInput) {
          nameInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
          nameInput.focus();
        }
      }, 80);
      return;
    }

    setSaveError(null);
    setSaving(true);
    try {
      const normalizedFormState: QuoteFormState =
        formState.client.name.trim() === resolvedClientName
          ? formState
          : {
              ...formState,
              client: {
                ...formState.client,
                name: resolvedClientName,
              },
            };

      const basePayload = buildOrnerOrcamento(normalizedFormState, result, currentUser);
      const payload = onBeforeSave ? onBeforeSave(basePayload) : basePayload;
      const exists = savedQuotes.some((q) => q.id === payload.id);

      let persisted: OrnerOrcamento;
      if (exists) {
        const updated = await dataProvider.update<OrnerOrcamento>(
          'orcamentos',
          payload.id,
          payload,
        );
        persisted = updated ?? payload;
        setSavedQuotes((prev) =>
          prev.map((q) => (q.id === persisted.id ? persisted : q)),
        );
      } else {
        persisted = await dataProvider.save<OrnerOrcamento>('orcamentos', payload);
        setSavedQuotes((prev) => [persisted, ...prev]);
      }

      if (onSaved) {
        await onSaved(persisted);
      }

      // Mantém o cliente recém-orçado imediatamente pesquisável na sessão atual
      const normalizedSavedName = resolvedClientName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      setClients((prev) => {
        const alreadyListed = prev.some(
          (c) =>
            (normalizedFormState.client.clientId &&
              String(c.id) === String(normalizedFormState.client.clientId)) ||
            c.name
              .trim()
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .replace(/\s+/g, ' ') === normalizedSavedName,
        );
        if (alreadyListed) return prev;
        const cityRef =
          BRAZIL_CITIES.find((c) => c.id === normalizedFormState.cityId) ??
          BRAZIL_CITIES[0];
        const quoteClient: OrnerClient = {
          id: `orc-client-${String(persisted.id)}`,
          name: resolvedClientName,
          phone: normalizedFormState.client.phone || '',
          cep: normalizedFormState.client.cep || '',
          address: normalizedFormState.client.address || '',
          address_number: normalizedFormState.client.addressNumber || '',
          neighborhood: normalizedFormState.client.neighborhood || '',
          complement: normalizedFormState.client.complement || '',
          city: (normalizedFormState.client.city || '').trim() || cityRef.city,
          uf:
            (normalizedFormState.client.uf || '').trim().toUpperCase() ||
            cityRef.state,
          plates_count: result.moduleCount,
          document: normalizedFormState.client.document || '',
          email: normalizedFormState.client.email || '',
          consumer_unit: normalizedFormState.client.consumerUnit || '',
          segment: normalizedFormState.client.segment,
        };
        return [...prev, quoteClient].sort((a, b) =>
          a.name.localeCompare(b.name, 'pt-BR'),
        );
      });

      triggerFeedback('Orçamento salvo');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar o orçamento. Tente novamente.';
      setSaveError(msg);
    } finally {
      setSaving(false);
    }
  };

  const moduleRootRef = useRef<HTMLDivElement | null>(null);

  const scrollModuleToTop = useCallback(() => {
    const mainEl =
      moduleRootRef.current?.closest('main') ??
      (typeof document !== 'undefined' ? document.querySelector('main') : null);
    if (mainEl) {
      mainEl.scrollTop = 0;
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    if (loading) return;
    scrollModuleToTop();
    const frameId = window.requestAnimationFrame(scrollModuleToTop);
    return () => window.cancelAnimationFrame(frameId);
  }, [loading, activeTab, scrollModuleToTop]);

  // Sincronização opcional do nome do cliente vindo da aba Formação de preço
  useEffect(() => {
    if (externalClientName === undefined) return;
    if (externalClientName === lastExternalClientRef.current) return;
    lastExternalClientRef.current = externalClientName;
    const trimmedExternal = externalClientName.trim();
    if (!trimmedExternal) return;
    setFormState((prev) => {
      if ((prev.client.name || '').trim() === trimmedExternal) return prev;
      return {
        ...prev,
        client: {
          ...prev.client,
          name: externalClientName,
        },
      };
    });
  }, [externalClientName]);

  const missingClientGateFields = useMemo(() => {
    const missing: string[] = [];
    const matchedRegistered = formState.client.clientId
      ? clients.find((c) => String(c.id) === String(formState.client.clientId))
      : undefined;
    const resolvedName =
      formState.client.name.trim() ||
      matchedRegistered?.name?.trim() ||
      (externalClientName || '').trim();
    const phoneDigits = (formState.client.phone || matchedRegistered?.phone || '').replace(
      /\D/g,
      '',
    );
    const cityVal = (formState.client.city || matchedRegistered?.city || '').trim();
    const ufVal = (formState.client.uf || matchedRegistered?.uf || '').trim();

    if (resolvedName.length < 2) {
      missing.push('Nome do cliente');
    }
    if (phoneDigits.length < 10) {
      missing.push('Telefone / WhatsApp');
    }
    if (cityVal.length < 2 || ufVal.length !== 2) {
      missing.push('Cidade e UF');
    }
    return missing;
  }, [
    formState.client.clientId,
    formState.client.name,
    formState.client.phone,
    formState.client.city,
    formState.client.uf,
    clients,
    externalClientName,
  ]);

  const isClientGateActive = !isReadOnly && missingClientGateFields.length > 0;
  const clientGateMessage = isClientGateActive
    ? `Preencha os dados do cliente na etapa 1 (${missingClientGateFields.join(', ')}) para liberar esta etapa`
    : undefined;

  // Expõe controle imperativo e notificações para o container unificado
  useEffect(() => {
    if (solarControlRef) {
      solarControlRef.current = {
        getFormState: () => formState,
        setFormState: (next: QuoteFormState) =>
          setFormState({
            ...next,
            performanceRatioPct: resolvePerformanceRatioPct(
              next.performanceRatioPct,
              next.performanceRatioCustomized,
            ),
            performanceRatioCustomized: Boolean(next.performanceRatioCustomized),
          }),
        getResult: () => result,
        setActiveTab: (tab: ActiveTab) => {
          if (
            isClientGateActive &&
            (tab === 'equipamentos' ||
              tab === 'formacao' ||
              tab === 'financeiro' ||
              tab === 'proposta')
          ) {
            setActiveTab('dimensionamento');
            return;
          }
          setActiveTab(tab);
        },
        triggerSave: handleSaveQuote,
      };
    }
  }, [solarControlRef, formState, result, handleSaveQuote, isClientGateActive]);

  useEffect(() => {
    if (!onSolarStateChange || loading) return;
    onSolarStateChange({ formState, result, activeTab });
  }, [formState, result, activeTab, loading]);

  const handleSaveClient = async () => {
    if (isReadOnly) return;
    if (!formState.client.name.trim()) return;
    const cityRef = BRAZIL_CITIES.find((c) => c.id === formState.cityId) ?? BRAZIL_CITIES[0];
    const resolvedCity = (formState.client.city ?? '').trim() || cityRef.city;
    const resolvedUf = (formState.client.uf ?? '').trim().toUpperCase() || cityRef.state;

    const existingClientId = formState.client.clientId;
    const isQuoteOnlyClient =
      typeof existingClientId === 'string' &&
      existingClientId.startsWith('orc-client-');

    if (existingClientId && !isQuoteOnlyClient) {
      const updated = await dataProvider.update<OrnerClient>(
        'lavagem_clients',
        existingClientId,
        {
          name: formState.client.name.trim(),
          phone: formState.client.phone,
          cep: formState.client.cep,
          address: formState.client.address,
          address_number: formState.client.addressNumber,
          neighborhood: formState.client.neighborhood ?? '',
          complement: formState.client.complement,
          city: resolvedCity,
          uf: resolvedUf,
          plates_count: result.moduleCount,
          document: formState.client.document,
          email: formState.client.email,
          consumer_unit: formState.client.consumerUnit,
          segment: formState.client.segment,
        },
      );
      if (updated) {
        setClients((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        triggerFeedback('Cadastro do cliente atualizado');
      }
      return;
    }

    const newClient: OrnerClient = {
      id: `cli-${Date.now()}`,
      name: formState.client.name.trim(),
      phone: formState.client.phone,
      cep: formState.client.cep,
      address: formState.client.address,
      address_number: formState.client.addressNumber,
      neighborhood: formState.client.neighborhood ?? '',
      complement: formState.client.complement,
      city: resolvedCity,
      uf: resolvedUf,
      plates_count: result.moduleCount,
      document: formState.client.document,
      email: formState.client.email,
      consumer_unit: formState.client.consumerUnit,
      segment: formState.client.segment,
    };

    const created = await dataProvider.save<OrnerClient>('lavagem_clients', newClient);
    setClients((prev) =>
      [created, ...prev.filter((c) => String(c.id) !== String(existingClientId ?? ''))].sort(
        (a, b) => a.name.localeCompare(b.name, 'pt-BR'),
      ),
    );
    setFormState((prev) => ({
      ...prev,
      client: {
        ...prev.client,
        clientId: created.id,
        city: resolvedCity,
        uf: resolvedUf,
      },
    }));
    triggerFeedback('Cliente cadastrado');
  };

  const handleCreateNew = () => {
    const nextCode = generateNextCode(savedQuotes);
    const activeInst = installers.find((i) => i.ativo);
    const fresh = createInitialFormState(
      currentUser,
      systemConfigs,
      modulesCatalog[0]?.id ?? FALLBACK_MODULES[0].id,
      invertersCatalog[0]?.id ?? FALLBACK_INVERTERS[0].id,
      activeInst?.id ?? '',
      nextCode,
    );
    setFormState(fresh);
    setActiveTab(defaultWorkflowTab);
    onCreateNewQuote?.();
    triggerFeedback(`Novo rascunho ${nextCode}`);
  };

  const handleSelectQuote = (quote: OrnerOrcamento) => {
    const refCity =
      BRAZIL_CITIES.find((c) => c.id === quote.formState.cityId) ?? BRAZIL_CITIES[0];
    const phase = quote.formState.connectionPhase ?? 'bifasico';
    setFormState({
      ...quote.formState,
      connectionPhase: phase,
      gridVoltage: quote.formState.gridVoltage ?? getDefaultGridVoltageForPhase(phase),
      shadingLevel: quote.formState.shadingLevel ?? 'nenhum',
      performanceRatioPct: resolvePerformanceRatioPct(
        quote.formState.performanceRatioPct,
        quote.formState.performanceRatioCustomized,
      ),
      performanceRatioCustomized: Boolean(quote.formState.performanceRatioCustomized),
      inverterTopology: quote.formState.inverterTopology ?? 'string',
      batteryId: quote.formState.batteryId ?? FALLBACK_BATTERIES[0].id,
      batteryQty: quote.formState.batteryQty ?? 1,
      backupTargetHours: quote.formState.backupTargetHours ?? 4,
      backupEssentialLoadKw: quote.formState.backupEssentialLoadKw ?? 1.2,
      sellerPhone:
        quote.formState.sellerPhone ??
        currentUser.phone ??
        getConfigString(systemConfigs, 'consultor_telefone', ''),
      sellerEmail:
        quote.formState.sellerEmail ??
        currentUser.email ??
        getConfigString(systemConfigs, 'consultor_email', ''),
      paymentConditions:
        quote.formState.paymentConditions ??
        getConfigString(
          systemConfigs,
          'condicoes_pagamento_padrao',
          DEFAULT_PAYMENT_CONDITIONS,
        ),
      exclusionsText:
        quote.formState.exclusionsText ??
        getConfigString(
          systemConfigs,
          'exclusoes_proposta_padrao',
          DEFAULT_PROPOSAL_EXCLUSIONS,
        ),
      internalNotes: quote.formState.internalNotes ?? '',
      attachments: Array.isArray(quote.formState.attachments)
        ? quote.formState.attachments
        : [],
      billAudit:
        quote.formState.billAudit &&
        (quote.formState.billAudit.status === 'ok' ||
          quote.formState.billAudit.status === 'alerta') &&
        Array.isArray(quote.formState.billAudit.checks)
          ? quote.formState.billAudit
          : null,
      client: {
        ...quote.formState.client,
        neighborhood: quote.formState.client?.neighborhood ?? '',
        city: quote.formState.client?.city ?? refCity.city,
        uf: quote.formState.client?.uf ?? refCity.state,
      },
    });
    setActiveTab(defaultWorkflowTab);
    onSelectSavedQuote?.(quote);
  };

  const handleDuplicateQuote = async (quote: OrnerOrcamento) => {
    const nextCode = generateNextCode(savedQuotes);
    const clonedForm: QuoteFormState = {
      ...quote.formState,
      id: nextCode.toLowerCase(),
      code: nextCode,
      status: 'Em Aberto',
      createdAt: new Date().toISOString(),
      client: {
        ...quote.formState.client,
        name: `${quote.formState.client.name || 'Cliente'} (cópia)`,
      },
    };
    const clonedCalc = calculateSolarQuote(
      clonedForm,
      modulesCatalog,
      invertersCatalog,
      installers.find((i) => i.id === clonedForm.pricing.installerId) ?? null,
      defaultValorKm,
    );
    const clonedRecord = buildOrnerOrcamento(clonedForm, clonedCalc, currentUser);
    const saved = await dataProvider.save<OrnerOrcamento>('orcamentos', clonedRecord);
    setSavedQuotes((prev) => [saved, ...prev]);
    setFormState(saved.formState);
    triggerFeedback(`Duplicado como ${nextCode}`);
  };

  const handleDeleteQuote = async (id: string) => {
    await dataProvider.delete('orcamentos', id);
    setSavedQuotes((prev) => {
      const next = prev.filter((q) => q.id !== id);
      if (id === formState.id && next.length > 0) {
        setFormState(next[0].formState);
      }
      return next;
    });
    triggerFeedback('Orçamento excluído');
  };

  const handleUpdateStatus = async (id: string, status: OrnerBudgetStatus) => {
    await dataProvider.update<OrnerOrcamento>('orcamentos', id, { status });
    setSavedQuotes((prev) =>
      prev.map((q) =>
        q.id === id
          ? { ...q, status, formState: { ...q.formState, status } }
          : q,
      ),
    );
    if (formState.id === id) {
      setFormState((prev) => ({ ...prev, status }));
    }
  };

  const isPricingGateActive = !isReadOnly && Boolean(renderPricingTab) && !pricingValidated;
  const isProposalPreviewLocked = isClientGateActive || isPricingGateActive;

  useEffect(() => {
    if (
      isClientGateActive &&
      (activeTab === 'equipamentos' ||
        activeTab === 'formacao' ||
        activeTab === 'financeiro' ||
        activeTab === 'proposta')
    ) {
      setActiveTab('dimensionamento');
      return;
    }
    if (isPricingGateActive && (activeTab === 'financeiro' || activeTab === 'proposta')) {
      setActiveTab('formacao');
    }
  }, [isClientGateActive, isPricingGateActive, activeTab]);

  const activeStepIndex = workflowSteps.findIndex((s) => s.id === activeTab);
  const isWorkflowTab = activeStepIndex >= 0;
  const prevStep = activeStepIndex > 0 ? workflowSteps[activeStepIndex - 1] : null;
  const nextStep =
    activeStepIndex >= 0 && activeStepIndex < workflowSteps.length - 1
      ? workflowSteps[activeStepIndex + 1]
      : null;
  const isNextLockedByClient =
    isClientGateActive && Boolean(nextStep && nextStep.id !== 'dimensionamento');
  const isNextLockedByPricing =
    isPricingGateActive &&
    Boolean(nextStep && (nextStep.id === 'financeiro' || nextStep.id === 'proposta'));
  const isNextStepLocked = isNextLockedByClient || isNextLockedByPricing;

  if (loading) {
    return (
      <div className="min-h-[600px] bg-slate-50 dark:bg-slate-950 p-6 lg:p-8">
        <div className="max-w-7xl mx-auto space-y-6 animate-pulse">
          <div className="h-12 bg-slate-200 dark:bg-slate-800 rounded-lg w-1/3" />
          <div className="h-14 bg-slate-200 dark:bg-slate-800 rounded-lg" />
          <div className="h-24 bg-slate-200 dark:bg-slate-800 rounded-lg" />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 h-80 bg-slate-200 dark:bg-slate-800 rounded-lg" />
            <div className="lg:col-span-5 h-80 bg-slate-200 dark:bg-slate-800 rounded-lg" />
          </div>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-[400px] flex items-center justify-center p-6 bg-slate-50 dark:bg-slate-950">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/50 rounded-lg p-6 text-center">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Erro ao carregar módulo de orçamento
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5">{loadError}</p>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={moduleRootRef}
      className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col"
    >
      {/* Cabeçalho de comando de alto contraste + Barra horizontal de etapas */}
      <header className="no-print sticky top-0 z-20 rounded-xl overflow-hidden shadow-sm border border-slate-200 dark:border-slate-800">
        {/* Linha 1: Barra escura de comando (Opções + Ações globais) */}
        <div className="bg-slate-900 dark:bg-slate-950 text-white px-3 sm:px-4 py-2">
          <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2">
            {topOptionsBar ? (
              <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                {topOptionsBar}
              </div>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                {onCancel && (
                  <button
                    type="button"
                    onClick={onCancel}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-white pr-2 border-r border-slate-700 whitespace-nowrap shrink-0"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Voltar
                  </button>
                )}
                <div className="flex items-center gap-2 text-xs min-w-0">
                  <span className="font-semibold text-white whitespace-nowrap shrink-0">
                    Orçamento técnico
                  </span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-slate-300 whitespace-nowrap shrink-0 tabular-nums">
                    {formState.code}
                  </span>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {feedback && (
                <span className="hidden xl:inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300 mr-1 whitespace-nowrap">
                  <Check className="w-3.5 h-3.5" />
                  {feedback}
                </span>
              )}

              {!hideCatalogButton && (
                <button
                  type="button"
                  onClick={() =>
                    setActiveTab(activeTab === 'catalogo' ? defaultWorkflowTab : 'catalogo')
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'catalogo'
                      ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                      : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {catalogSyncing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
                  ) : (
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  )}
                  Catálogo
                </button>
              )}

              {!hideCatalogButton && (
                <div
                  className="hidden sm:block h-4 w-px bg-slate-700 mx-0.5"
                  aria-hidden="true"
                />
              )}

              <button
                type="button"
                disabled={isProposalPreviewLocked}
                onClick={() => {
                  if (!isProposalPreviewLocked) setShowProposalPreview(true);
                }}
                title={
                  isClientGateActive
                    ? clientGateMessage
                    : isPricingGateActive
                      ? 'Valide a formação de preço na etapa 3 para visualizar a proposta'
                      : 'Visualizar proposta comercial'
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  isProposalPreviewLocked
                    ? 'text-slate-400 bg-slate-800/50 border-slate-700/70 cursor-not-allowed opacity-65'
                    : 'text-slate-100 bg-slate-800 hover:bg-slate-700 border-slate-600'
                }`}
              >
                {isProposalPreviewLocked ? (
                  <Lock className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
                Visualizar proposta
              </button>

              {!isReadOnly && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveQuote}
                  className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-white bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0 shadow-xs"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Salvando...' : 'Salvar orçamento'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Linha 2: Trilha horizontal de etapas com o mesmo tamanho compacto dos botões de Opções */}
        <div className="bg-slate-200/90 dark:bg-slate-900 border-t border-slate-700/60 dark:border-slate-800 border-b border-slate-300 dark:border-slate-700 px-3 sm:px-4 py-1.5">
          <nav
            aria-label="Etapas do orçamento"
            className="max-w-[1440px] mx-auto flex flex-wrap items-center gap-1.5"
          >
            {workflowSteps.map((step, idx) => {
              const Icon = step.icon;
              const isActive = activeTab === step.id;
              const isLockedByClient =
                isClientGateActive && step.id !== 'dimensionamento';
              const isLockedByPricing =
                isPricingGateActive &&
                (step.id === 'financeiro' || step.id === 'proposta');
              const isLockedStep = isLockedByClient || isLockedByPricing;
              const isCompleted = isWorkflowTab && !isLockedStep && idx < activeStepIndex;
              return (
                <button
                  key={step.id}
                  type="button"
                  disabled={isLockedStep}
                  onClick={() => {
                    if (!isLockedStep) setActiveTab(step.id);
                  }}
                  aria-current={isActive ? 'step' : undefined}
                  aria-disabled={isLockedStep || undefined}
                  title={
                    isLockedByClient
                      ? clientGateMessage
                      : isLockedByPricing
                        ? 'Valide o preço na etapa 3 (Formação de preço) para liberar esta aba'
                        : undefined
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs transition-all whitespace-nowrap shrink-0 border ${
                    isLockedStep
                      ? 'bg-slate-100/90 dark:bg-slate-800/50 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-800 cursor-not-allowed opacity-75 font-medium'
                      : isActive
                        ? 'bg-indigo-600 dark:bg-indigo-500 text-white border-indigo-700 dark:border-indigo-400 shadow-xs font-semibold'
                        : 'bg-white dark:bg-slate-800/95 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500 hover:bg-indigo-50/70 dark:hover:bg-slate-800 hover:text-indigo-700 dark:hover:text-indigo-300 font-medium'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full text-[10px] font-bold inline-flex items-center justify-center shrink-0 transition-colors ${
                      isLockedStep
                        ? 'bg-slate-200 dark:bg-slate-700/70 text-slate-400 dark:text-slate-500'
                        : isActive
                          ? 'bg-white text-indigo-700 dark:text-indigo-600'
                          : isCompleted
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-200/90 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {isLockedStep ? (
                      <Lock className="w-2.5 h-2.5" />
                    ) : isCompleted ? (
                      <Check className="w-2.5 h-2.5" />
                    ) : (
                      step.stepNumber
                    )}
                  </span>
                  <Icon
                    className={`w-3.5 h-3.5 hidden sm:inline shrink-0 ${
                      isLockedStep
                        ? 'text-slate-400 dark:text-slate-600'
                        : isActive
                          ? 'text-indigo-100'
                          : 'text-slate-400 dark:text-slate-400'
                    }`}
                  />
                  <span>{step.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Conteúdo principal compacto */}
      <main
        className={`flex-1 px-2 sm:px-3 lg:px-4 pt-3 pb-5 max-w-[1440px] w-full mx-auto space-y-3.5 ${
          showProposalPreview && activeTab !== 'proposta' ? 'print:hidden' : ''
        }`}
      >
        {isReadOnly && (
          <div
            role="status"
            className="no-print rounded-lg border border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950 dark:text-amber-100"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Eye className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                Você está no <strong>Modo Consulta (Apenas Leitura)</strong>
                {formState.client.name?.trim() ? ` · ${formState.client.name.trim()}` : ''}
                {activeVariantName ? ` (${activeVariantName})` : ''}. Navegue pelas abas e opções para ver tudo o que o cliente escolheu — nenhuma alteração pode ser feita.
              </span>
            </div>
            {(onCancel || onOpenSavedList) && (
              <button
                type="button"
                onClick={() => (onCancel ?? onOpenSavedList)?.()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-amber-900 dark:text-amber-200 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 hover:bg-amber-100/70 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Sair da consulta
              </button>
            )}
          </div>
        )}

        {saveError && (
          <div
            role="alert"
            className="no-print rounded-lg border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/35 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs text-red-800 dark:text-red-200"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
              <span className="font-medium">{saveError}</span>
            </div>
            <button
              type="button"
              onClick={() => setSaveError(null)}
              aria-label="Fechar aviso"
              className="p-0.5 text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-200 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {activeTab !== 'formacao' &&
          activeTab !== 'proposta' &&
          activeTab !== 'salvos' &&
          activeTab !== 'catalogo' && (
            <KpiSummaryStrip
              result={result}
              financingMonths={formState.financial.financingMonths}
              pricingValidated={pricingValidated}
              onNavigatePricing={
                renderPricingTab && !isClientGateActive
                  ? () => setActiveTab('formacao')
                  : undefined
              }
            />
          )}

        {renderPricingTab && (
          <div className={activeTab === 'formacao' ? 'block' : 'hidden'}>
            {renderPricingTab()}
          </div>
        )}

        {activeTab === 'dimensionamento' && (
          <DimensioningView
            formState={formState}
            result={result}
            clients={clients}
            billImportEndpoint={billImportEndpoint}
            readOnly={isReadOnly}
            canAdvanceToEquipment={!isClientGateActive}
            missingClientGateFields={missingClientGateFields}
            onChange={handleFormStateChange}
            onSaveClient={handleSaveClient}
            onNavigateTab={(tab) => {
              if (isClientGateActive && tab !== 'catalogo') return;
              setActiveTab(tab);
            }}
          />
        )}

        {activeTab === 'equipamentos' && (
          <EquipmentPricingView
            formState={formState}
            result={result}
            modulesCatalog={modulesCatalog}
            invertersCatalog={invertersCatalog}
            batteriesCatalog={batteriesCatalog}
            suppliers={suppliers}
            hasLockedExternalPrice={
              typeof externalFinalPrice === 'number' && externalFinalPrice > 0
            }
            datasheetAnalyzeEndpoint={datasheetAnalyzeEndpoint}
            readOnly={isReadOnly}
            onChange={handleFormStateChange}
            onAddEquipment={handleAddCustomEquipment}
            onAddEquipments={handleAddCustomEquipments}
            onNavigateFinancial={() =>
              setActiveTab(
                isReadOnly ? 'financeiro' : renderPricingTab ? 'formacao' : 'financeiro',
              )
            }
          />
        )}

        {activeTab === 'catalogo' && (
          <BrandCatalogView
            preferences={brandPreferences}
            modulesCatalog={allModulesCatalog}
            invertersCatalog={allInvertersCatalog}
            batteriesCatalog={allBatteriesCatalog}
            suppliers={suppliers}
            datasheetAnalyzeEndpoint={datasheetAnalyzeEndpoint}
            syncing={catalogSyncing}
            syncError={catalogSyncError}
            syncSources={catalogSyncSources}
            lastSyncRun={lastCatalogSyncRun}
            syncHistory={catalogSyncHistory}
            onDismissLastSync={() => setLastCatalogSyncRun(null)}
            onChangePreferences={handleSaveBrandPreferences}
            onSyncNow={handleSyncCatalogNow}
            onAddEquipments={handleAddCustomEquipments}
            onUpdateEquipment={handleUpdateCatalogEquipment}
            onNavigateDimensioning={() =>
              setActiveTab(isClientGateActive ? 'dimensionamento' : 'equipamentos')
            }
          />
        )}

        {activeTab === 'financeiro' && (
          <FinancialAnalysisView
            formState={formState}
            result={result}
            readOnly={isReadOnly}
            onChange={handleFormStateChange}
          />
        )}

        {activeTab === 'proposta' && (
          <ProposalPreviewView
            formState={formState}
            result={result}
            clients={clients}
            readOnly={isReadOnly}
            onChange={handleFormStateChange}
            onOpenPreview={() => setShowProposalPreview(true)}
            onNavigateClient={isReadOnly ? undefined : () => setActiveTab('dimensionamento')}
          />
        )}

        {activeTab === 'salvos' && (
          <SavedQuotesView
            quotes={savedQuotes}
            activeQuoteId={formState.id}
            onSelectQuote={handleSelectQuote}
            onCreateNew={handleCreateNew}
            onDuplicateQuote={handleDuplicateQuote}
            onDeleteQuote={handleDeleteQuote}
            onUpdateStatus={handleUpdateStatus}
          />
        )}

        {/* Rodapé de navegação passo a passo fixado apenas no fim do conteúdo */}
        {isWorkflowTab && (
          <footer className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-4">
            <div>
              {prevStep ? (
                <button
                  type="button"
                  onClick={() => setActiveTab(prevStep.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Anterior: {prevStep.shortLabel}
                </button>
              ) : (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Etapa 1 de {workflowSteps.length} · Consultor: {currentUser.name}
                </span>
              )}
            </div>

            <div className="hidden md:flex items-center gap-4 text-xs tabular-nums text-slate-600 dark:text-slate-400">
              <span>
                <strong className="text-slate-900 dark:text-slate-100">
                  {formatNumber(result.installedPowerKwp, 2)} kWp
                </strong>
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span>
                <strong className="text-orange-700 dark:text-orange-400">
                  {formatNumber(result.estimatedMonthlyGenKwh, 0)} kWh/mês
                </strong>
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span>
                {pricingValidated ? (
                  <strong className="text-slate-900 dark:text-slate-100">
                    {formatBRL(result.finalPrice, 2)}
                  </strong>
                ) : (
                  <span className="text-slate-500 dark:text-slate-400">
                    Preço pendente (etapa 3)
                  </span>
                )}
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              {!isReadOnly && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveQuote}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Salvando...' : 'Salvar orçamento'}
                </button>
              )}

              {nextStep ? (
                <div className="flex flex-col items-end gap-1">
                  <button
                    type="button"
                    disabled={isNextStepLocked}
                    onClick={() => {
                      if (!isNextStepLocked) setActiveTab(nextStep.id);
                    }}
                    title={
                      isNextLockedByClient
                        ? clientGateMessage
                        : isNextLockedByPricing
                          ? 'Valide a formação de preço acima para liberar a Análise financeira'
                          : undefined
                    }
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      isNextStepLocked
                        ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                        : activeTab === 'equipamentos'
                          ? 'text-white bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600'
                          : 'text-white bg-orange-700 hover:bg-orange-800'
                    }`}
                  >
                    {isNextStepLocked && <Lock className="w-3.5 h-3.5" />}
                    {isNextLockedByClient
                      ? 'Preencha os dados do cliente'
                      : isNextLockedByPricing
                        ? 'Valide o preço para avançar'
                        : `Próxima: ${nextStep.shortLabel}`}
                    {!isNextStepLocked && <ArrowRight className="w-3.5 h-3.5" />}
                  </button>
                  {isNextLockedByClient && (
                    <span className="text-[11px] text-amber-700 dark:text-amber-400">
                      Falta informar: {missingClientGateFields.join(', ')}
                    </span>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 rounded-md transition-colors whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimir ou salvar PDF
                </button>
              )}
            </div>
          </footer>
        )}
      </main>

      <ProposalPreviewModal
        open={showProposalPreview}
        formState={formState}
        result={result}
        clients={clients}
        onClose={() => setShowProposalPreview(false)}
        onEditInTab={
          !isReadOnly && activeTab !== 'proposta'
            ? () => {
                setShowProposalPreview(false);
                setActiveTab('proposta');
              }
            : undefined
        }
      />

      {showProposalPreview && activeTab !== 'proposta' && (
        <div className="hidden print:block">
          <ProposalDocument formState={formState} result={result} clients={clients} readOnly />
        </div>
      )}
    </div>
  );
}
