import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileText,
  FileUp,
  History,
  List,
  Loader2,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import { ChangeEvent, useMemo, useRef, useState } from 'react';
import {
  BR_BATTERY_BRANDS,
  BR_MICRO_INVERTER_BRANDS,
  BR_MODULE_BRANDS,
  BR_SOLAR_DISTRIBUTORS,
  BR_STRING_INVERTER_BRANDS,
  DEFAULT_BRAND_PREFERENCES,
  matchesBrandList,
  normalizeBrandName,
} from '../data/solarReference';
import {
  BrandCatalogPreferences,
  CatalogSyncHistoryEntry,
  CatalogSyncRequestOptions,
  CatalogSyncSource,
  CatalogSyncSpecificCategory,
  OrnerStockItem,
  OrnerSupplier,
} from '../types';
import {
  ACCEPTED_DATASHEET_MIME_TYPES,
  DatasheetEquipmentType,
  DatasheetPreviewItem,
  ExtractedDatasheetModel,
  MAX_DATASHEET_EMBED_BYTES,
  MAX_DATASHEET_READ_BYTES,
  PendingModuleDatasheet,
  buildStockItemsFromEquipmentDatasheet,
  buildUpdatedStockItemFromDatasheet,
  findExistingDuplicateBattery,
  findExistingDuplicateInverter,
  findExistingDuplicateModule,
  parseDatasheetPayload,
  parseEquipmentDatasheetPayload,
  readFileAsDataUrl,
  resolveModuleDatasheetUrl,
  selectBestMatchingVariantForTarget,
} from '../utils/moduleDatasheet';
import {
  formatBRL,
  formatNumber,
  getEffectiveMicroInputs,
} from '../utils/solarEngine';
import {
  BrandInspectScope,
  BrandInspectTarget,
  BrandModelsModal,
} from './BrandModelsModal';
import { CatalogSyncDetailsModal } from './CatalogSyncDetailsModal';
import { CatalogSyncScopeModal } from './CatalogSyncScopeModal';
import {
  DatasheetModelsSelectModal,
  DatasheetPreviewModal,
} from './ModuleDatasheetModals';

interface BrandCatalogViewProps {
  preferences: BrandCatalogPreferences;
  modulesCatalog: OrnerStockItem[];
  invertersCatalog: OrnerStockItem[];
  batteriesCatalog: OrnerStockItem[];
  suppliers?: OrnerSupplier[];
  datasheetAnalyzeEndpoint?: string;
  syncing: boolean;
  syncError: string | null;
  syncSources: CatalogSyncSource[];
  lastSyncRun?: CatalogSyncHistoryEntry | null;
  syncHistory?: CatalogSyncHistoryEntry[];
  onDismissLastSync?: () => void;
  onChangePreferences: (next: BrandCatalogPreferences) => Promise<void>;
  onSyncNow: (
    overridePrefs?: BrandCatalogPreferences,
    options?: CatalogSyncRequestOptions,
  ) => Promise<void>;
  onAddEquipments?: (items: OrnerStockItem[]) => Promise<void>;
  onUpdateEquipment?: (item: OrnerStockItem) => Promise<void>;
  onNavigateDimensioning: () => void;
}

interface BrandGroupEditorProps {
  title: string;
  subtitle: string;
  presets: string[];
  selected: string[];
  placeholder: string;
  className?: string;
  gridClassName?: string;
  getModelCount: (brand: string) => number;
  onInspectBrand: (brand: string) => void;
  onUpdate: (next: string[]) => void;
}

function BrandGroupEditor({
  title,
  subtitle,
  presets,
  selected,
  placeholder,
  className = '',
  gridClassName = 'grid-cols-2 sm:grid-cols-3',
  getModelCount,
  onInspectBrand,
  onUpdate,
}: BrandGroupEditorProps) {
  const [customValue, setCustomValue] = useState('');

  const allBrands = Array.from(new Set([...presets, ...selected]));

  const toggleBrand = (brand: string) => {
    const exists = selected.some((b) => b.toLowerCase() === brand.toLowerCase());
    if (exists) {
      onUpdate(selected.filter((b) => b.toLowerCase() !== brand.toLowerCase()));
    } else {
      onUpdate([...selected, brand]);
    }
  };

  const handleAddCustom = () => {
    const trimmed = customValue.trim();
    if (!trimmed) return;
    if (!selected.some((b) => b.toLowerCase() === trimmed.toLowerCase())) {
      onUpdate([...selected, trimmed]);
    }
    setCustomValue('');
  };

  return (
    <section
      className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col ${className}`}
    >
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {title}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {subtitle}
          </p>
        </div>
        <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
          {selected.length} selecionadas
        </span>
      </div>

      <div className="p-5 space-y-4 flex-1 flex flex-col justify-between">
        <div className={`grid ${gridClassName} gap-2`}>
          {allBrands.map((brand) => {
            const active = selected.some((b) => b.toLowerCase() === brand.toLowerCase());
            const count = getModelCount(brand);
            return (
              <div
                key={brand}
                className={`rounded-md border transition-colors flex items-stretch overflow-hidden ${
                  active
                    ? 'border-orange-600 dark:border-orange-500 bg-orange-50/70 dark:bg-orange-950/40'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleBrand(brand)}
                  title={active ? `Desmarcar ${brand}` : `Habilitar ${brand}`}
                  className="flex-1 min-w-0 px-2.5 py-2 text-left flex items-center justify-between gap-1.5"
                >
                  <span className="min-w-0">
                    <span
                      className={`block text-xs font-medium truncate ${
                        active
                          ? 'text-slate-900 dark:text-slate-100'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {brand}
                    </span>
                    <span className="block text-[11px] tabular-nums text-slate-500 dark:text-slate-400 truncate">
                      {count === 0
                        ? '0 modelos'
                        : count === 1
                          ? '1 modelo'
                          : `${count} modelos`}
                    </span>
                  </span>
                  {active && (
                    <Check className="w-3.5 h-3.5 text-orange-700 dark:text-orange-400 shrink-0" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onInspectBrand(brand)}
                  aria-label={`Ver modelos cadastrados de ${brand}`}
                  title={`Ver modelos cadastrados de ${brand}`}
                  className={`px-2 border-l transition-colors flex items-center justify-center shrink-0 ${
                    active
                      ? 'border-orange-200/80 dark:border-orange-900/60 text-orange-700 dark:text-orange-400 hover:bg-orange-100/80 dark:hover:bg-orange-950/70'
                      : 'border-slate-200 dark:border-slate-800 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex gap-2">
          <input
            type="text"
            value={customValue}
            onChange={(e) => setCustomValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddCustom();
              }
            }}
            placeholder={placeholder}
            className="flex-1 h-9 px-3 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-orange-600"
          />
          <button
            type="button"
            onClick={handleAddCustom}
            disabled={!customValue.trim()}
            className="inline-flex items-center gap-1 px-3 h-9 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-200/70 dark:hover:bg-slate-700 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Adicionar
          </button>
        </div>
      </div>
    </section>
  );
}

export function BrandCatalogView({
  preferences,
  modulesCatalog,
  invertersCatalog,
  batteriesCatalog,
  suppliers = [],
  datasheetAnalyzeEndpoint = '/api/solar-module/analyze-datasheet',
  syncing,
  syncError,
  syncSources,
  lastSyncRun = null,
  syncHistory = [],
  onDismissLastSync,
  onChangePreferences,
  onSyncNow,
  onAddEquipments,
  onUpdateEquipment,
  onNavigateDimensioning,
}: BrandCatalogViewProps) {
  const [draft, setDraft] = useState<BrandCatalogPreferences>(() => ({
    ...preferences,
    batteryBrands:
      preferences.batteryBrands ?? DEFAULT_BRAND_PREFERENCES.batteryBrands ?? [],
  }));
  const draftBatteryBrands = useMemo(
    () => draft.batteryBrands ?? DEFAULT_BRAND_PREFERENCES.batteryBrands ?? [],
    [draft.batteryBrands],
  );
  const [dirty, setDirty] = useState(false);
  const [catalogTab, setCatalogTab] = useState<
    'modulos' | 'string' | 'micro' | 'hibrido' | 'baterias' | 'historico'
  >('modulos');
  const [userSelectedCatalogTab, setUserSelectedCatalogTab] = useState(false);
  const [detailsModalEntry, setDetailsModalEntry] =
    useState<CatalogSyncHistoryEntry | null>(null);
  const [showSyncScopeModal, setShowSyncScopeModal] = useState(false);
  const catalogSectionRef = useRef<HTMLElement>(null);

  const handleSelectCatalogTab = (
    tab: 'modulos' | 'string' | 'micro' | 'hibrido' | 'baterias' | 'historico',
  ) => {
    setCatalogTab(tab);
    setUserSelectedCatalogTab(true);
  };

  const handleOpenHistoryTab = () => {
    handleSelectCatalogTab('historico');
    catalogSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Importação e atualização de equipamentos por datasheet
  const datasheetInputRef = useRef<HTMLInputElement>(null);
  const rowDatasheetInputRef = useRef<HTMLInputElement>(null);
  const pendingRowTargetRef = useRef<{
    item: OrnerStockItem;
    equipmentType: DatasheetEquipmentType;
  } | null>(null);
  const [readingDatasheet, setReadingDatasheet] = useState(false);
  const [readingRowId, setReadingRowId] = useState<string | null>(null);
  const [updatingTargetItem, setUpdatingTargetItem] = useState<OrnerStockItem | null>(null);
  const [datasheetError, setDatasheetError] = useState<string | null>(null);
  const [scopeDatasheetError, setScopeDatasheetError] = useState<string | null>(null);
  const [pendingDatasheet, setPendingDatasheet] =
    useState<PendingModuleDatasheet | null>(null);
  const [importEquipmentType, setImportEquipmentType] =
    useState<DatasheetEquipmentType>('modulo');
  const [importBrand, setImportBrand] = useState('');
  const [importBrandMatched, setImportBrandMatched] = useState(false);
  const [importDistributor, setImportDistributor] = useState('');
  const [importSupplierId, setImportSupplierId] = useState<string | undefined>(undefined);
  const [importSupplierMatched, setImportSupplierMatched] = useState(false);
  const [importModels, setImportModels] = useState<ExtractedDatasheetModel[]>([]);
  const [importWarning, setImportWarning] = useState<string | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [savingImportedModels, setSavingImportedModels] = useState(false);
  const [previewDatasheet, setPreviewDatasheet] =
    useState<DatasheetPreviewItem | null>(null);
  const canPersistCatalog = Boolean(onUpdateEquipment || onAddEquipments);
  const [inspectSelection, setInspectSelection] = useState<{
    name: string;
    scope: BrandInspectScope;
  } | null>(null);

  const matchesDistributor = (item: OrnerStockItem, distributorName: string): boolean => {
    const normDist = normalizeBrandName(distributorName);
    if (!normDist) return false;
    const byList = (item.distributors ?? []).some((d) => {
      const n = normalizeBrandName(d);
      return Boolean(n) && (n === normDist || n.includes(normDist) || normDist.includes(n));
    });
    if (byList) return true;
    if (item.supplier_id) {
      const sup = suppliers.find((s) => s.id === item.supplier_id);
      if (sup) {
        const n = normalizeBrandName(sup.name);
        if (n && (n === normDist || n.includes(normDist) || normDist.includes(n))) {
          return true;
        }
      }
    }
    return false;
  };

  const getItemsForEntity = (name: string, scope: BrandInspectScope) => {
    if (scope === 'distribuidor') {
      const mods = modulesCatalog.filter((m) => matchesDistributor(m, name));
      const invs = invertersCatalog.filter((i) => matchesDistributor(i, name));
      const bats = batteriesCatalog.filter((b) => matchesDistributor(b, name));
      return {
        modules: mods,
        stringInverters: invs.filter(
          (i) => i.inverter_type !== 'Microinversor' && i.inverter_type !== 'Híbrido',
        ),
        microInverters: invs.filter((i) => i.inverter_type === 'Microinversor'),
        hybridInverters: invs.filter((i) => i.inverter_type === 'Híbrido'),
        batteries: bats,
      };
    }

    if (scope === 'modulos') {
      return {
        modules: modulesCatalog.filter((m) => matchesBrandList(m.brand, [name])),
        stringInverters: [] as OrnerStockItem[],
        microInverters: [] as OrnerStockItem[],
        hybridInverters: [] as OrnerStockItem[],
        batteries: [] as OrnerStockItem[],
      };
    }

    if (scope === 'baterias') {
      return {
        modules: [] as OrnerStockItem[],
        stringInverters: [] as OrnerStockItem[],
        microInverters: [] as OrnerStockItem[],
        hybridInverters: [] as OrnerStockItem[],
        batteries: batteriesCatalog.filter((b) => matchesBrandList(b.brand, [name])),
      };
    }

    const brandInverters = invertersCatalog.filter((i) =>
      matchesBrandList(i.brand, [name]),
    );
    return {
      modules: [] as OrnerStockItem[],
      stringInverters: brandInverters.filter(
        (i) => i.inverter_type !== 'Microinversor' && i.inverter_type !== 'Híbrido',
      ),
      microInverters: brandInverters.filter((i) => i.inverter_type === 'Microinversor'),
      hybridInverters: brandInverters.filter((i) => i.inverter_type === 'Híbrido'),
      batteries: [] as OrnerStockItem[],
    };
  };

  const inspectTarget: BrandInspectTarget | null = useMemo(() => {
    if (!inspectSelection) return null;
    const { name, scope } = inspectSelection;
    const items = getItemsForEntity(name, scope);
    const selectedList =
      scope === 'modulos'
        ? draft.moduleBrands
        : scope === 'string'
          ? draft.stringInverterBrands
          : scope === 'micro'
            ? draft.microInverterBrands
            : scope === 'baterias'
              ? draftBatteryBrands
              : draft.distributors;
    const isSelected = selectedList.some((b) => b.toLowerCase() === name.toLowerCase());
    return {
      name,
      scope,
      isSelected,
      ...items,
    };
  }, [
    inspectSelection,
    modulesCatalog,
    invertersCatalog,
    batteriesCatalog,
    suppliers,
    draft,
    draftBatteryBrands,
  ]);

  const toggleBrandInScope = (name: string, scope: BrandInspectScope) => {
    const toggleList = (list: string[]) =>
      list.some((b) => b.toLowerCase() === name.toLowerCase())
        ? list.filter((b) => b.toLowerCase() !== name.toLowerCase())
        : [...list, name];

    if (scope === 'modulos') {
      updateDraft({ moduleBrands: toggleList(draft.moduleBrands) });
    } else if (scope === 'string') {
      const next = toggleList(draft.stringInverterBrands);
      updateDraft({ stringInverterBrands: next, hybridInverterBrands: next });
    } else if (scope === 'micro') {
      updateDraft({ microInverterBrands: toggleList(draft.microInverterBrands) });
    } else if (scope === 'baterias') {
      updateDraft({ batteryBrands: toggleList(draftBatteryBrands) });
    } else {
      updateDraft({ distributors: toggleList(draft.distributors) });
    }
  };

  const batteryBrandPresets = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of [
      ...BR_BATTERY_BRANDS,
      ...batteriesCatalog.map((b) => b.brand),
    ]) {
      const trimmed = (raw ?? '').trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(trimmed);
      }
    }
    return list;
  }, [batteriesCatalog]);

  const registeredModuleBrands = useMemo(() => {
    const set = new Set<string>();
    for (const m of modulesCatalog) {
      if (m.brand?.trim()) set.add(m.brand.trim());
    }
    for (const b of draft.moduleBrands) {
      if (b?.trim()) set.add(b.trim());
    }
    for (const b of BR_MODULE_BRANDS) {
      if (b?.trim()) set.add(b.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [modulesCatalog, draft.moduleBrands]);

  const registeredInverterBrands = useMemo(() => {
    const set = new Set<string>();
    for (const inv of invertersCatalog) {
      if (inv.brand?.trim()) set.add(inv.brand.trim());
    }
    for (const b of [
      ...draft.stringInverterBrands,
      ...draft.microInverterBrands,
      ...draft.hybridInverterBrands,
      ...BR_STRING_INVERTER_BRANDS,
      ...BR_MICRO_INVERTER_BRANDS,
    ]) {
      if (b?.trim()) set.add(b.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [
    invertersCatalog,
    draft.stringInverterBrands,
    draft.microInverterBrands,
    draft.hybridInverterBrands,
  ]);

  const registeredBatteryBrands = useMemo(() => {
    const set = new Set<string>();
    for (const bat of batteriesCatalog) {
      if (bat.brand?.trim()) set.add(bat.brand.trim());
    }
    for (const b of [...draftBatteryBrands, ...BR_BATTERY_BRANDS]) {
      if (b?.trim()) set.add(b.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [batteriesCatalog, draftBatteryBrands]);

  const registeredEquipmentBrands = useMemo(
    () =>
      importEquipmentType === 'modulo'
        ? registeredModuleBrands
        : importEquipmentType === 'bateria'
          ? registeredBatteryBrands
          : registeredInverterBrands,
    [
      importEquipmentType,
      registeredModuleBrands,
      registeredBatteryBrands,
      registeredInverterBrands,
    ],
  );

  const existingDistributorNames = useMemo(() => {
    const set = new Set<string>();
    for (const sup of suppliers) {
      if (sup.name?.trim()) set.add(sup.name.trim());
    }
    for (const item of [...modulesCatalog, ...invertersCatalog, ...batteriesCatalog]) {
      for (const dist of item.distributors ?? []) {
        if (dist?.trim() && dist !== 'Cadastro manual') set.add(dist.trim());
      }
    }
    for (const d of BR_SOLAR_DISTRIBUTORS) {
      if (d?.trim()) set.add(d.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [suppliers, modulesCatalog, invertersCatalog, batteriesCatalog]);

  const updateDraft = (patch: Partial<BrandCatalogPreferences>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  };

  const handleConfirmSyncWithScope = async (options: CatalogSyncRequestOptions) => {
    setShowSyncScopeModal(false);
    if (dirty && options.scope !== 'specific') {
      await onChangePreferences(draft);
      setDirty(false);
    }
    await onSyncNow(draft, options);
  };

  const handleSaveOnly = async () => {
    await onChangePreferences(draft);
    setDirty(false);
  };

  const selectedScopeCounts = useMemo(
    () => ({
      modules: draft.moduleBrands.length,
      inverters: draft.stringInverterBrands.length,
      micros: draft.microInverterBrands.length,
      batteries: draftBatteryBrands.length,
      distributors: draft.distributors.length,
    }),
    [draft, draftBatteryBrands],
  );

  const allScopeCounts = useMemo(() => {
    const countUnique = (a: string[], b: string[]) =>
      new Set([...a, ...b].map((s) => s.trim().toLowerCase()).filter(Boolean)).size;
    return {
      modules: countUnique(BR_MODULE_BRANDS, draft.moduleBrands),
      inverters: countUnique(BR_STRING_INVERTER_BRANDS, draft.stringInverterBrands),
      micros: countUnique(BR_MICRO_INVERTER_BRANDS, draft.microInverterBrands),
      batteries: countUnique(batteryBrandPresets, draftBatteryBrands),
      distributors: countUnique(BR_SOLAR_DISTRIBUTORS, draft.distributors),
    };
  }, [draft, batteryBrandPresets, draftBatteryBrands]);

  const resetDatasheetImport = () => {
    setPendingDatasheet(null);
    setUpdatingTargetItem(null);
    setImportEquipmentType('modulo');
    setImportBrand('');
    setImportBrandMatched(false);
    setImportDistributor('');
    setImportSupplierId(undefined);
    setImportSupplierMatched(false);
    setImportModels([]);
    setImportWarning(null);
    setShowImportModal(false);
  };

  const handleDatasheetFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const rawMime = (file.type || '').toLowerCase();
    const inferredMime =
      rawMime === 'image/jpg'
        ? 'image/jpeg'
        : rawMime ||
          (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : '');

    if (!ACCEPTED_DATASHEET_MIME_TYPES.has(inferredMime)) {
      setDatasheetError(
        'Formato não suportado. Envie o datasheet em PDF, JPG, PNG ou WEBP.',
      );
      return;
    }

    if (file.size > MAX_DATASHEET_READ_BYTES) {
      setDatasheetError('Arquivo excede o limite de 10 MB para leitura do datasheet.');
      return;
    }

    setDatasheetError(null);
    setReadingDatasheet(true);
    setImportEquipmentType('modulo');
    setImportWarning(null);

    try {
      const dataUrl = await readFileAsDataUrl(file);
      const canEmbed = file.size <= MAX_DATASHEET_EMBED_BYTES;
      const attached: PendingModuleDatasheet = {
        name: file.name,
        mimeType: inferredMime,
        sizeBytes: file.size,
        dataUrl: canEmbed ? dataUrl : undefined,
      };
      setPendingDatasheet(attached);

      const response = await fetch(datasheetAnalyzeEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: inferredMime,
          base64Data: dataUrl,
        }),
      });

      const contentType = response.headers.get('content-type') ?? '';
      let payload: Record<string, unknown> | null = null;
      if (contentType.includes('application/json')) {
        try {
          payload = (await response.json()) as Record<string, unknown>;
        } catch {
          payload = null;
        }
      }

      if (!response.ok || !payload) {
        const errMsg =
          typeof payload?.error === 'string' && payload.error.trim().length > 0
            ? payload.error
            : 'Datasheet anexado, mas não foi possível extrair os dados automaticamente. Preencha os dados abaixo para cadastrar.';
        setImportEquipmentType('modulo');
        setImportBrand('');
        setImportBrandMatched(false);
        setImportDistributor('');
        setImportSupplierId(undefined);
        setImportSupplierMatched(false);
        setImportModels([
          {
            key: `ds-manual-${Date.now()}`,
            model: '',
            power_wp: 585,
            technology: 'N-Type TOPCon',
            efficiency: 22.5,
            temp_coeff_pmax: -0.29,
            degradation_annual_pct: 0.4,
            area_m2: 2.58,
            weight_kg: 32,
            warranty_product_years: 15,
            warranty_performance_years: 30,
            selected: true,
            alreadyExists: false,
          },
        ]);
        setImportWarning(errMsg);
        setShowImportModal(true);
        return;
      }

      const parsed = parseDatasheetPayload(
        payload,
        registeredModuleBrands,
        suppliers,
        existingDistributorNames,
        modulesCatalog,
      );

      setImportEquipmentType('modulo');
      setImportBrand(parsed.brand);
      setImportBrandMatched(parsed.brandMatched);
      setImportDistributor(parsed.distributor);
      setImportSupplierId(parsed.supplierId);
      setImportSupplierMatched(parsed.supplierMatched);
      setImportModels(parsed.models);
      setImportWarning(
        canEmbed
          ? null
          : 'Arquivo acima de 2,2 MB: os dados técnicos serão salvos no banco com a referência do datasheet.',
      );
      setShowImportModal(true);
    } catch {
      setDatasheetError(
        'Não foi possível ler o datasheet selecionado agora. Tente novamente em instantes.',
      );
    } finally {
      setReadingDatasheet(false);
    }
  };

  const handleAnalyzeEquipmentDatasheetFromModal = async ({
    file,
    category,
    modelHint,
  }: {
    file: File;
    category: CatalogSyncSpecificCategory;
    modelHint: string;
  }) => {
    const rawMime = (file.type || '').toLowerCase();
    const inferredMime =
      rawMime === 'image/jpg'
        ? 'image/jpeg'
        : rawMime ||
          (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : '');

    if (!ACCEPTED_DATASHEET_MIME_TYPES.has(inferredMime)) {
      setScopeDatasheetError(
        'Formato não suportado. Envie o datasheet em PDF, JPG, PNG ou WEBP.',
      );
      return;
    }

    if (file.size > MAX_DATASHEET_READ_BYTES) {
      setScopeDatasheetError(
        'Arquivo excede o limite de 10 MB para leitura automática do datasheet.',
      );
      return;
    }

    setScopeDatasheetError(null);
    setDatasheetError(null);
    setReadingDatasheet(true);
    setImportWarning(null);

    try {
      const dataUrl = await readFileAsDataUrl(file);
      const canEmbed = file.size <= MAX_DATASHEET_EMBED_BYTES;
      const attached: PendingModuleDatasheet = {
        name: file.name,
        mimeType: inferredMime,
        sizeBytes: file.size,
        dataUrl: canEmbed ? dataUrl : undefined,
      };
      setPendingDatasheet(attached);

      const response = await fetch('/api/solar-equipment/analyze-datasheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: inferredMime,
          base64Data: dataUrl,
          categoryHint: category,
          modelHint,
        }),
      });

      const contentType = response.headers.get('content-type') ?? '';
      let payload: Record<string, unknown> | null = null;
      if (contentType.includes('application/json')) {
        try {
          payload = (await response.json()) as Record<string, unknown>;
        } catch {
          payload = null;
        }
      }

      if (!response.ok || !payload) {
        const errMsg =
          typeof payload?.error === 'string' && payload.error.trim().length > 0
            ? payload.error
            : 'Não foi possível extrair os modelos deste datasheet. Verifique o arquivo ou tente novamente.';
        setScopeDatasheetError(errMsg);
        return;
      }

      const rawDetected = String(payload.equipmentType ?? '').toLowerCase();
      const detectedType: DatasheetEquipmentType =
        rawDetected === 'string' ||
        rawDetected === 'micro' ||
        rawDetected === 'hibrido' ||
        rawDetected === 'bateria'
          ? rawDetected
          : category !== 'auto'
            ? category
            : 'modulo';

      const brandsForType =
        detectedType === 'modulo'
          ? registeredModuleBrands
          : detectedType === 'bateria'
            ? registeredBatteryBrands
            : registeredInverterBrands;

      const parsed = parseEquipmentDatasheetPayload(
        { ...payload, equipmentType: detectedType },
        brandsForType,
        suppliers,
        existingDistributorNames,
        modulesCatalog,
        invertersCatalog,
        modelHint,
        batteriesCatalog,
      );

      setUpdatingTargetItem(null);
      setImportEquipmentType(parsed.equipmentType);
      setImportBrand(parsed.brand);
      setImportBrandMatched(parsed.brandMatched);
      setImportDistributor(parsed.distributor);
      setImportSupplierId(parsed.supplierId);
      setImportSupplierMatched(parsed.supplierMatched);
      setImportModels(parsed.models);
      setImportWarning(
        canEmbed
          ? null
          : 'Arquivo acima de 2,2 MB: os dados técnicos serão salvos no banco com a referência do datasheet.',
      );
      setShowSyncScopeModal(false);
      setShowImportModal(true);
    } catch {
      setScopeDatasheetError(
        'Não foi possível ler o datasheet selecionado agora. Tente novamente em instantes.',
      );
    } finally {
      setReadingDatasheet(false);
    }
  };

  const handleTriggerRowDatasheetUpdate = (
    item: OrnerStockItem,
    equipmentType: DatasheetEquipmentType,
  ) => {
    pendingRowTargetRef.current = { item, equipmentType };
    rowDatasheetInputRef.current?.click();
  };

  const handleRowDatasheetFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const targetCtx = pendingRowTargetRef.current;
    pendingRowTargetRef.current = null;
    if (!file || !targetCtx) return;

    const { item: targetItem, equipmentType } = targetCtx;
    const rawMime = (file.type || '').toLowerCase();
    const inferredMime =
      rawMime === 'image/jpg'
        ? 'image/jpeg'
        : rawMime ||
          (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : '');

    if (!ACCEPTED_DATASHEET_MIME_TYPES.has(inferredMime)) {
      setDatasheetError(
        'Formato não suportado. Envie o datasheet em PDF, JPG, PNG ou WEBP.',
      );
      return;
    }

    if (file.size > MAX_DATASHEET_READ_BYTES) {
      setDatasheetError(
        'Arquivo excede o limite de 10 MB para leitura automática do datasheet.',
      );
      return;
    }

    setDatasheetError(null);
    setReadingDatasheet(true);
    setReadingRowId(targetItem.id);
    setImportWarning(null);

    try {
      const dataUrl = await readFileAsDataUrl(file);
      const canEmbed = file.size <= MAX_DATASHEET_EMBED_BYTES;
      const attached: PendingModuleDatasheet = {
        name: file.name,
        mimeType: inferredMime,
        sizeBytes: file.size,
        dataUrl: canEmbed ? dataUrl : undefined,
      };
      setPendingDatasheet(attached);

      const powerHint =
        equipmentType === 'modulo'
          ? targetItem.power_wp
            ? `${targetItem.power_wp}W`
            : ''
          : equipmentType === 'bateria'
            ? targetItem.capacity_kwh
              ? `${targetItem.capacity_kwh}kWh`
              : ''
            : targetItem.nominal_power_kw
              ? `${targetItem.nominal_power_kw}kW`
              : '';
      const modelHint = `${targetItem.brand} ${targetItem.model} ${powerHint}`.trim();

      const response = await fetch('/api/solar-equipment/analyze-datasheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: inferredMime,
          base64Data: dataUrl,
          categoryHint: equipmentType,
          modelHint,
        }),
      });

      const contentType = response.headers.get('content-type') ?? '';
      let payload: Record<string, unknown> | null = null;
      if (contentType.includes('application/json')) {
        try {
          payload = (await response.json()) as Record<string, unknown>;
        } catch {
          payload = null;
        }
      }

      if (!response.ok || !payload) {
        const errMsg =
          typeof payload?.error === 'string' && payload.error.trim().length > 0
            ? payload.error
            : 'Não foi possível ler os dados deste datasheet. Verifique o arquivo ou tente novamente.';
        setDatasheetError(errMsg);
        return;
      }

      const brandsForType =
        equipmentType === 'modulo'
          ? registeredModuleBrands
          : equipmentType === 'bateria'
            ? registeredBatteryBrands
            : registeredInverterBrands;

      const parsed = parseEquipmentDatasheetPayload(
        { ...payload, equipmentType },
        brandsForType,
        suppliers,
        existingDistributorNames,
        modulesCatalog,
        invertersCatalog,
        modelHint,
        batteriesCatalog,
      );

      const matchedVariants = selectBestMatchingVariantForTarget(
        parsed.models,
        targetItem,
        equipmentType,
      );

      const existingDistFallback =
        (targetItem.distributors ?? []).find((d) => d && d !== 'Cadastro manual') ?? '';

      setUpdatingTargetItem(targetItem);
      setImportEquipmentType(equipmentType);
      setImportBrand(parsed.brand || targetItem.brand);
      setImportBrandMatched(parsed.brandMatched || Boolean(targetItem.brand));
      setImportDistributor(parsed.distributor || existingDistFallback);
      setImportSupplierId(parsed.supplierId ?? targetItem.supplier_id);
      setImportSupplierMatched(parsed.supplierMatched);
      setImportModels(matchedVariants);
      setImportWarning(
        canEmbed
          ? null
          : 'Arquivo acima de 2,2 MB: os dados técnicos serão atualizados no banco com a referência do datasheet.',
      );
      setShowImportModal(true);
    } catch {
      setDatasheetError(
        'Não foi possível ler o datasheet selecionado agora. Tente novamente em instantes.',
      );
    } finally {
      setReadingDatasheet(false);
      setReadingRowId(null);
    }
  };

  const handleSaveImportedModels = async () => {
    if (!canPersistCatalog) return;
    if (!importBrand.trim()) return;
    const isModule = importEquipmentType === 'modulo';
    const isBattery = importEquipmentType === 'bateria';
    const nextTabForType = isModule
      ? 'modulos'
      : isBattery
        ? 'baterias'
        : importEquipmentType;

    if (updatingTargetItem) {
      const chosenVariant =
        importModels.find((m) => m.selected) ?? importModels[0];
      if (!chosenVariant) return;

      setSavingImportedModels(true);
      try {
        const updatedItem = buildUpdatedStockItemFromDatasheet({
          targetItem: updatingTargetItem,
          equipmentType: importEquipmentType,
          variant: chosenVariant,
          brandInput: importBrand,
          distributorInput: importDistributor,
          supplierId: importSupplierId,
          registeredBrands: registeredEquipmentBrands,
          suppliers,
          existingDistributors: existingDistributorNames,
          datasheet: pendingDatasheet,
        });

        if (onUpdateEquipment) {
          await onUpdateEquipment(updatedItem);
        } else if (onAddEquipments) {
          await onAddEquipments([updatedItem]);
        }
        setCatalogTab(nextTabForType);
        resetDatasheetImport();
      } finally {
        setSavingImportedModels(false);
      }
      return;
    }

    if (!onAddEquipments) return;
    const selectedModels = importModels.filter((m) =>
      isModule
        ? m.selected &&
          !findExistingDuplicateModule(importBrand, m.model, m.power_wp, modulesCatalog)
        : isBattery
          ? m.selected &&
            !findExistingDuplicateBattery(
              importBrand,
              m.model,
              m.capacity_kwh ?? 0,
              batteriesCatalog,
            )
          : m.selected &&
            !findExistingDuplicateInverter(
              importBrand,
              m.model,
              m.nominal_power_kw ?? 0,
              invertersCatalog,
            ),
    );
    if (selectedModels.length === 0) return;

    setSavingImportedModels(true);
    try {
      const items = buildStockItemsFromEquipmentDatasheet({
        equipmentType: importEquipmentType,
        selectedModels,
        brandInput: importBrand,
        distributorInput: importDistributor,
        supplierId: importSupplierId,
        registeredBrands: registeredEquipmentBrands,
        suppliers,
        existingDistributors: existingDistributorNames,
        datasheet: pendingDatasheet,
      });

      await onAddEquipments(items);
      setCatalogTab(nextTabForType);
      resetDatasheetImport();
    } finally {
      setSavingImportedModels(false);
    }
  };

  const activeModules = modulesCatalog.filter(
    (m) => m.catalog_source === 'custom' || matchesBrandList(m.brand, draft.moduleBrands),
  );
  const activeStringInverters = invertersCatalog.filter(
    (inv) =>
      inv.inverter_type !== 'Microinversor' &&
      inv.inverter_type !== 'Híbrido' &&
      (inv.catalog_source === 'custom' ||
        matchesBrandList(inv.brand, draft.stringInverterBrands)),
  );
  const activeMicroInverters = invertersCatalog.filter(
    (inv) =>
      inv.inverter_type === 'Microinversor' &&
      (inv.catalog_source === 'custom' ||
        matchesBrandList(inv.brand, draft.microInverterBrands)),
  );
  const activeHybridInverters = invertersCatalog.filter(
    (inv) =>
      inv.inverter_type === 'Híbrido' &&
      (inv.catalog_source === 'custom' ||
        matchesBrandList(inv.brand, draft.stringInverterBrands)),
  );
  const activeBatteries = batteriesCatalog.filter(
    (bat) =>
      bat.catalog_source === 'custom' ||
      matchesBrandList(bat.brand, draftBatteryBrands),
  );

  const formattedLastSync = preferences.lastSyncedAt
    ? new Date(preferences.lastSyncedAt).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <div className="space-y-6">
      {/* Cabeçalho e controle de atualização automática */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Marcas homologadas e catálogo de fornecedores no Brasil
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Defina as marcas de módulos, inversores string, microinversores, inversores
              híbridos e baterias com que sua integradora trabalha. Ao acessar o sistema, os
              modelos e fichas técnicas (eficiência, coeficiente térmico e MPPTs) são
              atualizados automaticamente para compor o orçamento e os gráficos de rendimento.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {dirty && (
              <button
                type="button"
                onClick={() => void handleSaveOnly()}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap"
              >
                Salvar preferências
              </button>
            )}
            <button
              type="button"
              disabled={syncing}
              onClick={() => {
                setScopeDatasheetError(null);
                setShowSyncScopeModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
            >
              {syncing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              {syncing
                ? 'Buscando modelos e datasheets...'
                : dirty
                  ? 'Salvar marcas e atualizar catálogo'
                  : 'Atualizar catálogo agora'}
            </button>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs">
          <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.autoSyncOnLoad}
              onChange={(e) => updateDraft({ autoSyncOnLoad: e.target.checked })}
              className="rounded border-slate-300 dark:border-slate-600 text-orange-700 focus:ring-orange-600"
            />
            Atualizar modelos e especificações automaticamente sempre que o módulo for acessado
          </label>

          <span className="tabular-nums text-slate-500 dark:text-slate-400">
            {formattedLastSync
              ? `Última atualização: ${formattedLastSync}`
              : 'Catálogo base local carregado'}
          </span>
        </div>

        {syncError && (
          <div
            role="alert"
            className="mt-4 p-3 rounded-md border border-amber-300 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/40 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200"
          >
            <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <span>{syncError}</span>
          </div>
        )}

        {lastSyncRun && !syncError && (
          <div
            role="status"
            className="mt-4 p-3.5 rounded-md border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/75 dark:bg-emerald-950/35 flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-medium text-emerald-950 dark:text-emerald-100">
                  {lastSyncRun.addedCount > 0 && lastSyncRun.updatedCount > 0 ? (
                    <>
                      Atualização concluída e salva no banco de dados:{' '}
                      <strong className="tabular-nums">
                        {lastSyncRun.addedCount}{' '}
                        {lastSyncRun.addedCount === 1
                          ? 'novo registro adicionado'
                          : 'novos registros adicionados'}
                      </strong>{' '}
                      e{' '}
                      <strong className="tabular-nums">
                        {lastSyncRun.updatedCount}{' '}
                        {lastSyncRun.updatedCount === 1
                          ? 'modelo atualizado'
                          : 'modelos atualizados'}
                      </strong>
                      .
                    </>
                  ) : lastSyncRun.addedCount > 0 ? (
                    <>
                      Atualização concluída e salva no banco de dados:{' '}
                      <strong className="tabular-nums">
                        {lastSyncRun.addedCount}{' '}
                        {lastSyncRun.addedCount === 1
                          ? 'novo registro adicionado'
                          : 'novos registros adicionados'}
                      </strong>{' '}
                      ao catálogo.
                    </>
                  ) : lastSyncRun.updatedCount > 0 ? (
                    <>
                      Atualização concluída e salva no banco de dados: nenhum registro novo;{' '}
                      <strong className="tabular-nums">
                        {lastSyncRun.updatedCount}{' '}
                        {lastSyncRun.updatedCount === 1
                          ? 'modelo existente foi atualizado'
                          : 'modelos existentes foram atualizados'}
                      </strong>
                      .
                    </>
                  ) : (
                    <>
                      Atualização concluída: nenhum registro novo ou alterado foi retornado
                      nesta consulta.
                    </>
                  )}
                </p>
                <p className="text-[11px] tabular-nums text-emerald-800/80 dark:text-emerald-300/80 mt-0.5">
                  Escopo:{' '}
                  <strong>
                    {lastSyncRun.scope === 'all'
                      ? 'Todas as marcas'
                      : lastSyncRun.scope === 'specific'
                        ? `Modelo "${lastSyncRun.specificQuery || 'Busca específica'}"`
                        : 'Marcas selecionadas'}
                  </strong>{' '}
                  · Placas: {lastSyncRun.modulesCount} · String:{' '}
                  {lastSyncRun.stringInvertersCount} · Micro:{' '}
                  {lastSyncRun.microInvertersCount} · Híbridos:{' '}
                  {lastSyncRun.hybridInvertersCount}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setDetailsModalEntry(lastSyncRun)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 dark:text-emerald-100 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 rounded-md transition-colors whitespace-nowrap"
              >
                <List className="w-3.5 h-3.5" />
                Ver detalhes da atualização
              </button>
              <button
                type="button"
                onClick={handleOpenHistoryTab}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 hover:text-emerald-950 dark:hover:text-emerald-100 transition-colors whitespace-nowrap"
              >
                <History className="w-3.5 h-3.5" />
                Ver histórico
              </button>
              {onDismissLastSync && (
                <button
                  type="button"
                  onClick={onDismissLastSync}
                  aria-label="Fechar resumo da atualização"
                  className="p-1 text-emerald-700/70 hover:text-emerald-950 dark:text-emerald-400/70 dark:hover:text-emerald-100 rounded transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {syncSources.length > 0 && (
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-600 dark:text-slate-300">
              Fontes consultadas:
            </span>
            {syncSources.slice(0, 5).map((src) => (
              <a
                key={src.uri}
                href={src.uri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-orange-700 dark:hover:text-orange-400 underline underline-offset-2 truncate max-w-[220px]"
              >
                <span className="truncate">{src.title}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            ))}
          </div>
        )}
      </section>

      {/* Grade de seleção de marcas e distribuidores */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <BrandGroupEditor
          title="1. Marcas de módulos fotovoltaicos (placas)"
          subtitle="Clique na marca para habilitar ou no ícone de olho para ver as placas cadastradas"
          presets={BR_MODULE_BRANDS}
          selected={draft.moduleBrands}
          placeholder="Outra marca de módulo (ex.: Osda, Seraphim)"
          getModelCount={(brand) => getItemsForEntity(brand, 'modulos').modules.length}
          onInspectBrand={(brand) => setInspectSelection({ name: brand, scope: 'modulos' })}
          onUpdate={(next) => updateDraft({ moduleBrands: next })}
        />

        <BrandGroupEditor
          title="2. Marcas de inversores (string e híbridos)"
          subtitle="Clique no ícone de olho em cada fabricante para consultar os inversores já cadastrados"
          presets={BR_STRING_INVERTER_BRANDS}
          selected={draft.stringInverterBrands}
          placeholder="Outra marca de inversor (ex.: Kehua, Hopewind, Livoltek)"
          getModelCount={(brand) => {
            const items = getItemsForEntity(brand, 'string');
            return items.stringInverters.length + items.hybridInverters.length;
          }}
          onInspectBrand={(brand) => setInspectSelection({ name: brand, scope: 'string' })}
          onUpdate={(next) =>
            updateDraft({ stringInverterBrands: next, hybridInverterBrands: next })
          }
        />

        <BrandGroupEditor
          title="3. Marcas de microinversores (MLPE)"
          subtitle="Clique no ícone de olho em cada fabricante para consultar os microinversores cadastrados"
          presets={BR_MICRO_INVERTER_BRANDS}
          selected={draft.microInverterBrands}
          placeholder="Outra marca de microinversor (ex.: NEP, Altenergy)"
          getModelCount={(brand) => getItemsForEntity(brand, 'micro').microInverters.length}
          onInspectBrand={(brand) => setInspectSelection({ name: brand, scope: 'micro' })}
          onUpdate={(next) => updateDraft({ microInverterBrands: next })}
        />

        <BrandGroupEditor
          title="4. Marcas de baterias (sistemas híbridos)"
          subtitle="Clique na marca para habilitar ou no ícone de olho para consultar as baterias cadastradas"
          presets={batteryBrandPresets}
          selected={draftBatteryBrands}
          placeholder="Outra marca de bateria (ex.: Freedom, Livoltek, Unico)"
          getModelCount={(brand) => getItemsForEntity(brand, 'baterias').batteries.length}
          onInspectBrand={(brand) => setInspectSelection({ name: brand, scope: 'baterias' })}
          onUpdate={(next) => updateDraft({ batteryBrands: next })}
        />

        <BrandGroupEditor
          title="5. Distribuidores e fornecedores no Brasil"
          subtitle="Clique no ícone de olho para ver inversores, microinversores, placas e baterias de cada fornecedor"
          presets={BR_SOLAR_DISTRIBUTORS}
          selected={draft.distributors}
          placeholder="Outro distribuidor (ex.: Renovigi, Genyx)"
          className="lg:col-span-2"
          gridClassName="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
          getModelCount={(dist) => {
            const items = getItemsForEntity(dist, 'distribuidor');
            return (
              items.stringInverters.length +
              items.microInverters.length +
              items.hybridInverters.length +
              items.modules.length +
              items.batteries.length
            );
          }}
          onInspectBrand={(dist) =>
            setInspectSelection({ name: dist, scope: 'distribuidor' })
          }
          onUpdate={(next) => updateDraft({ distributors: next })}
        />
      </div>

      {/* Catálogo sincronizado pronto para o orçamento com especificações técnicas */}
      <section
        ref={catalogSectionRef}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Equipamentos habilitados para o orçamento
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Eficiência, coeficiente térmico Pmax e rendimento do inversor alimentam
              diretamente o cálculo de geração e os gráficos
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex flex-wrap p-1 bg-slate-100 dark:bg-slate-800 rounded-md gap-0.5">
              <button
                type="button"
                onClick={() => handleSelectCatalogTab('modulos')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  catalogTab === 'modulos'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Placas ({activeModules.length})
              </button>
              <button
                type="button"
                onClick={() => handleSelectCatalogTab('string')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  catalogTab === 'string'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Inversores string ({activeStringInverters.length})
              </button>
              <button
                type="button"
                onClick={() => handleSelectCatalogTab('micro')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  catalogTab === 'micro'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Microinversores ({activeMicroInverters.length})
              </button>
              <button
                type="button"
                onClick={() => handleSelectCatalogTab('hibrido')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  catalogTab === 'hibrido'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Inversores híbridos ({activeHybridInverters.length})
              </button>
              <button
                type="button"
                onClick={() => handleSelectCatalogTab('baterias')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  catalogTab === 'baterias'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Baterias ({activeBatteries.length})
              </button>
              <button
                type="button"
                onClick={() => handleSelectCatalogTab('historico')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  catalogTab === 'historico'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                Histórico de atualizações ({syncHistory.length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {canPersistCatalog && (
                <input
                  ref={rowDatasheetInputRef}
                  type="file"
                  accept=".pdf,application/pdf,image/jpeg,image/png,image/webp"
                  onChange={handleRowDatasheetFileChange}
                  className="hidden"
                />
              )}
              {onAddEquipments && (
                <>
                  <input
                    ref={datasheetInputRef}
                    type="file"
                    accept=".pdf,image/jpeg,image/png,image/webp"
                    onChange={handleDatasheetFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={readingDatasheet}
                    onClick={() => datasheetInputRef.current?.click()}
                    className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-orange-700 dark:text-orange-400 bg-orange-50/70 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/60 hover:bg-orange-100/70 dark:hover:bg-orange-950/60 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
                  >
                    {readingDatasheet && !readingRowId ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileUp className="w-3.5 h-3.5" />
                    )}
                    {readingDatasheet && !readingRowId
                      ? 'Lendo datasheet...'
                      : 'Importar placas (datasheet)'}
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={onNavigateDimensioning}
                className="text-xs font-medium text-orange-700 dark:text-orange-400 hover:text-orange-800 dark:hover:text-orange-300 whitespace-nowrap"
              >
                Usar no orçamento
              </button>
            </div>
          </div>
        </div>

        {datasheetError && (
          <div
            role="alert"
            className="mx-5 mt-3 p-3 rounded-md border border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/30 flex items-start gap-2 text-xs text-red-900 dark:text-red-200"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{datasheetError}</span>
          </div>
        )}

        <div className="overflow-x-auto">
          {catalogTab === 'modulos' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-5">Marca e modelo</th>
                  <th className="py-2.5 px-3 text-right">Potência</th>
                  <th className="py-2.5 px-3 text-right">Eficiência</th>
                  <th className="py-2.5 px-3 text-right">Coef. Pmax</th>
                  <th className="py-2.5 px-3 text-right">Degrad./ano</th>
                  <th className="py-2.5 px-3">Distribuidores BR</th>
                  <th className="py-2.5 px-3 text-right">Custo ref.</th>
                  {canPersistCatalog && (
                    <th className="py-2.5 px-5 text-right whitespace-nowrap">Datasheet</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeModules.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canPersistCatalog ? 8 : 7}
                      className="py-8 px-5 text-center text-slate-500 dark:text-slate-400"
                    >
                      Nenhum módulo encontrado para as marcas selecionadas. Clique em{' '}
                      <strong>Atualizar catálogo agora</strong> para buscar modelos dos
                      distribuidores.
                    </td>
                  </tr>
                ) : (
                  activeModules.map((mod) => (
                    <tr
                      key={mod.id}
                      className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-3 px-5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {mod.brand} {mod.model}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span>
                            {mod.technology ?? 'Monocristalino'} · {mod.area_m2 ?? 2.58} m² ·{' '}
                            {mod.warranty_performance_years ?? 30}a perf.
                          </span>
                          {mod.datasheet_name &&
                            (() => {
                              const resolvedUrl = resolveModuleDatasheetUrl(
                                mod,
                                modulesCatalog,
                              );
                              return resolvedUrl ? (
                                <>
                                  <span>·</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPreviewDatasheet({
                                        title: `${mod.brand} ${mod.model}`,
                                        fileName: mod.datasheet_name ?? 'datasheet.pdf',
                                        mimeType: mod.datasheet_mime ?? 'application/pdf',
                                        dataUrl: resolvedUrl,
                                        sizeBytes: mod.datasheet_size_bytes,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:text-orange-700 dark:hover:text-orange-400 font-medium underline underline-offset-2"
                                    title={`Abrir datasheet: ${mod.datasheet_name}`}
                                  >
                                    <FileText className="w-3 h-3" />
                                    Datasheet
                                  </button>
                                </>
                              ) : (
                                <>
                                  <span>·</span>
                                  <span
                                    className="inline-flex items-center gap-1"
                                    title={`Datasheet registrado: ${mod.datasheet_name}`}
                                  >
                                    <FileText className="w-3 h-3" />
                                    {mod.datasheet_name}
                                  </span>
                                </>
                              );
                            })()}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-medium text-slate-900 dark:text-slate-100">
                        {mod.power_wp ?? 585} Wp
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {formatNumber(mod.efficiency ?? 22.4, 2)}%
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {formatNumber(mod.temp_coeff_pmax ?? -0.3, 2)}%/°C
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-600 dark:text-slate-400">
                        {formatNumber(mod.degradation_annual_pct ?? 0.4, 2)}%
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-400 max-w-[200px] truncate">
                        {mod.distributors && mod.distributors.length > 0
                          ? mod.distributors.join(', ')
                          : 'Estoque local'}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatBRL(mod.unit_cost, 0)}
                      </td>
                      {canPersistCatalog && (
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={readingDatasheet}
                            onClick={() => handleTriggerRowDatasheetUpdate(mod, 'modulo')}
                            title={`Atualizar "${mod.brand} ${mod.model}" a partir de um datasheet (PDF ou imagem)`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:border-orange-500 hover:text-orange-700 dark:hover:text-orange-400 disabled:opacity-50 rounded-md transition-colors"
                          >
                            {readingRowId === mod.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-600" />
                            ) : (
                              <FileUp className="w-3.5 h-3.5" />
                            )}
                            {readingRowId === mod.id ? 'Lendo...' : 'Atualizar'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {(catalogTab === 'string' || catalogTab === 'micro' || catalogTab === 'hibrido') && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-5">Marca e modelo</th>
                  <th className="py-2.5 px-3 text-right">Potência CA</th>
                  <th className="py-2.5 px-3 text-right">Eficiência</th>
                  <th className="py-2.5 px-3 text-right">
                    {catalogTab === 'micro' ? 'Entradas' : 'MPPTs'}
                  </th>
                  <th className="py-2.5 px-3">Rede / Tensão</th>
                  <th className="py-2.5 px-3">Distribuidores BR</th>
                  <th className="py-2.5 px-3 text-right">Custo ref.</th>
                  {canPersistCatalog && (
                    <th className="py-2.5 px-5 text-right whitespace-nowrap">Datasheet</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(catalogTab === 'string'
                  ? activeStringInverters
                  : catalogTab === 'micro'
                    ? activeMicroInverters
                    : activeHybridInverters
                ).length === 0 ? (
                  <tr>
                    <td
                      colSpan={canPersistCatalog ? 8 : 7}
                      className="py-8 px-5 text-center text-slate-500 dark:text-slate-400"
                    >
                      Nenhum equipamento encontrado para as marcas selecionadas. Clique em{' '}
                      <strong>Atualizar catálogo agora</strong> para buscar modelos dos
                      distribuidores.
                    </td>
                  </tr>
                ) : (
                  (catalogTab === 'string'
                    ? activeStringInverters
                    : catalogTab === 'micro'
                      ? activeMicroInverters
                      : activeHybridInverters
                  ).map((inv) => (
                    <tr
                      key={inv.id}
                      className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-3 px-5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {inv.brand} {inv.model}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span>
                            Máx. CC{' '}
                            {formatNumber(
                              inv.max_dc_power_kw ?? (inv.nominal_power_kw ?? 5) * 1.4,
                              2,
                            )}{' '}
                            kW · Garantia {inv.warranty_years ?? (catalogTab === 'hibrido' ? 5 : 10)}{' '}
                            anos
                          </span>
                          {inv.datasheet_name &&
                            (() => {
                              const resolvedUrl = resolveModuleDatasheetUrl(
                                inv,
                                invertersCatalog,
                              );
                              return resolvedUrl ? (
                                <>
                                  <span>·</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPreviewDatasheet({
                                        title: `${inv.brand} ${inv.model}`,
                                        fileName: inv.datasheet_name ?? 'datasheet.pdf',
                                        mimeType: inv.datasheet_mime ?? 'application/pdf',
                                        dataUrl: resolvedUrl,
                                        sizeBytes: inv.datasheet_size_bytes,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:text-orange-700 dark:hover:text-orange-400 font-medium underline underline-offset-2"
                                    title={`Abrir datasheet: ${inv.datasheet_name}`}
                                  >
                                    <FileText className="w-3 h-3" />
                                    Datasheet
                                  </button>
                                </>
                              ) : (
                                <>
                                  <span>·</span>
                                  <span
                                    className="inline-flex items-center gap-1"
                                    title={`Datasheet registrado: ${inv.datasheet_name}`}
                                  >
                                    <FileText className="w-3 h-3" />
                                    {inv.datasheet_name}
                                  </span>
                                </>
                              );
                            })()}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-medium text-slate-900 dark:text-slate-100">
                        {formatNumber(inv.nominal_power_kw ?? 5, 2)} kW
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {formatNumber(
                          inv.inverter_efficiency_pct ??
                            (catalogTab === 'micro' ? 96.7 : catalogTab === 'hibrido' ? 97.6 : 98.0),
                          2,
                        )}
                        %
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {catalogTab === 'micro'
                          ? getEffectiveMicroInputs(inv)
                          : (inv.mppt_count ?? 2)}
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-400">
                        {inv.phase === 'trifasico' ? 'Trifásico' : 'Monofásico'} ·{' '}
                        {inv.voltage ?? '220V'}
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-400 max-w-[200px] truncate">
                        {inv.distributors && inv.distributors.length > 0
                          ? inv.distributors.join(', ')
                          : 'Estoque local'}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatBRL(inv.unit_cost, 0)}
                      </td>
                      {canPersistCatalog && (
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={readingDatasheet}
                            onClick={() =>
                              handleTriggerRowDatasheetUpdate(
                                inv,
                                catalogTab === 'micro'
                                  ? 'micro'
                                  : catalogTab === 'hibrido'
                                    ? 'hibrido'
                                    : 'string',
                              )
                            }
                            title={`Atualizar "${inv.brand} ${inv.model}" a partir de um datasheet (PDF ou imagem)`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:border-orange-500 hover:text-orange-700 dark:hover:text-orange-400 disabled:opacity-50 rounded-md transition-colors"
                          >
                            {readingRowId === inv.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-600" />
                            ) : (
                              <FileUp className="w-3.5 h-3.5" />
                            )}
                            {readingRowId === inv.id ? 'Lendo...' : 'Atualizar'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {catalogTab === 'baterias' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-5">Marca e modelo</th>
                  <th className="py-2.5 px-3 text-right">Capacidade</th>
                  <th className="py-2.5 px-3 text-right">Tensão</th>
                  <th className="py-2.5 px-3 text-right">DoD útil</th>
                  <th className="py-2.5 px-3 text-right">Ciclos</th>
                  <th className="py-2.5 px-3">Distribuidores BR</th>
                  <th className="py-2.5 px-3 text-right">Custo ref.</th>
                  {canPersistCatalog && (
                    <th className="py-2.5 px-5 text-right whitespace-nowrap">Datasheet</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeBatteries.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canPersistCatalog ? 8 : 7}
                      className="py-8 px-5 text-center text-slate-500 dark:text-slate-400"
                    >
                      Nenhuma bateria habilitada para as marcas selecionadas. Habilite uma marca no
                      quadro <strong>Marcas de baterias</strong> acima ou cadastre via datasheet.
                    </td>
                  </tr>
                ) : (
                  activeBatteries.map((bat) => (
                    <tr
                      key={bat.id}
                      className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-3 px-5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {bat.brand} {bat.model}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span>
                            {bat.battery_chemistry ?? 'LiFePO4'} · Garantia{' '}
                            {bat.warranty_years ?? 10} anos
                          </span>
                          {bat.datasheet_name &&
                            (() => {
                              const resolvedUrl = resolveModuleDatasheetUrl(
                                bat,
                                batteriesCatalog,
                              );
                              return resolvedUrl ? (
                                <>
                                  <span>·</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPreviewDatasheet({
                                        title: `${bat.brand} ${bat.model}`,
                                        fileName: bat.datasheet_name ?? 'datasheet.pdf',
                                        mimeType: bat.datasheet_mime ?? 'application/pdf',
                                        dataUrl: resolvedUrl,
                                        sizeBytes: bat.datasheet_size_bytes,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:text-orange-700 dark:hover:text-orange-400 font-medium underline underline-offset-2"
                                    title={`Abrir datasheet: ${bat.datasheet_name}`}
                                  >
                                    <FileText className="w-3 h-3" />
                                    Datasheet
                                  </button>
                                </>
                              ) : (
                                <>
                                  <span>·</span>
                                  <span
                                    className="inline-flex items-center gap-1"
                                    title={`Datasheet registrado: ${bat.datasheet_name}`}
                                  >
                                    <FileText className="w-3 h-3" />
                                    {bat.datasheet_name}
                                  </span>
                                </>
                              );
                            })()}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatNumber(bat.capacity_kwh ?? 5.12, 2)} kWh
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {bat.battery_voltage_v ?? 51.2} V
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {bat.dod_pct ?? 90}%
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatNumber(bat.cycles ?? 6000, 0)}
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-400 max-w-[200px] truncate">
                        {bat.distributors && bat.distributors.length > 0
                          ? bat.distributors.join(', ')
                          : 'Estoque local'}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatBRL(bat.unit_cost, 0)}
                      </td>
                      {canPersistCatalog && (
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={readingDatasheet}
                            onClick={() => handleTriggerRowDatasheetUpdate(bat, 'bateria')}
                            title={`Atualizar "${bat.brand} ${bat.model}" a partir de um datasheet (PDF ou imagem)`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:border-orange-500 hover:text-orange-700 dark:hover:text-orange-400 disabled:opacity-50 rounded-md transition-colors"
                          >
                            {readingRowId === bat.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-600" />
                            ) : (
                              <FileUp className="w-3.5 h-3.5" />
                            )}
                            {readingRowId === bat.id ? 'Lendo...' : 'Atualizar'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {catalogTab === 'historico' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-5">Data e hora</th>
                  <th className="py-2.5 px-3">Escopo</th>
                  <th className="py-2.5 px-3 text-right">Adicionados</th>
                  <th className="py-2.5 px-3 text-right">Atualizados</th>
                  <th className="py-2.5 px-3 text-right">Total</th>
                  <th className="py-2.5 px-3">Distribuição por categoria</th>
                  <th className="py-2.5 px-5 text-right">Detalhes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {syncHistory.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-10 px-5 text-center text-slate-500 dark:text-slate-400"
                    >
                      Nenhuma atualização registrada ainda. Ao clicar em{' '}
                      <strong>Atualizar catálogo agora</strong>, os novos registros serão
                      salvos automaticamente no banco de dados e listados neste histórico.
                    </td>
                  </tr>
                ) : (
                  syncHistory.map((run, idx) => {
                    const formattedDate = new Date(run.syncedAt).toLocaleString('pt-BR', {
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                    const isAllScope = run.scope === 'all';
                    const isSpecificScope = run.scope === 'specific';
                    const scopeLabel = isAllScope
                      ? 'Todas as marcas'
                      : isSpecificScope
                        ? `Modelo: ${run.specificQuery || 'Específico'}`
                        : 'Marcas selecionadas';
                    return (
                      <tr
                        key={run.id}
                        className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40"
                      >
                        <td className="py-3 px-5 whitespace-nowrap">
                          <div className="font-medium tabular-nums text-slate-900 dark:text-slate-100 flex items-center gap-2">
                            <span>{formattedDate}</span>
                            {idx === 0 && (
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400">
                                Mais recente
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            title={scopeLabel}
                            className={`inline-block px-2 py-0.5 text-[11px] font-medium rounded border max-w-[210px] truncate align-middle ${
                              isAllScope
                                ? 'border-orange-200 dark:border-orange-900/70 bg-orange-50/80 dark:bg-orange-950/40 text-orange-800 dark:text-orange-300'
                                : isSpecificScope
                                  ? 'border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-300'
                                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {scopeLabel}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                          <span
                            className={
                              run.addedCount > 0
                                ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }
                          >
                            {run.addedCount > 0 ? `+${run.addedCount}` : '0'}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {run.updatedCount}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {run.totalCount}
                        </td>
                        <td className="py-3 px-3 tabular-nums text-slate-600 dark:text-slate-400">
                          Placas: {run.modulesCount} · String: {run.stringInvertersCount} ·
                          Micro: {run.microInvertersCount} · Híbridos:{' '}
                          {run.hybridInvertersCount}
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setDetailsModalEntry(run)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:border-orange-400 hover:text-orange-700 dark:hover:text-orange-400 rounded-md transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Ver lista
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>
      <DatasheetModelsSelectModal
        open={showImportModal}
        datasheet={pendingDatasheet}
        equipmentType={importEquipmentType}
        onChangeEquipmentType={updatingTargetItem ? undefined : setImportEquipmentType}
        updatingTarget={updatingTargetItem}
        brand={importBrand}
        brandMatched={importBrandMatched}
        distributor={importDistributor}
        supplierMatched={importSupplierMatched}
        registeredBrands={registeredEquipmentBrands}
        existingDistributors={existingDistributorNames}
        existingModules={modulesCatalog}
        existingInverters={invertersCatalog}
        existingBatteries={batteriesCatalog}
        models={importModels}
        warningMessage={importWarning}
        saving={savingImportedModels}
        onChangeBrand={(val) => {
          setImportBrand(val);
          setImportBrandMatched(false);
        }}
        onChangeDistributor={(val) => {
          setImportDistributor(val);
          setImportSupplierId(undefined);
          setImportSupplierMatched(false);
        }}
        onChangeModels={setImportModels}
        onPreviewDatasheet={setPreviewDatasheet}
        onSaveSelected={handleSaveImportedModels}
        onClose={resetDatasheetImport}
      />

      {inspectTarget && (
        <BrandModelsModal
          key={`${inspectTarget.scope}::${inspectTarget.name}`}
          target={inspectTarget}
          preferredTab={
            inspectTarget.scope === 'distribuidor' &&
            userSelectedCatalogTab &&
            catalogTab !== 'historico'
              ? catalogTab
              : undefined
          }
          allModulesCatalog={modulesCatalog}
          allInvertersCatalog={invertersCatalog}
          allBatteriesCatalog={batteriesCatalog}
          syncing={syncing}
          onToggleSelected={() => {
            toggleBrandInScope(inspectTarget.name, inspectTarget.scope);
          }}
          onSyncNow={async () => {
            await onSyncNow(draft, {
              scope: inspectTarget.isSelected ? 'selected' : 'all',
            });
          }}
          onPreviewDatasheet={setPreviewDatasheet}
          onNavigateDimensioning={onNavigateDimensioning}
          onClose={() => setInspectSelection(null)}
        />
      )}

      <DatasheetPreviewModal
        item={previewDatasheet}
        onClose={() => setPreviewDatasheet(null)}
      />

      <CatalogSyncScopeModal
        open={showSyncScopeModal}
        dirty={dirty}
        selectedCounts={selectedScopeCounts}
        allCounts={allScopeCounts}
        analyzingDatasheet={readingDatasheet}
        datasheetError={scopeDatasheetError}
        onConfirm={(options) => void handleConfirmSyncWithScope(options)}
        onConfirmDatasheet={
          onAddEquipments ? handleAnalyzeEquipmentDatasheetFromModal : undefined
        }
        onClose={() => {
          setScopeDatasheetError(null);
          setShowSyncScopeModal(false);
        }}
      />

      <CatalogSyncDetailsModal
        entry={detailsModalEntry}
        onClose={() => setDetailsModalEntry(null)}
      />
    </div>
  );
}
