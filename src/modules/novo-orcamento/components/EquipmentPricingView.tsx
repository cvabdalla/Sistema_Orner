import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Ban,
  BatteryCharging,
  Check,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Download,
  Eye,
  FileText,
  FileUp,
  Link2,
  Loader2,
  Minus,
  Paperclip,
  Plus,
  RotateCcw,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { ROOF_TYPES } from '../data/solarReference';
import {
  InverterTopology,
  OrnerStockItem,
  OrnerSupplier,
  QuoteFormState,
  SolarCalculationResult,
} from '../types';
import {
  findExistingDuplicateBattery,
  findExistingDuplicateInverter,
  findExistingDuplicateModule,
  prepareDatasheetUploadData,
  resolveDatasheetMimeType,
  resolveModuleDatasheetUrl,
} from '../utils/moduleDatasheet';
import {
  formatBRL,
  formatNumber,
  getEffectiveMicroInputs,
  getInvertersByTopology,
} from '../utils/solarEngine';
import { GenerationChart } from './GenerationChart';

interface EquipmentPricingViewProps {
  formState: QuoteFormState;
  result: SolarCalculationResult;
  modulesCatalog: OrnerStockItem[];
  invertersCatalog: OrnerStockItem[];
  batteriesCatalog: OrnerStockItem[];
  suppliers: OrnerSupplier[];
  hasLockedExternalPrice?: boolean;
  datasheetAnalyzeEndpoint?: string;
  equipmentDatasheetAnalyzeEndpoint?: string;
  readOnly?: boolean;
  onChange: (updater: (prev: QuoteFormState) => QuoteFormState) => void;
  onAddEquipment: (item: OrnerStockItem) => Promise<void>;
  onAddEquipments?: (items: OrnerStockItem[]) => Promise<void>;
  onNavigateFinancial?: () => void;
}

type EquipmentSubStep = 'modulo' | 'inversor' | 'bateria' | 'resumo';

const MODULE_TECHNOLOGIES = [
  'N-Type TOPCon',
  'N-Type Bifacial',
  'Monocristalino PERC',
  'HJT Bifacial',
];

const BATTERY_CHEMISTRIES = [
  'LiFePO4 (Lítio)',
  'LiFePO4 Alta Tensão (HV)',
  'Íons de Lítio (NMC)',
  'Estacionária Chumbo-Ácido / AGM',
];

const VOLTAGE_OPTIONS = ['220V', '127V', '380V', '480V'];

const MAX_DATASHEET_READ_BYTES = 10 * 1024 * 1024; // 10 MB para leitura automática
const MAX_DATASHEET_EMBED_BYTES = 2.2 * 1024 * 1024; // 2,2 MB para salvar arquivo completo no banco
const ACCEPTED_DATASHEET_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

interface PendingModuleDatasheet {
  name: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl?: string;
}

interface ExtractedDatasheetModel {
  key: string;
  model: string;
  power_wp: number;
  technology: string;
  efficiency: number;
  temp_coeff_pmax: number;
  degradation_annual_pct: number;
  area_m2: number;
  weight_kg: number;
  warranty_product_years: number;
  warranty_performance_years: number;
  notes?: string;
  selected: boolean;
  alreadyExists: boolean;
}

interface ExtractedInverterDatasheetModel {
  key: string;
  model: string;
  inverter_type: 'String' | 'Microinversor' | 'Híbrido';
  nominal_power_kw: number;
  max_dc_power_kw: number;
  mppt_count: number;
  inverter_efficiency_pct: number;
  voltage: string;
  phase: 'monofasico' | 'trifasico';
  warranty_years: number;
  notes?: string;
  selected: boolean;
  alreadyExists: boolean;
}

interface ExtractedBatteryDatasheetModel {
  key: string;
  model: string;
  capacity_kwh: number;
  battery_voltage_v: number;
  battery_chemistry: string;
  dod_pct: number;
  cycles: number;
  warranty_years: number;
  notes?: string;
  selected: boolean;
  alreadyExists: boolean;
}

interface ModuleDatasheetNotice {
  type: 'success' | 'warning' | 'error';
  message: string;
  availablePowers?: number[];
  modelsCount?: number;
}

interface DatasheetPreviewItem {
  title: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  sizeBytes?: number;
}

const ENTITY_STOPWORDS = new Set([
  'solar',
  'energy',
  'energia',
  'distribuidora',
  'ltda',
  'sa',
  'inc',
  'co',
  'ltd',
  'group',
  'technology',
  'technologies',
  'tecnologia',
  'power',
  'pv',
  'photovoltaic',
  'green',
  'electric',
  'eletrica',
  'brasil',
  'do',
  'da',
  'de',
]);

function normalizeTextBasic(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCoreEntityKey(value: string): string {
  const tokens = normalizeTextBasic(value)
    .split(' ')
    .filter((t) => t.length > 0 && !ENTITY_STOPWORDS.has(t));
  if (tokens.length === 0) return normalizeTextBasic(value).replace(/\s+/g, '');
  return tokens.join('');
}

function matchRegisteredBrand(
  rawBrand: string,
  registeredBrands: string[],
): { value: string; matched: boolean } {
  const cleaned = rawBrand.trim();
  if (!cleaned) return { value: '', matched: false };

  const rawBasic = normalizeTextBasic(cleaned);
  const rawCompact = rawBasic.replace(/\s+/g, '');
  const rawCore = extractCoreEntityKey(cleaned);

  for (const existing of registeredBrands) {
    const exBasic = normalizeTextBasic(existing);
    if (exBasic === rawBasic || exBasic.replace(/\s+/g, '') === rawCompact) {
      return { value: existing, matched: true };
    }
  }

  for (const existing of registeredBrands) {
    const exCore = extractCoreEntityKey(existing);
    if (!exCore || !rawCore) continue;
    if (
      exCore === rawCore ||
      (exCore.length >= 3 && rawCore.includes(exCore)) ||
      (rawCore.length >= 3 && exCore.includes(rawCore))
    ) {
      return { value: existing, matched: true };
    }
  }

  return { value: cleaned, matched: false };
}

function matchRegisteredSupplier(
  rawDistributor: string | undefined,
  rawBrand: string | undefined,
  suppliers: OrnerSupplier[],
  existingDistributors: string[],
): { name: string; supplierId?: string; matched: boolean } {
  const candidates = [rawDistributor, rawBrand]
    .map((v) => String(v ?? '').trim())
    .filter(Boolean);

  for (const cand of candidates) {
    const candBasic = normalizeTextBasic(cand);
    const candCompact = candBasic.replace(/\s+/g, '');
    const candCore = extractCoreEntityKey(cand);

    for (const sup of suppliers) {
      const supBasic = normalizeTextBasic(sup.name);
      const supCompact = supBasic.replace(/\s+/g, '');
      const supCore = extractCoreEntityKey(sup.name);
      if (
        supBasic === candBasic ||
        supCompact === candCompact ||
        (candCore.length >= 3 &&
          supCore.length >= 3 &&
          (supCore === candCore ||
            supCore.includes(candCore) ||
            candCore.includes(supCore)))
      ) {
        return { name: sup.name, supplierId: sup.id, matched: true };
      }
    }
  }

  if (rawDistributor && rawDistributor.trim()) {
    const matchedDist = matchRegisteredBrand(rawDistributor, existingDistributors);
    return {
      name: matchedDist.value,
      supplierId: undefined,
      matched: matchedDist.matched,
    };
  }

  return { name: '', supplierId: undefined, matched: false };
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Falha ao ler arquivo selecionado.'));
      }
    };
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.readAsDataURL(file);
  });
}

function getFdiMeta(fdiPct: number) {
  if (fdiPct < 80) {
    return {
      label: 'Folga elevada',
      text: 'text-slate-600 dark:text-slate-400',
      bar: 'bg-slate-500 dark:bg-slate-400',
    };
  }
  if (fdiPct <= 135) {
    return {
      label: 'Ideal',
      text: 'text-emerald-700 dark:text-emerald-400',
      bar: 'bg-emerald-600 dark:bg-emerald-500',
    };
  }
  if (fdiPct <= 150) {
    return {
      label: 'Atenção',
      text: 'text-amber-700 dark:text-amber-400',
      bar: 'bg-amber-600 dark:bg-amber-500',
    };
  }
  return {
    label: 'Sobrecarga',
    text: 'text-red-700 dark:text-red-400',
    bar: 'bg-red-600 dark:bg-red-500',
  };
}

interface BrandMultiSelectProps {
  id?: string;
  ariaLabel: string;
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  heightClass?: string;
}

function BrandMultiSelect({
  id,
  ariaLabel,
  options,
  selected,
  onChange,
  heightClass = 'h-8',
}: BrandMultiSelectProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const validSelected = useMemo(
    () => selected.filter((b) => options.includes(b)),
    [selected, options],
  );
  const allSelected = validSelected.length === 0;

  const toggleBrand = (brand: string) => {
    if (validSelected.includes(brand)) {
      onChange(validSelected.filter((item) => item !== brand));
    } else {
      const next = [...validSelected, brand];
      if (options.length > 1 && next.length === options.length) {
        onChange([]);
      } else {
        onChange(next);
      }
    }
  };

  const triggerLabel = allSelected
    ? `Todos os fabricantes (${options.length})`
    : validSelected.length === 1
      ? validSelected[0]
      : validSelected.length === 2
        ? `${validSelected[0]}, ${validSelected[1]}`
        : `${validSelected.length} fabricantes selecionados`;

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={allSelected ? triggerLabel : validSelected.join(', ')}
        onClick={() => setOpen((v) => !v)}
        className={`w-full ${heightClass} px-3 text-sm bg-white dark:bg-slate-950 border ${
          open
            ? 'border-orange-600 ring-1 ring-orange-600/20'
            : 'border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-600'
        } text-slate-900 dark:text-slate-100 rounded-md flex items-center justify-between gap-2 text-left transition-colors focus:outline-none focus:border-orange-600`}
      >
        <span className="truncate">{triggerLabel}</span>
        <ChevronDown
          className={`w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-multiselectable="true"
          className="absolute left-0 right-0 mt-1.5 z-40 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md shadow-lg overflow-hidden"
        >
          <div className="p-1.5 border-b border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => onChange([])}
              className={`w-full px-2.5 py-2 rounded text-xs font-medium flex items-center gap-2.5 text-left transition-colors ${
                allSelected
                  ? 'bg-orange-50/80 dark:bg-orange-950/40 text-orange-800 dark:text-orange-300'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <span
                className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                  allSelected
                    ? 'bg-orange-700 border-orange-700 text-white'
                    : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950'
                }`}
              >
                {allSelected && <Check className="w-3 h-3" />}
              </span>
              <span className="truncate">Todos os fabricantes ({options.length})</span>
            </button>
          </div>

          <div className="max-h-56 overflow-y-auto p-1.5 space-y-0.5">
            {options.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-slate-500 dark:text-slate-400">
                Nenhum fabricante disponível
              </p>
            ) : (
              options.map((brand) => {
                const checked = validSelected.includes(brand);
                return (
                  <button
                    key={brand}
                    type="button"
                    role="option"
                    aria-selected={checked}
                    onClick={() => toggleBrand(brand)}
                    className={`w-full px-2.5 py-1.5 rounded text-xs flex items-center gap-2.5 text-left transition-colors ${
                      checked
                        ? 'bg-orange-50/60 dark:bg-orange-950/30 text-slate-900 dark:text-slate-100 font-medium'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                        checked
                          ? 'bg-orange-700 border-orange-700 text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3" />}
                    </span>
                    <span className="truncate">{brand}</span>
                  </button>
                );
              })
            )}
          </div>

          <div className="px-2.5 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-500 dark:text-slate-400 tabular-nums">
              {allSelected
                ? 'Exibindo todos'
                : `${validSelected.length} ${validSelected.length === 1 ? 'selecionado' : 'selecionados'}`}
            </span>
            <div className="flex items-center gap-2">
              {!allSelected && (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="font-medium text-slate-600 dark:text-slate-300 hover:text-orange-700 dark:hover:text-orange-400"
                >
                  Limpar
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="px-2 py-0.5 rounded font-medium bg-slate-900 dark:bg-slate-700 text-white hover:bg-slate-800 dark:hover:bg-slate-600"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function EquipmentPricingView({
  formState,
  result,
  modulesCatalog,
  invertersCatalog,
  batteriesCatalog,
  suppliers,
  hasLockedExternalPrice = false,
  datasheetAnalyzeEndpoint = '/api/solar-module/analyze-datasheet',
  equipmentDatasheetAnalyzeEndpoint = '/api/solar-equipment/analyze-datasheet',
  readOnly = false,
  onChange,
  onAddEquipment,
  onAddEquipments,
  onNavigateFinancial,
}: EquipmentPricingViewProps) {
  const [subStep, setSubStep] = useState<EquipmentSubStep>(() =>
    readOnly ? 'resumo' : 'modulo',
  );
  useEffect(() => {
    if (readOnly) {
      setSubStep('resumo');
    }
  }, [readOnly]);
  const goToSubStep = (next: EquipmentSubStep) => {
    if (readOnly && next !== 'resumo') return;
    setSubStep(next);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };
  const [showAddModule, setShowAddModule] = useState(false);
  const [showAddInverter, setShowAddInverter] = useState(false);
  const [showAddBattery, setShowAddBattery] = useState(false);
  const [savingItem, setSavingItem] = useState(false);

  // Filtros do Passo 1 (Módulos)
  const [moduleSearch, setModuleSearch] = useState('');
  const [moduleBrandFilter, setModuleBrandFilter] = useState<string[]>([]);
  const [moduleSort, setModuleSort] = useState<'power_desc' | 'power_asc' | 'eff_desc'>(
    'power_desc',
  );

  // Filtros do Passo 2 (Inversores / Microinversores / Híbridos — estilo BelEnergy)
  const [phaseFilter, setPhaseFilter] = useState<'all' | 'monofasico' | 'trifasico'>('all');
  const [voltageFilter, setVoltageFilter] = useState<string>('all');
  const [inverterBrandFilter, setInverterBrandFilter] = useState<string[]>([]);

  // Filtros do Passo 3 (Baterias)
  const [batteryBrandFilter, setBatteryBrandFilter] = useState<string[]>([]);

  // Formulário para inclusão manual de placa
  const [modBrand, setModBrand] = useState('');
  const [modModel, setModModel] = useState('');
  const [modPowerWp, setModPowerWp] = useState('585');
  const [modTech, setModTech] = useState('N-Type TOPCon');
  const [modEff, setModEff] = useState('22.6');
  const [modTempCoeff, setModTempCoeff] = useState('-0.29');
  const [modArea, setModArea] = useState('2.58');
  const [modWeight, setModWeight] = useState('32');
  const [modDistributor, setModDistributor] = useState('');
  const [modSupplierId, setModSupplierId] = useState<string | undefined>(undefined);
  const [modBrandMatchedFromSystem, setModBrandMatchedFromSystem] = useState(false);
  const [modSupplierMatchedFromSystem, setModSupplierMatchedFromSystem] = useState(false);
  const [modDegradation, setModDegradation] = useState<number | null>(null);
  const [modWarrantyProduct, setModWarrantyProduct] = useState<number>(15);
  const [modWarrantyPerf, setModWarrantyPerf] = useState<number>(30);
  const [modDatasheet, setModDatasheet] = useState<PendingModuleDatasheet | null>(null);
  const [modDatasheetReading, setModDatasheetReading] = useState(false);
  const [modDatasheetNotice, setModDatasheetNotice] =
    useState<ModuleDatasheetNotice | null>(null);
  const [modDatasheetModels, setModDatasheetModels] = useState<ExtractedDatasheetModel[]>([]);
  const [showDatasheetModelsModal, setShowDatasheetModelsModal] = useState(false);
  const [savingBatchModels, setSavingBatchModels] = useState(false);
  const modDatasheetInputRef = useRef<HTMLInputElement>(null);
  const [previewDatasheet, setPreviewDatasheet] =
    useState<DatasheetPreviewItem | null>(null);

  // Formulário para inclusão manual de inversor, microinversor ou híbrido
  const topology: InverterTopology = formState.inverterTopology ?? 'string';
  const isMicro = topology === 'microinversor';
  const isHybrid = topology === 'hibrido';

  const [invType, setInvType] = useState<'String' | 'Microinversor' | 'Híbrido'>(
    isMicro ? 'Microinversor' : isHybrid ? 'Híbrido' : 'String',
  );
  const [invBrand, setInvBrand] = useState('');
  const [invModel, setInvModel] = useState('');
  const [invPowerKw, setInvPowerKw] = useState(isMicro ? '2.0' : '5.0');
  const [invMaxDcKw, setInvMaxDcKw] = useState(isMicro ? '2.8' : '7.5');
  const [invChannels, setInvChannels] = useState(isMicro ? '4' : '2');
  const [invVoltage, setInvVoltage] = useState('220V');
  const [invPhase, setInvPhase] = useState<'monofasico' | 'trifasico'>('monofasico');
  const [invEff, setInvEff] = useState(isMicro ? '96.7' : '97.6');
  const [invWarrantyYears, setInvWarrantyYears] = useState<number>(
    isMicro ? 12 : isHybrid ? 5 : 10,
  );
  const [invDistributor, setInvDistributor] = useState('');
  const [invSupplierId, setInvSupplierId] = useState<string | undefined>(undefined);
  const [invBrandMatchedFromSystem, setInvBrandMatchedFromSystem] = useState(false);
  const [invSupplierMatchedFromSystem, setInvSupplierMatchedFromSystem] = useState(false);
  const [invDatasheet, setInvDatasheet] = useState<PendingModuleDatasheet | null>(null);
  const [invDatasheetReading, setInvDatasheetReading] = useState(false);
  const [invDatasheetNotice, setInvDatasheetNotice] =
    useState<ModuleDatasheetNotice | null>(null);
  const [invDatasheetInverters, setInvDatasheetInverters] = useState<
    ExtractedInverterDatasheetModel[]
  >([]);
  const [invDatasheetBatteries, setInvDatasheetBatteries] = useState<
    ExtractedBatteryDatasheetModel[]
  >([]);
  const [showInvDatasheetModal, setShowInvDatasheetModal] = useState(false);
  const [savingInvBatch, setSavingInvBatch] = useState(false);
  const invDatasheetInputRef = useRef<HTMLInputElement>(null);

  // Formulário para inclusão manual de bateria
  const [batBrand, setBatBrand] = useState('');
  const [batModel, setBatModel] = useState('');
  const [batCapacityKwh, setBatCapacityKwh] = useState('5.12');
  const [batVoltageV, setBatVoltageV] = useState('51.2');
  const [batChemistry, setBatChemistry] = useState('LiFePO4 (Lítio)');
  const [batDodPct, setBatDodPct] = useState('90');
  const [batCycles, setBatCycles] = useState('6000');
  const [batWarrantyYears, setBatWarrantyYears] = useState<number>(10);
  const [batDistributor, setBatDistributor] = useState('');
  const [batSupplierId, setBatSupplierId] = useState<string | undefined>(undefined);
  const [batBrandMatchedFromSystem, setBatBrandMatchedFromSystem] = useState(false);
  const [batSupplierMatchedFromSystem, setBatSupplierMatchedFromSystem] = useState(false);
  const [batDatasheet, setBatDatasheet] = useState<PendingModuleDatasheet | null>(null);
  const [batDatasheetReading, setBatDatasheetReading] = useState(false);
  const [batDatasheetNotice, setBatDatasheetNotice] =
    useState<ModuleDatasheetNotice | null>(null);
  const [batDatasheetModels, setBatDatasheetModels] = useState<
    ExtractedBatteryDatasheetModel[]
  >([]);
  const [showBatDatasheetModal, setShowBatDatasheetModal] = useState(false);
  const [savingBatBatch, setSavingBatBatch] = useState(false);
  const batDatasheetInputRef = useRef<HTMLInputElement>(null);

  const selectedModule = result.selectedModule;
  const selectedInverter = result.selectedInverter;
  const selectedBattery = result.selectedBattery;
  const selectedRoof = ROOF_TYPES.find((r) => r.id === formState.roofType) ?? ROOF_TYPES[0];
  const microChannels = getEffectiveMicroInputs(selectedInverter);
  const microTotalInputs = result.inverterQty * microChannels;
  const microFreeInputs = Math.max(0, microTotalInputs - result.moduleCount);

  const backupLoadKw = Math.max(0.2, formState.backupEssentialLoadKw ?? 1.5);
  const backupTargetHours = Math.max(1, formState.backupTargetHours ?? 6);
  const requiredUsableKwh = backupLoadKw * backupTargetHours;

  const moduleBrands = useMemo(() => {
    const set = new Set(modulesCatalog.map((m) => m.brand).filter(Boolean));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [modulesCatalog]);

  const displayedModules = useMemo(() => {
    const q = moduleSearch.trim().toLowerCase();
    const list = modulesCatalog.filter((m) => {
      if (moduleBrandFilter.length > 0 && !moduleBrandFilter.includes(m.brand)) return false;
      if (!q) return true;
      return (
        m.brand.toLowerCase().includes(q) ||
        m.model.toLowerCase().includes(q) ||
        String(m.power_wp ?? '').includes(q) ||
        (m.technology ?? '').toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (moduleSort === 'power_desc') return (b.power_wp ?? 0) - (a.power_wp ?? 0);
      if (moduleSort === 'power_asc') return (a.power_wp ?? 0) - (b.power_wp ?? 0);
      return (b.efficiency ?? 0) - (a.efficiency ?? 0);
    });
  }, [modulesCatalog, moduleBrandFilter, moduleSearch, moduleSort]);

  const topologyInverters = useMemo(
    () => getInvertersByTopology(invertersCatalog, topology),
    [invertersCatalog, topology],
  );

  const inverterBrands = useMemo(() => {
    const set = new Set(topologyInverters.map((i) => i.brand).filter(Boolean));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [topologyInverters]);

  const allInverterBrands = useMemo(() => {
    const set = new Set(invertersCatalog.map((i) => i.brand).filter(Boolean));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [invertersCatalog]);

  const availableVoltages = useMemo(() => {
    const set = new Set(topologyInverters.map((i) => i.voltage ?? '220V'));
    return Array.from(set).sort();
  }, [topologyInverters]);

  const displayedInverters = useMemo(() => {
    const list = topologyInverters.filter((inv) => {
      if (phaseFilter !== 'all' && (inv.phase ?? 'monofasico') !== phaseFilter) return false;
      if (voltageFilter !== 'all' && (inv.voltage ?? '220V') !== voltageFilter) return false;
      if (inverterBrandFilter.length > 0 && !inverterBrandFilter.includes(inv.brand)) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      const scoreFor = (inv: OrnerStockItem) => {
        const isRowMicro = inv.inverter_type === 'Microinversor';
        const ch = isRowMicro
          ? getEffectiveMicroInputs(inv)
          : Math.max(1, inv.mppt_count ?? 2);
        const nom = inv.nominal_power_kw ?? 5;
        const qty = isRowMicro
          ? Math.max(1, Math.ceil(result.moduleCount / ch))
          : Math.max(1, Math.ceil(result.installedPowerKwp / (nom * 1.35)));
        const fdi = (result.installedPowerKwp / (nom * qty)) * 100;
        const penalty = fdi > 150 ? 200 : fdi < 75 ? 100 : 0;
        return Math.abs(fdi - 120) + penalty;
      };
      return scoreFor(a) - scoreFor(b);
    });
  }, [
    topologyInverters,
    phaseFilter,
    voltageFilter,
    inverterBrandFilter,
    result.moduleCount,
    result.installedPowerKwp,
  ]);

  const batteryBrands = useMemo(() => {
    const set = new Set(batteriesCatalog.map((b) => b.brand).filter(Boolean));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [batteriesCatalog]);

  const displayedBatteries = useMemo(() => {
    return batteriesCatalog.filter(
      (b) => batteryBrandFilter.length === 0 || batteryBrandFilter.includes(b.brand),
    );
  }, [batteriesCatalog, batteryBrandFilter]);

  const handleTopologyChange = (nextTopology: InverterTopology) => {
    const pool = getInvertersByTopology(invertersCatalog, nextTopology);
    setPhaseFilter('all');
    setVoltageFilter('all');
    setInverterBrandFilter([]);
    if (nextTopology !== 'hibrido' && subStep === 'bateria') {
      setSubStep('inversor');
    }
    onChange((prev) => ({
      ...prev,
      inverterTopology: nextTopology,
      autoSelectInverter: true,
      inverterId: pool[0]?.id ?? prev.inverterId,
      batteryId: prev.batteryId || batteriesCatalog[0]?.id || 'bat-deye-512',
      batteryQty: prev.batteryQty ?? 2,
    }));
  };

  const handleSelectModule = (mod: OrnerStockItem, customQty?: number) => {
    onChange((prev) => {
      const nextModuleQty = typeof customQty === 'number' ? Math.max(1, customQty) : undefined;
      let nextInverterQty = prev.inverterQty;
      if (
        typeof nextModuleQty === 'number' &&
        (prev.inverterTopology ?? 'string') === 'microinversor' &&
        !prev.autoSelectInverter
      ) {
        const prevSuggested = Math.max(
          1,
          Math.ceil(Math.max(1, result.moduleCount) / microChannels),
        );
        if (prev.inverterQty === prevSuggested) {
          nextInverterQty = Math.max(1, Math.ceil(nextModuleQty / microChannels));
        }
      }

      return {
        ...prev,
        moduleId: mod.id,
        inverterQty: nextInverterQty,
        ...(typeof nextModuleQty === 'number'
          ? { sizingMode: 'modules' as const, manualModuleCount: nextModuleQty }
          : {}),
        financial: {
          ...prev.financial,
          annualDegradationPct:
            typeof mod.degradation_annual_pct === 'number'
              ? mod.degradation_annual_pct
              : prev.financial.annualDegradationPct,
        },
      };
    });
  };

  const handleSelectInverter = (inv: OrnerStockItem, qty: number) => {
    onChange((prev) => ({
      ...prev,
      autoSelectInverter: false,
      inverterId: inv.id,
      inverterQty: Math.max(1, qty),
    }));
  };

  const handleSelectBattery = (bat: OrnerStockItem, qty: number) => {
    onChange((prev) => ({
      ...prev,
      batteryId: bat.id,
      batteryQty: Math.max(1, qty),
    }));
  };

  const allEquipmentBrands = useMemo(() => {
    const set = new Set<string>();
    for (const b of allInverterBrands) set.add(b);
    for (const b of batteryBrands) set.add(b);
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [allInverterBrands, batteryBrands]);

  const resetInverterForm = (overrideType?: 'String' | 'Microinversor' | 'Híbrido') => {
    const targetType =
      overrideType ?? (isMicro ? 'Microinversor' : isHybrid ? 'Híbrido' : 'String');
    setInvType(targetType);
    setInvBrand('');
    setInvModel('');
    setInvPowerKw(targetType === 'Microinversor' ? '2.0' : '5.0');
    setInvMaxDcKw(
      targetType === 'Microinversor' ? '2.8' : targetType === 'Híbrido' ? '6.5' : '7.5',
    );
    setInvChannels(targetType === 'Microinversor' ? '4' : '2');
    setInvEff(
      targetType === 'Microinversor' ? '96.7' : targetType === 'Híbrido' ? '97.6' : '98.0',
    );
    setInvWarrantyYears(
      targetType === 'Microinversor' ? 12 : targetType === 'Híbrido' ? 5 : 10,
    );
    setInvPhase('monofasico');
    setInvVoltage('220V');
    setInvDistributor('');
    setInvSupplierId(undefined);
    setInvBrandMatchedFromSystem(false);
    setInvSupplierMatchedFromSystem(false);
    setInvDatasheet(null);
    setInvDatasheetNotice(null);
    setInvDatasheetInverters([]);
    setInvDatasheetBatteries([]);
    setShowInvDatasheetModal(false);
    if (invDatasheetInputRef.current) {
      invDatasheetInputRef.current.value = '';
    }
  };

  const resetBatteryForm = () => {
    setBatBrand('');
    setBatModel('');
    setBatCapacityKwh('5.12');
    setBatVoltageV('51.2');
    setBatChemistry('LiFePO4 (Lítio)');
    setBatDodPct('90');
    setBatCycles('6000');
    setBatWarrantyYears(10);
    setBatDistributor('');
    setBatSupplierId(undefined);
    setBatBrandMatchedFromSystem(false);
    setBatSupplierMatchedFromSystem(false);
    setBatDatasheet(null);
    setBatDatasheetNotice(null);
    setBatDatasheetModels([]);
    setShowBatDatasheetModal(false);
    if (batDatasheetInputRef.current) {
      batDatasheetInputRef.current.value = '';
    }
  };

  const openAddInverterForm = () => {
    if (!showAddInverter) {
      resetInverterForm();
    }
    setShowAddInverter((prev) => !prev);
  };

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
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [suppliers, modulesCatalog, invertersCatalog, batteriesCatalog]);

  const applyVariantToSingleForm = (
    variant: ExtractedDatasheetModel,
    brandValue?: string,
    brandMatched?: boolean,
  ) => {
    if (typeof brandValue === 'string' && brandValue.trim()) {
      setModBrand(brandValue.trim());
      if (typeof brandMatched === 'boolean') setModBrandMatchedFromSystem(brandMatched);
    }
    setModModel(variant.model);
    setModPowerWp(String(variant.power_wp));
    const matchedTech = MODULE_TECHNOLOGIES.find(
      (t) => t.toLowerCase() === variant.technology.toLowerCase(),
    );
    setModTech(matchedTech ?? MODULE_TECHNOLOGIES[0]);
    setModEff(String(variant.efficiency));
    setModTempCoeff(String(variant.temp_coeff_pmax));
    setModArea(String(variant.area_m2));
    setModWeight(String(variant.weight_kg));
    setModDegradation(variant.degradation_annual_pct);
    setModWarrantyProduct(variant.warranty_product_years);
    setModWarrantyPerf(variant.warranty_performance_years);
  };

  const resetModuleForm = () => {
    setModBrand('');
    setModModel('');
    setModPowerWp('585');
    setModTech('N-Type TOPCon');
    setModEff('22.6');
    setModTempCoeff('-0.29');
    setModArea('2.58');
    setModWeight('32');
    setModDistributor('');
    setModSupplierId(undefined);
    setModBrandMatchedFromSystem(false);
    setModSupplierMatchedFromSystem(false);
    setModDegradation(null);
    setModWarrantyProduct(15);
    setModWarrantyPerf(30);
    setModDatasheet(null);
    setModDatasheetNotice(null);
    setModDatasheetModels([]);
    setShowDatasheetModelsModal(false);
    if (modDatasheetInputRef.current) {
      modDatasheetInputRef.current.value = '';
    }
  };

  const handleModuleDatasheetChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const inferredMime = resolveDatasheetMimeType(file);

    if (!ACCEPTED_DATASHEET_MIME_TYPES.has(inferredMime)) {
      setModDatasheetNotice({
        type: 'error',
        message: 'Formato não suportado. Anexe o datasheet em PDF, JPG, PNG ou WEBP.',
      });
      return;
    }

    if (file.size > MAX_DATASHEET_READ_BYTES) {
      setModDatasheetNotice({
        type: 'error',
        message: 'Arquivo excede o limite de 10 MB para leitura do datasheet.',
      });
      return;
    }

    setModDatasheetReading(true);
    setModDatasheetNotice(null);
    setModDatasheetModels([]);
    setShowDatasheetModelsModal(false);

    try {
      const prepared = await prepareDatasheetUploadData(file, inferredMime);
      const canEmbed = prepared.sizeBytes <= MAX_DATASHEET_EMBED_BYTES;

      setModDatasheet({
        name: file.name,
        mimeType: prepared.mimeType,
        sizeBytes: prepared.sizeBytes,
        dataUrl: canEmbed ? prepared.dataUrl : undefined,
      });

      const response = await fetch(datasheetAnalyzeEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: prepared.mimeType,
          base64Data: prepared.dataUrl,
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
            : 'Datasheet anexado, mas não foi possível preencher os dados automaticamente. Preencha os campos abaixo e salve normalmente.';
        setModDatasheetNotice({
          type: 'warning',
          message: errMsg,
        });
        return;
      }

      // 1. Faz o vínculo com fabricante/fornecedor já cadastrados no sistema
      const rawBrandStr =
        typeof payload.brand === 'string' ? payload.brand.trim() : '';
      const rawDistStr =
        typeof payload.distributor === 'string' ? payload.distributor.trim() : '';

      const brandMatch = matchRegisteredBrand(rawBrandStr, moduleBrands);
      const supplierMatch = matchRegisteredSupplier(
        rawDistStr || undefined,
        rawBrandStr || undefined,
        suppliers,
        existingDistributorNames,
      );

      if (brandMatch.value) {
        setModBrand(brandMatch.value);
        setModBrandMatchedFromSystem(brandMatch.matched);
      } else {
        setModBrandMatchedFromSystem(false);
      }

      if (supplierMatch.name) {
        setModDistributor(supplierMatch.name);
        setModSupplierId(supplierMatch.supplierId);
        setModSupplierMatchedFromSystem(supplierMatch.matched);
      } else {
        setModSupplierId(undefined);
        setModSupplierMatchedFromSystem(false);
      }

      // 2. Normaliza a lista de modelos encontrados no datasheet
      const rawModelsArray = Array.isArray(payload.models)
        ? (payload.models as Array<Record<string, unknown>>)
        : [];

      const fallbackTech =
        typeof payload.technology === 'string' && payload.technology.trim()
          ? payload.technology.trim()
          : 'N-Type TOPCon';
      const fallbackEff =
        typeof payload.efficiency === 'number' && Number.isFinite(payload.efficiency)
          ? payload.efficiency
          : 22.5;
      const fallbackTemp =
        typeof payload.temp_coeff_pmax === 'number' &&
        Number.isFinite(payload.temp_coeff_pmax)
          ? payload.temp_coeff_pmax
          : -0.29;
      const fallbackDeg =
        typeof payload.degradation_annual_pct === 'number' &&
        Number.isFinite(payload.degradation_annual_pct)
          ? payload.degradation_annual_pct
          : fallbackTech.toLowerCase().includes('n-type')
            ? 0.4
            : 0.55;
      const fallbackArea =
        typeof payload.area_m2 === 'number' && Number.isFinite(payload.area_m2)
          ? payload.area_m2
          : 2.58;
      const fallbackWeight =
        typeof payload.weight_kg === 'number' && Number.isFinite(payload.weight_kg)
          ? payload.weight_kg
          : 32;
      const fallbackWarrProd =
        typeof payload.warranty_product_years === 'number' &&
        Number.isFinite(payload.warranty_product_years)
          ? Math.round(payload.warranty_product_years)
          : 15;
      const fallbackWarrPerf =
        typeof payload.warranty_performance_years === 'number' &&
        Number.isFinite(payload.warranty_performance_years)
          ? Math.round(payload.warranty_performance_years)
          : 30;
      const fallbackNotes =
        typeof payload.notes === 'string' && payload.notes.trim()
          ? payload.notes.trim()
          : undefined;

      const resolvedBrandForDup = normalizeTextBasic(brandMatch.value);

      const parsedVariants: ExtractedDatasheetModel[] = rawModelsArray
        .map((m, idx) => {
          const powerWp = Math.round(Number(m.power_wp) || 0);
          const modelName = String(m.model ?? '').trim();
          if (powerWp < 100 || !modelName) return null;

          const techRaw = String(m.technology ?? fallbackTech).trim();
          const matchedTech =
            MODULE_TECHNOLOGIES.find(
              (t) => t.toLowerCase() === techRaw.toLowerCase(),
            ) ?? MODULE_TECHNOLOGIES[0];
          const area =
            typeof m.area_m2 === 'number' && Number.isFinite(m.area_m2)
              ? Number(m.area_m2.toFixed(2))
              : fallbackArea;
          const eff =
            typeof m.efficiency === 'number' && Number.isFinite(m.efficiency)
              ? Number(m.efficiency.toFixed(2))
              : area > 0
                ? Number(((powerWp / (area * 1000)) * 100).toFixed(2))
                : fallbackEff;
          const tempCoeff =
            typeof m.temp_coeff_pmax === 'number' && Number.isFinite(m.temp_coeff_pmax)
              ? m.temp_coeff_pmax > 0
                ? -m.temp_coeff_pmax
                : m.temp_coeff_pmax
              : fallbackTemp;
          const deg =
            typeof m.degradation_annual_pct === 'number' &&
            Number.isFinite(m.degradation_annual_pct)
              ? Number(m.degradation_annual_pct.toFixed(2))
              : fallbackDeg;
          const weight =
            typeof m.weight_kg === 'number' && Number.isFinite(m.weight_kg)
              ? Number(m.weight_kg.toFixed(1))
              : fallbackWeight;
          const warrProd =
            typeof m.warranty_product_years === 'number' &&
            Number.isFinite(m.warranty_product_years)
              ? Math.round(m.warranty_product_years)
              : fallbackWarrProd;
          const warrPerf =
            typeof m.warranty_performance_years === 'number' &&
            Number.isFinite(m.warranty_performance_years)
              ? Math.round(m.warranty_performance_years)
              : fallbackWarrPerf;

          const alreadyExists = Boolean(
            findExistingDuplicateModule(
              brandMatch.value,
              modelName,
              powerWp,
              modulesCatalog,
            ),
          );

          return {
            key: `ds-var-${idx}-${powerWp}`,
            model: modelName,
            power_wp: powerWp,
            technology: matchedTech,
            efficiency: eff,
            temp_coeff_pmax: tempCoeff,
            degradation_annual_pct: deg,
            area_m2: area,
            weight_kg: weight,
            warranty_product_years: warrProd,
            warranty_performance_years: warrPerf,
            notes:
              typeof m.notes === 'string' && m.notes.trim()
                ? m.notes.trim()
                : fallbackNotes,
            selected: !alreadyExists,
            alreadyExists,
          } as ExtractedDatasheetModel;
        })
        .filter((item): item is ExtractedDatasheetModel => item !== null);

      if (parsedVariants.length > 0) {
        const primaryVariant =
          parsedVariants.find((v) => !v.alreadyExists) ??
          parsedVariants[parsedVariants.length - 1];
        applyVariantToSingleForm(
          primaryVariant,
          brandMatch.value,
          brandMatch.matched,
        );
      } else {
        if (typeof payload.model === 'string' && payload.model.trim()) {
          setModModel(payload.model.trim());
        }
        if (typeof payload.power_wp === 'number' && Number.isFinite(payload.power_wp)) {
          setModPowerWp(String(Math.round(payload.power_wp)));
        }
        const matchedTech = MODULE_TECHNOLOGIES.find(
          (t) => t.toLowerCase() === fallbackTech.toLowerCase(),
        );
        setModTech(matchedTech ?? MODULE_TECHNOLOGIES[0]);
        setModEff(String(fallbackEff));
        setModTempCoeff(String(fallbackTemp));
        setModArea(String(fallbackArea));
        setModWeight(String(fallbackWeight));
        setModDegradation(fallbackDeg);
        setModWarrantyProduct(fallbackWarrProd);
        setModWarrantyPerf(fallbackWarrPerf);
      }

      setModDatasheetModels(parsedVariants);

      const matchHints: string[] = [];
      if (brandMatch.matched && brandMatch.value) {
        matchHints.push(`fabricante vinculado ao cadastro "${brandMatch.value}"`);
      }
      if (supplierMatch.matched && supplierMatch.name) {
        matchHints.push(`fornecedor vinculado "${supplierMatch.name}"`);
      }
      const matchHintText =
        matchHints.length > 0 ? ` (${matchHints.join(' · ')})` : '';
      const embedNote = canEmbed
        ? ''
        : ' Arquivo acima de 2,2 MB: os dados técnicos serão salvos com a referência do datasheet.';

      if (parsedVariants.length > 1) {
        setShowDatasheetModelsModal(true);
        setModDatasheetNotice({
          type: 'success',
          message: `Foram encontrados ${parsedVariants.length} modelos de placa neste datasheet${matchHintText}. Selecione no quadro quais modelos deseja cadastrar no banco.${embedNote}`,
          modelsCount: parsedVariants.length,
        });
      } else {
        const summaryNote = fallbackNotes ? ` (${fallbackNotes})` : '';
        setModDatasheetNotice({
          type: 'success',
          message: `Dados técnicos preenchidos a partir do datasheet${summaryNote}${matchHintText}. Confira os valores antes de salvar.${embedNote}`,
        });
      }
    } catch {
      setModDatasheetNotice({
        type: 'warning',
        message:
          'Datasheet anexado, mas houve falha de conexão ao ler o arquivo automaticamente. Você pode preencher os campos manualmente e salvar.',
      });
    } finally {
      setModDatasheetReading(false);
    }
  };

  const handleSaveSelectedDatasheetModels = async () => {
    const brandInput = modBrand.trim();
    if (!brandInput) return;

    const brandMatch = matchRegisteredBrand(brandInput, moduleBrands);
    const finalBrand = brandMatch.value;
    const selectedModels = modDatasheetModels.filter(
      (m) =>
        m.selected &&
        !findExistingDuplicateModule(finalBrand, m.model, m.power_wp, modulesCatalog),
    );
    if (selectedModels.length === 0) return;

    const rawDist = modDistributor.trim();
    const supplierMatch = rawDist
      ? matchRegisteredSupplier(rawDist, undefined, suppliers, existingDistributorNames)
      : { name: '', supplierId: modSupplierId, matched: false };
    const finalDistributor = supplierMatch.name || rawDist;
    const finalSupplierId = supplierMatch.supplierId ?? modSupplierId;

    setSavingBatchModels(true);
    try {
      const baseTs = Date.now();
      const canEmbedOnAll =
        Boolean(modDatasheet?.dataUrl) &&
        (modDatasheet?.sizeBytes ?? 0) * selectedModels.length <=
          MAX_DATASHEET_EMBED_BYTES;

      const itemsToSave: OrnerStockItem[] = selectedModels.map((variant, idx) => {
        const powerWp = Math.max(100, Math.round(variant.power_wp));
        const shouldAttachDataUrl =
          Boolean(modDatasheet?.dataUrl) && (canEmbedOnAll || idx === 0);

        return {
          id: `mod-custom-${baseTs}-${idx}`,
          category: 'modulo',
          brand: finalBrand,
          model: variant.model.trim() || `Módulo ${powerWp}W`,
          sku: `CUSTOM-${powerWp}W`,
          ...(finalSupplierId ? { supplier_id: finalSupplierId } : {}),
          quantity: 100,
          unit_cost: Math.round(powerWp * 1.15),
          power_wp: powerWp,
          efficiency: variant.efficiency,
          temp_coeff_pmax:
            variant.temp_coeff_pmax > 0
              ? -variant.temp_coeff_pmax
              : variant.temp_coeff_pmax,
          degradation_annual_pct: variant.degradation_annual_pct,
          area_m2: variant.area_m2,
          weight_kg: variant.weight_kg,
          technology: variant.technology,
          warranty_product_years: variant.warranty_product_years,
          warranty_performance_years: variant.warranty_performance_years,
          distributors: finalDistributor ? [finalDistributor] : ['Cadastro manual'],
          catalog_source: 'custom',
          ...(modDatasheet
            ? {
                datasheet_name: modDatasheet.name,
                datasheet_mime: modDatasheet.mimeType,
                datasheet_size_bytes: modDatasheet.sizeBytes,
                ...(shouldAttachDataUrl
                  ? { datasheet_data_url: modDatasheet.dataUrl }
                  : {}),
              }
            : {}),
        };
      });

      if (onAddEquipments) {
        await onAddEquipments(itemsToSave);
      } else {
        for (const item of itemsToSave) {
          await onAddEquipment(item);
        }
      }

      resetModuleForm();
      setShowAddModule(false);
    } finally {
      setSavingBatchModels(false);
    }
  };

  const singleFormDuplicate = useMemo(
    () =>
      findExistingDuplicateModule(
        modBrand,
        modModel,
        Math.round(Number(modPowerWp) || 0),
        modulesCatalog,
      ),
    [modBrand, modModel, modPowerWp, modulesCatalog],
  );

  const handleSaveNewModule = async (e: FormEvent) => {
    e.preventDefault();
    const rawBrand = modBrand.trim();
    const model = modModel.trim();
    const powerWp = Math.max(100, Math.round(Number(modPowerWp) || 585));
    if (!rawBrand || !model) return;

    const brandMatch = matchRegisteredBrand(rawBrand, moduleBrands);
    const brand = brandMatch.value;
    if (findExistingDuplicateModule(brand, model, powerWp, modulesCatalog)) {
      return;
    }

    setSavingItem(true);
    try {
      const efficiency = Number(modEff) || 22.5;
      const tempCoeff = Number(modTempCoeff) || -0.3;
      const areaM2 = Number(modArea) || 2.58;
      const weightKg = Number(modWeight) || 32;
      const rawDist = modDistributor.trim();
      const supplierMatch = rawDist
        ? matchRegisteredSupplier(rawDist, undefined, suppliers, existingDistributorNames)
        : { name: '', supplierId: modSupplierId, matched: false };
      const distributor = supplierMatch.name || rawDist;
      const resolvedSupplierId = supplierMatch.supplierId ?? modSupplierId;

      const newModule: OrnerStockItem = {
        id: `mod-custom-${Date.now()}`,
        category: 'modulo',
        brand,
        model,
        sku: `CUSTOM-${powerWp}W`,
        ...(resolvedSupplierId ? { supplier_id: resolvedSupplierId } : {}),
        quantity: 100,
        unit_cost: Math.round(powerWp * 1.15),
        power_wp: powerWp,
        efficiency,
        temp_coeff_pmax: tempCoeff > 0 ? -tempCoeff : tempCoeff,
        degradation_annual_pct:
          modDegradation ?? (modTech.toLowerCase().includes('n-type') ? 0.4 : 0.55),
        area_m2: areaM2,
        weight_kg: weightKg,
        technology: modTech,
        warranty_product_years: modWarrantyProduct,
        warranty_performance_years: modWarrantyPerf,
        distributors: distributor ? [distributor] : ['Cadastro manual'],
        catalog_source: 'custom',
        ...(modDatasheet
          ? {
              datasheet_name: modDatasheet.name,
              datasheet_mime: modDatasheet.mimeType,
              datasheet_size_bytes: modDatasheet.sizeBytes,
              ...(modDatasheet.dataUrl
                ? { datasheet_data_url: modDatasheet.dataUrl }
                : {}),
            }
          : {}),
      };

      await onAddEquipment(newModule);
      resetModuleForm();
      setShowAddModule(false);
    } finally {
      setSavingItem(false);
    }
  };

  const applyInverterVariantToSingleForm = (
    variant: ExtractedInverterDatasheetModel,
    brandValue?: string,
    brandMatched?: boolean,
  ) => {
    if (typeof brandValue === 'string' && brandValue.trim()) {
      setInvBrand(brandValue.trim());
      if (typeof brandMatched === 'boolean') setInvBrandMatchedFromSystem(brandMatched);
    }
    setInvType(variant.inverter_type);
    setInvModel(variant.model);
    setInvPowerKw(String(variant.nominal_power_kw));
    setInvMaxDcKw(String(variant.max_dc_power_kw));
    setInvChannels(String(variant.mppt_count));
    setInvVoltage(
      VOLTAGE_OPTIONS.includes(variant.voltage) ? variant.voltage : '220V',
    );
    setInvPhase(variant.phase);
    setInvEff(String(variant.inverter_efficiency_pct));
    setInvWarrantyYears(variant.warranty_years);
  };

  const applyBatteryVariantToSingleForm = (
    variant: ExtractedBatteryDatasheetModel,
    brandValue?: string,
    brandMatched?: boolean,
  ) => {
    if (typeof brandValue === 'string' && brandValue.trim()) {
      setBatBrand(brandValue.trim());
      if (typeof brandMatched === 'boolean') setBatBrandMatchedFromSystem(brandMatched);
    }
    setBatModel(variant.model);
    setBatCapacityKwh(String(variant.capacity_kwh));
    setBatVoltageV(String(variant.battery_voltage_v));
    const matchedChem = BATTERY_CHEMISTRIES.find(
      (c) => c.toLowerCase() === variant.battery_chemistry.toLowerCase(),
    );
    setBatChemistry(matchedChem ?? BATTERY_CHEMISTRIES[0]);
    setBatDodPct(String(variant.dod_pct));
    setBatCycles(String(variant.cycles));
    setBatWarrantyYears(variant.warranty_years);
  };

  const parseInverterModelsFromPayload = (
    payload: Record<string, unknown>,
    brandValue: string,
    defaultInverterType: 'String' | 'Microinversor' | 'Híbrido',
  ): ExtractedInverterDatasheetModel[] => {
    const rawList = Array.isArray(payload.inverterModels)
      ? (payload.inverterModels as Array<Record<string, unknown>>)
      : [];
    const rootType = String(payload.equipmentType ?? '').toLowerCase();
    const fallbackType: 'String' | 'Microinversor' | 'Híbrido' =
      rootType === 'micro'
        ? 'Microinversor'
        : rootType === 'hibrido'
          ? 'Híbrido'
          : rootType === 'string'
            ? 'String'
            : defaultInverterType;

    return rawList
      .map((item, idx) => {
        const modelName = String(item.model ?? '').trim();
        const nominalKw = Number(Number(item.nominal_power_kw ?? 0).toFixed(2));
        if (!modelName || nominalKw < 0.2) return null;

        const rawItemType = String(item.inverter_type ?? '').toLowerCase();
        const resolvedType: 'String' | 'Microinversor' | 'Híbrido' =
          rawItemType.includes('micro')
            ? 'Microinversor'
            : rawItemType.includes('hibrid') || rawItemType.includes('híbrid')
              ? 'Híbrido'
              : rawItemType.includes('string')
                ? 'String'
                : fallbackType;

        const maxDcRaw = Number(item.max_dc_power_kw ?? 0);
        const maxDcKw =
          maxDcRaw > 0
            ? Number(maxDcRaw.toFixed(2))
            : Number(
                (nominalKw * (resolvedType === 'Microinversor' ? 1.3 : 1.4)).toFixed(2),
              );
        const mpptCount =
          Number(item.mppt_count) >= 1
            ? Math.round(Number(item.mppt_count))
            : resolvedType === 'Microinversor'
              ? 4
              : 2;
        const effPct =
          Number(item.inverter_efficiency_pct) >= 90
            ? Number(Number(item.inverter_efficiency_pct).toFixed(1))
            : resolvedType === 'Microinversor'
              ? 96.7
              : resolvedType === 'Híbrido'
                ? 97.6
                : 98.0;
        const rawV = String(item.voltage ?? '220V').toUpperCase();
        const voltage = rawV.includes('480')
          ? '480V'
          : rawV.includes('380')
            ? '380V'
            : rawV.includes('127')
              ? '127V'
              : '220V';
        const rawPhase = String(item.phase ?? '').toLowerCase();
        const phase: 'monofasico' | 'trifasico' = rawPhase.includes('tri')
          ? 'trifasico'
          : 'monofasico';
        const warrantyYears =
          Number(item.warranty_years) >= 2
            ? Math.round(Number(item.warranty_years))
            : resolvedType === 'Microinversor'
              ? 12
              : resolvedType === 'Híbrido'
                ? 5
                : 10;

        const alreadyExists = Boolean(
          findExistingDuplicateInverter(
            brandValue,
            modelName,
            nominalKw,
            invertersCatalog,
          ),
        );

        return {
          key: `ds-inv-${idx}-${nominalKw}-${modelName.slice(0, 12)}`,
          model: modelName,
          inverter_type: resolvedType,
          nominal_power_kw: nominalKw,
          max_dc_power_kw: maxDcKw,
          mppt_count: mpptCount,
          inverter_efficiency_pct: effPct,
          voltage,
          phase,
          warranty_years: warrantyYears,
          notes:
            typeof item.notes === 'string' && item.notes.trim()
              ? item.notes.trim()
              : undefined,
          selected: !alreadyExists,
          alreadyExists,
        } as ExtractedInverterDatasheetModel;
      })
      .filter((item): item is ExtractedInverterDatasheetModel => item !== null);
  };

  const parseBatteryModelsFromPayload = (
    payload: Record<string, unknown>,
    brandValue: string,
  ): ExtractedBatteryDatasheetModel[] => {
    const rawList = Array.isArray(payload.batteryModels)
      ? (payload.batteryModels as Array<Record<string, unknown>>)
      : [];

    return rawList
      .map((item, idx) => {
        const modelName = String(item.model ?? '').trim();
        const capKwh = Number(Number(item.capacity_kwh ?? 0).toFixed(2));
        if (!modelName || capKwh < 0.3) return null;

        const voltageV =
          Number(item.battery_voltage_v) >= 10
            ? Number(Number(item.battery_voltage_v).toFixed(1))
            : 51.2;
        const chemRaw = String(item.battery_chemistry ?? '').trim();
        const chemistry =
          BATTERY_CHEMISTRIES.find(
            (c) => c.toLowerCase() === chemRaw.toLowerCase(),
          ) ??
          (voltageV >= 100 ? 'LiFePO4 Alta Tensão (HV)' : 'LiFePO4 (Lítio)');
        const isLeadAcid = chemistry.includes('Estacionária');
        const dodPct =
          Number(item.dod_pct) >= 40 && Number(item.dod_pct) <= 100
            ? Math.round(Number(item.dod_pct))
            : isLeadAcid
              ? 50
              : 90;
        const cycles =
          Number(item.cycles) >= 300
            ? Math.round(Number(item.cycles))
            : isLeadAcid
              ? 1000
              : 6000;
        const warrantyYears =
          Number(item.warranty_years) >= 1
            ? Math.round(Number(item.warranty_years))
            : isLeadAcid
              ? 2
              : 10;

        const alreadyExists = Boolean(
          findExistingDuplicateBattery(
            brandValue,
            modelName,
            capKwh,
            batteriesCatalog,
          ),
        );

        return {
          key: `ds-bat-${idx}-${capKwh}-${modelName.slice(0, 12)}`,
          model: modelName,
          capacity_kwh: capKwh,
          battery_voltage_v: voltageV,
          battery_chemistry: chemistry,
          dod_pct: dodPct,
          cycles,
          warranty_years: warrantyYears,
          notes:
            typeof item.notes === 'string' && item.notes.trim()
              ? item.notes.trim()
              : undefined,
          selected: !alreadyExists,
          alreadyExists,
        } as ExtractedBatteryDatasheetModel;
      })
      .filter((item): item is ExtractedBatteryDatasheetModel => item !== null);
  };

  const handleInverterDatasheetChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const inferredMime = resolveDatasheetMimeType(file);
    if (!ACCEPTED_DATASHEET_MIME_TYPES.has(inferredMime)) {
      setInvDatasheetNotice({
        type: 'error',
        message: 'Formato não suportado. Anexe o datasheet em PDF, JPG, PNG ou WEBP.',
      });
      return;
    }

    if (file.size > MAX_DATASHEET_READ_BYTES) {
      setInvDatasheetNotice({
        type: 'error',
        message: 'Arquivo excede o limite de 10 MB para leitura do datasheet.',
      });
      return;
    }

    setInvDatasheetReading(true);
    setInvDatasheetNotice(null);
    setInvDatasheetInverters([]);
    setInvDatasheetBatteries([]);
    setShowInvDatasheetModal(false);

    try {
      const prepared = await prepareDatasheetUploadData(file, inferredMime);
      const canEmbed = prepared.sizeBytes <= MAX_DATASHEET_EMBED_BYTES;

      setInvDatasheet({
        name: file.name,
        mimeType: prepared.mimeType,
        sizeBytes: prepared.sizeBytes,
        dataUrl: canEmbed ? prepared.dataUrl : undefined,
      });

      const categoryHint =
        invType === 'Microinversor'
          ? 'micro'
          : invType === 'Híbrido' || isHybrid
            ? 'hibrido'
            : 'string';

      const response = await fetch(equipmentDatasheetAnalyzeEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: prepared.mimeType,
          base64Data: prepared.dataUrl,
          categoryHint,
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
            : 'Datasheet anexado, mas não foi possível preencher os dados automaticamente. Preencha os campos abaixo e salve normalmente.';
        setInvDatasheetNotice({ type: 'warning', message: errMsg });
        return;
      }

      const rawBrandStr =
        typeof payload.brand === 'string' ? payload.brand.trim() : '';
      const rawDistStr =
        typeof payload.distributor === 'string' ? payload.distributor.trim() : '';

      const brandMatch = matchRegisteredBrand(rawBrandStr, allEquipmentBrands);
      const supplierMatch = matchRegisteredSupplier(
        rawDistStr || undefined,
        rawBrandStr || undefined,
        suppliers,
        existingDistributorNames,
      );

      if (brandMatch.value) {
        setInvBrand(brandMatch.value);
        setInvBrandMatchedFromSystem(brandMatch.matched);
      } else {
        setInvBrandMatchedFromSystem(false);
      }

      if (supplierMatch.name) {
        setInvDistributor(supplierMatch.name);
        setInvSupplierId(supplierMatch.supplierId);
        setInvSupplierMatchedFromSystem(supplierMatch.matched);
      } else {
        setInvSupplierId(undefined);
        setInvSupplierMatchedFromSystem(false);
      }

      const parsedInverters = parseInverterModelsFromPayload(
        payload,
        brandMatch.value,
        invType,
      );
      const parsedBatteries = parseBatteryModelsFromPayload(
        payload,
        brandMatch.value,
      );

      if (parsedInverters.length === 0 && parsedBatteries.length === 0) {
        const isModuleFile = String(payload.equipmentType ?? '').toLowerCase() === 'modulo';
        setInvDatasheetNotice({
          type: 'warning',
          message: isModuleFile
            ? 'Este arquivo parece ser um datasheet de placa fotovoltaica. Anexe-o no Passo 1 (Módulos) ou envie o datasheet de um inversor, microinversor, híbrido ou bateria.'
            : 'Não foi possível identificar modelos de inversor ou bateria neste datasheet. Você pode preencher os campos manualmente e salvar.',
        });
        return;
      }

      setInvDatasheetInverters(parsedInverters);
      setInvDatasheetBatteries(parsedBatteries);

      if (parsedInverters.length > 0) {
        const primaryInv =
          parsedInverters.find((v) => !v.alreadyExists) ??
          parsedInverters[parsedInverters.length - 1];
        applyInverterVariantToSingleForm(
          primaryInv,
          brandMatch.value,
          brandMatch.matched,
        );
      }

      if (parsedBatteries.length > 0) {
        const primaryBat =
          parsedBatteries.find((b) => !b.alreadyExists) ??
          parsedBatteries[parsedBatteries.length - 1];
        applyBatteryVariantToSingleForm(
          primaryBat,
          brandMatch.value,
          brandMatch.matched,
        );
      }

      const matchHints: string[] = [];
      if (brandMatch.matched && brandMatch.value) {
        matchHints.push(`fabricante vinculado ao cadastro "${brandMatch.value}"`);
      }
      if (supplierMatch.matched && supplierMatch.name) {
        matchHints.push(`fornecedor vinculado "${supplierMatch.name}"`);
      }
      const matchHintText =
        matchHints.length > 0 ? ` (${matchHints.join(' · ')})` : '';
      const embedNote = canEmbed
        ? ''
        : ' Arquivo acima de 2,2 MB: os dados técnicos serão salvos com a referência do datasheet.';

      const totalDetected = parsedInverters.length + parsedBatteries.length;

      if (parsedBatteries.length > 0) {
        setShowInvDatasheetModal(true);
        const summaryParts: string[] = [];
        if (parsedInverters.length > 0) {
          summaryParts.push(
            `${parsedInverters.length} ${parsedInverters.length === 1 ? 'inversor' : 'inversores'}`,
          );
        }
        summaryParts.push(
          `${parsedBatteries.length} ${parsedBatteries.length === 1 ? 'bateria' : 'baterias'}`,
        );
        setInvDatasheetNotice({
          type: 'success',
          message: `Foram encontrados ${summaryParts.join(' e ')} neste datasheet${matchHintText}. Selecione no quadro quais equipamentos deseja cadastrar no banco.${embedNote}`,
          modelsCount: totalDetected,
        });
      } else if (parsedInverters.length > 1) {
        setShowInvDatasheetModal(true);
        setInvDatasheetNotice({
          type: 'success',
          message: `Foram encontrados ${parsedInverters.length} modelos de inversor neste datasheet${matchHintText}. Selecione no quadro quais modelos deseja cadastrar no banco.${embedNote}`,
          modelsCount: parsedInverters.length,
        });
      } else {
        const firstNote = parsedInverters[0]?.notes
          ? ` (${parsedInverters[0].notes})`
          : '';
        setInvDatasheetNotice({
          type: 'success',
          message: `Dados técnicos preenchidos a partir do datasheet${firstNote}${matchHintText}. Confira os valores antes de salvar.${embedNote}`,
        });
      }
    } catch {
      setInvDatasheetNotice({
        type: 'warning',
        message:
          'Datasheet anexado, mas houve falha de conexão ao ler o arquivo automaticamente. Você pode preencher os campos manualmente e salvar.',
      });
    } finally {
      setInvDatasheetReading(false);
    }
  };

  const handleSaveSelectedInverterDatasheetModels = async () => {
    const brandInput = invBrand.trim();
    if (!brandInput) return;

    const brandMatch = matchRegisteredBrand(brandInput, allEquipmentBrands);
    const finalBrand = brandMatch.value;

    const selectedInvs = invDatasheetInverters.filter(
      (v) =>
        v.selected &&
        !findExistingDuplicateInverter(
          finalBrand,
          v.model,
          v.nominal_power_kw,
          invertersCatalog,
        ),
    );
    const selectedBats = invDatasheetBatteries.filter(
      (b) =>
        b.selected &&
        !findExistingDuplicateBattery(
          finalBrand,
          b.model,
          b.capacity_kwh,
          batteriesCatalog,
        ),
    );

    const totalSelected = selectedInvs.length + selectedBats.length;
    if (totalSelected === 0) return;

    const rawDist = invDistributor.trim();
    const supplierMatch = rawDist
      ? matchRegisteredSupplier(rawDist, undefined, suppliers, existingDistributorNames)
      : { name: '', supplierId: invSupplierId, matched: false };
    const finalDistributor = supplierMatch.name || rawDist;
    const finalSupplierId = supplierMatch.supplierId ?? invSupplierId;

    setSavingInvBatch(true);
    try {
      const baseTs = Date.now();
      const canEmbedOnAll =
        Boolean(invDatasheet?.dataUrl) &&
        (invDatasheet?.sizeBytes ?? 0) * totalSelected <= MAX_DATASHEET_EMBED_BYTES;

      let itemIndex = 0;
      const itemsToSave: OrnerStockItem[] = [];

      for (const variant of selectedInvs) {
        const shouldAttachDataUrl =
          Boolean(invDatasheet?.dataUrl) && (canEmbedOnAll || itemIndex === 0);
        const nominalKw = Math.max(0.3, variant.nominal_power_kw);
        const maxDcKw = Math.max(nominalKw, variant.max_dc_power_kw);
        const skuPrefix =
          variant.inverter_type === 'Microinversor'
            ? 'MIC'
            : variant.inverter_type === 'Híbrido'
              ? 'HIB'
              : 'STR';

        itemsToSave.push({
          id: `inv-custom-${baseTs}-${itemIndex}`,
          category: 'inversor',
          brand: finalBrand,
          model: variant.model.trim() || `${variant.inverter_type} ${nominalKw}kW`,
          sku: `CUSTOM-${skuPrefix}-${nominalKw}KW`,
          ...(finalSupplierId ? { supplier_id: finalSupplierId } : {}),
          quantity: 50,
          unit_cost: Math.round(
            nominalKw *
              (variant.inverter_type === 'Híbrido'
                ? 1350
                : variant.inverter_type === 'Microinversor'
                  ? 850
                  : 720),
          ),
          inverter_type: variant.inverter_type,
          nominal_power_kw: nominalKw,
          max_dc_power_kw: maxDcKw,
          mppt_count: Math.max(1, Math.round(variant.mppt_count)),
          inverter_efficiency_pct: variant.inverter_efficiency_pct,
          voltage: variant.voltage,
          phase: variant.phase,
          warranty_years: variant.warranty_years,
          distributors: finalDistributor ? [finalDistributor] : ['Cadastro manual'],
          catalog_source: 'custom',
          ...(invDatasheet
            ? {
                datasheet_name: invDatasheet.name,
                datasheet_mime: invDatasheet.mimeType,
                datasheet_size_bytes: invDatasheet.sizeBytes,
                ...(shouldAttachDataUrl
                  ? { datasheet_data_url: invDatasheet.dataUrl }
                  : {}),
              }
            : {}),
        });
        itemIndex += 1;
      }

      for (const variant of selectedBats) {
        const shouldAttachDataUrl =
          Boolean(invDatasheet?.dataUrl) && (canEmbedOnAll || itemIndex === 0);
        const capKwh = Math.max(0.5, variant.capacity_kwh);

        itemsToSave.push({
          id: `bat-custom-${baseTs}-${itemIndex}`,
          category: 'bateria',
          brand: finalBrand,
          model: variant.model.trim() || `Bateria ${capKwh} kWh`,
          sku: `CUSTOM-BAT-${capKwh}KWH`,
          ...(finalSupplierId ? { supplier_id: finalSupplierId } : {}),
          quantity: 20,
          unit_cost: Math.round(capKwh * 1350),
          capacity_kwh: capKwh,
          battery_voltage_v: variant.battery_voltage_v,
          battery_chemistry: variant.battery_chemistry,
          dod_pct: variant.dod_pct,
          cycles: variant.cycles,
          warranty_years: variant.warranty_years,
          distributors: finalDistributor ? [finalDistributor] : ['Cadastro manual'],
          catalog_source: 'custom',
          ...(invDatasheet
            ? {
                datasheet_name: invDatasheet.name,
                datasheet_mime: invDatasheet.mimeType,
                datasheet_size_bytes: invDatasheet.sizeBytes,
                ...(shouldAttachDataUrl
                  ? { datasheet_data_url: invDatasheet.dataUrl }
                  : {}),
              }
            : {}),
        });
        itemIndex += 1;
      }

      if (onAddEquipments) {
        await onAddEquipments(itemsToSave);
      } else {
        for (const item of itemsToSave) {
          await onAddEquipment(item);
        }
      }

      resetInverterForm();
      setShowAddInverter(false);
    } finally {
      setSavingInvBatch(false);
    }
  };

  const invSingleFormDuplicate = useMemo(
    () =>
      findExistingDuplicateInverter(
        invBrand,
        invModel,
        Number(invPowerKw) || 0,
        invertersCatalog,
      ),
    [invBrand, invModel, invPowerKw, invertersCatalog],
  );

  const handleSaveNewInverter = async (e: FormEvent) => {
    e.preventDefault();
    const rawBrand = invBrand.trim();
    const model = invModel.trim();
    const nominalKw = Math.max(
      0.3,
      Number(invPowerKw) || (invType === 'Microinversor' ? 2.0 : 5.0),
    );
    if (!rawBrand || !model) return;

    const brandMatch = matchRegisteredBrand(rawBrand, allInverterBrands);
    const brand = brandMatch.value;
    if (findExistingDuplicateInverter(brand, model, nominalKw, invertersCatalog)) {
      return;
    }

    setSavingItem(true);
    try {
      const maxDcKw = Number(invMaxDcKw) || Number((nominalKw * 1.4).toFixed(2));
      const channels = Math.max(
        1,
        Math.round(Number(invChannels) || (invType === 'Microinversor' ? 4 : 2)),
      );
      const eff =
        Number(invEff) ||
        (invType === 'Microinversor' ? 96.7 : invType === 'Híbrido' ? 97.6 : 98.0);
      const rawDist = invDistributor.trim();
      const supplierMatch = rawDist
        ? matchRegisteredSupplier(rawDist, undefined, suppliers, existingDistributorNames)
        : { name: '', supplierId: invSupplierId, matched: false };
      const distributor = supplierMatch.name || rawDist;
      const resolvedSupplierId = supplierMatch.supplierId ?? invSupplierId;

      const newInverter: OrnerStockItem = {
        id: `inv-custom-${Date.now()}`,
        category: 'inversor',
        brand,
        model,
        sku: `CUSTOM-${invType === 'Microinversor' ? 'MIC' : invType === 'Híbrido' ? 'HIB' : 'STR'}-${nominalKw}KW`,
        ...(resolvedSupplierId ? { supplier_id: resolvedSupplierId } : {}),
        quantity: 50,
        unit_cost: Math.round(
          nominalKw *
            (invType === 'Híbrido' ? 1350 : invType === 'Microinversor' ? 850 : 720),
        ),
        inverter_type: invType,
        nominal_power_kw: nominalKw,
        max_dc_power_kw: maxDcKw,
        mppt_count: channels,
        inverter_efficiency_pct: eff,
        voltage: invVoltage,
        phase: invPhase,
        warranty_years:
          invWarrantyYears ||
          (invType === 'Microinversor' ? 12 : invType === 'Híbrido' ? 5 : 10),
        distributors: distributor ? [distributor] : ['Cadastro manual'],
        catalog_source: 'custom',
        ...(invDatasheet
          ? {
              datasheet_name: invDatasheet.name,
              datasheet_mime: invDatasheet.mimeType,
              datasheet_size_bytes: invDatasheet.sizeBytes,
              ...(invDatasheet.dataUrl
                ? { datasheet_data_url: invDatasheet.dataUrl }
                : {}),
            }
          : {}),
      };

      await onAddEquipment(newInverter);
      resetInverterForm();
      setShowAddInverter(false);
    } finally {
      setSavingItem(false);
    }
  };

  const handleBatteryDatasheetChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const inferredMime = resolveDatasheetMimeType(file);
    if (!ACCEPTED_DATASHEET_MIME_TYPES.has(inferredMime)) {
      setBatDatasheetNotice({
        type: 'error',
        message: 'Formato não suportado. Anexe o datasheet em PDF, JPG, PNG ou WEBP.',
      });
      return;
    }

    if (file.size > MAX_DATASHEET_READ_BYTES) {
      setBatDatasheetNotice({
        type: 'error',
        message: 'Arquivo excede o limite de 10 MB para leitura do datasheet.',
      });
      return;
    }

    setBatDatasheetReading(true);
    setBatDatasheetNotice(null);
    setBatDatasheetModels([]);
    setShowBatDatasheetModal(false);

    try {
      const prepared = await prepareDatasheetUploadData(file, inferredMime);
      const canEmbed = prepared.sizeBytes <= MAX_DATASHEET_EMBED_BYTES;

      setBatDatasheet({
        name: file.name,
        mimeType: prepared.mimeType,
        sizeBytes: prepared.sizeBytes,
        dataUrl: canEmbed ? prepared.dataUrl : undefined,
      });

      const response = await fetch(equipmentDatasheetAnalyzeEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: prepared.mimeType,
          base64Data: prepared.dataUrl,
          categoryHint: 'bateria',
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
            : 'Datasheet anexado, mas não foi possível preencher os dados automaticamente. Preencha os campos abaixo e salve normalmente.';
        setBatDatasheetNotice({ type: 'warning', message: errMsg });
        return;
      }

      const rawBrandStr =
        typeof payload.brand === 'string' ? payload.brand.trim() : '';
      const rawDistStr =
        typeof payload.distributor === 'string' ? payload.distributor.trim() : '';

      const brandMatch = matchRegisteredBrand(rawBrandStr, allEquipmentBrands);
      const supplierMatch = matchRegisteredSupplier(
        rawDistStr || undefined,
        rawBrandStr || undefined,
        suppliers,
        existingDistributorNames,
      );

      if (brandMatch.value) {
        setBatBrand(brandMatch.value);
        setBatBrandMatchedFromSystem(brandMatch.matched);
      } else {
        setBatBrandMatchedFromSystem(false);
      }

      if (supplierMatch.name) {
        setBatDistributor(supplierMatch.name);
        setBatSupplierId(supplierMatch.supplierId);
        setBatSupplierMatchedFromSystem(supplierMatch.matched);
      } else {
        setBatSupplierId(undefined);
        setBatSupplierMatchedFromSystem(false);
      }

      const parsedBatteries = parseBatteryModelsFromPayload(
        payload,
        brandMatch.value,
      );

      if (parsedBatteries.length === 0) {
        setBatDatasheetNotice({
          type: 'warning',
          message:
            'Não foi possível identificar modelos de bateria neste datasheet. Você pode preencher os campos manualmente e salvar.',
        });
        return;
      }

      setBatDatasheetModels(parsedBatteries);

      const primaryBat =
        parsedBatteries.find((b) => !b.alreadyExists) ??
        parsedBatteries[parsedBatteries.length - 1];
      applyBatteryVariantToSingleForm(
        primaryBat,
        brandMatch.value,
        brandMatch.matched,
      );

      const matchHints: string[] = [];
      if (brandMatch.matched && brandMatch.value) {
        matchHints.push(`fabricante vinculado ao cadastro "${brandMatch.value}"`);
      }
      if (supplierMatch.matched && supplierMatch.name) {
        matchHints.push(`fornecedor vinculado "${supplierMatch.name}"`);
      }
      const matchHintText =
        matchHints.length > 0 ? ` (${matchHints.join(' · ')})` : '';
      const embedNote = canEmbed
        ? ''
        : ' Arquivo acima de 2,2 MB: os dados técnicos serão salvos com a referência do datasheet.';

      if (parsedBatteries.length > 1) {
        setShowBatDatasheetModal(true);
        setBatDatasheetNotice({
          type: 'success',
          message: `Foram encontrados ${parsedBatteries.length} modelos de bateria neste datasheet${matchHintText}. Selecione no quadro quais modelos deseja cadastrar no banco.${embedNote}`,
          modelsCount: parsedBatteries.length,
        });
      } else {
        const firstNote = parsedBatteries[0]?.notes
          ? ` (${parsedBatteries[0].notes})`
          : '';
        setBatDatasheetNotice({
          type: 'success',
          message: `Dados técnicos preenchidos a partir do datasheet${firstNote}${matchHintText}. Confira os valores antes de salvar.${embedNote}`,
        });
      }
    } catch {
      setBatDatasheetNotice({
        type: 'warning',
        message:
          'Datasheet anexado, mas houve falha de conexão ao ler o arquivo automaticamente. Você pode preencher os campos manualmente e salvar.',
      });
    } finally {
      setBatDatasheetReading(false);
    }
  };

  const handleSaveSelectedBatteryDatasheetModels = async () => {
    const brandInput = batBrand.trim();
    if (!brandInput) return;

    const brandMatch = matchRegisteredBrand(brandInput, allEquipmentBrands);
    const finalBrand = brandMatch.value;
    const selectedModels = batDatasheetModels.filter(
      (b) =>
        b.selected &&
        !findExistingDuplicateBattery(
          finalBrand,
          b.model,
          b.capacity_kwh,
          batteriesCatalog,
        ),
    );
    if (selectedModels.length === 0) return;

    const rawDist = batDistributor.trim();
    const supplierMatch = rawDist
      ? matchRegisteredSupplier(rawDist, undefined, suppliers, existingDistributorNames)
      : { name: '', supplierId: batSupplierId, matched: false };
    const finalDistributor = supplierMatch.name || rawDist;
    const finalSupplierId = supplierMatch.supplierId ?? batSupplierId;

    setSavingBatBatch(true);
    try {
      const baseTs = Date.now();
      const canEmbedOnAll =
        Boolean(batDatasheet?.dataUrl) &&
        (batDatasheet?.sizeBytes ?? 0) * selectedModels.length <=
          MAX_DATASHEET_EMBED_BYTES;

      const itemsToSave: OrnerStockItem[] = selectedModels.map((variant, idx) => {
        const capKwh = Math.max(0.5, variant.capacity_kwh);
        const shouldAttachDataUrl =
          Boolean(batDatasheet?.dataUrl) && (canEmbedOnAll || idx === 0);

        return {
          id: `bat-custom-${baseTs}-${idx}`,
          category: 'bateria',
          brand: finalBrand,
          model: variant.model.trim() || `Bateria ${capKwh} kWh`,
          sku: `CUSTOM-BAT-${capKwh}KWH`,
          ...(finalSupplierId ? { supplier_id: finalSupplierId } : {}),
          quantity: 20,
          unit_cost: Math.round(capKwh * 1350),
          capacity_kwh: capKwh,
          battery_voltage_v: variant.battery_voltage_v,
          battery_chemistry: variant.battery_chemistry,
          dod_pct: variant.dod_pct,
          cycles: variant.cycles,
          warranty_years: variant.warranty_years,
          distributors: finalDistributor ? [finalDistributor] : ['Cadastro manual'],
          catalog_source: 'custom',
          ...(batDatasheet
            ? {
                datasheet_name: batDatasheet.name,
                datasheet_mime: batDatasheet.mimeType,
                datasheet_size_bytes: batDatasheet.sizeBytes,
                ...(shouldAttachDataUrl
                  ? { datasheet_data_url: batDatasheet.dataUrl }
                  : {}),
              }
            : {}),
        };
      });

      if (onAddEquipments) {
        await onAddEquipments(itemsToSave);
      } else {
        for (const item of itemsToSave) {
          await onAddEquipment(item);
        }
      }

      resetBatteryForm();
      setShowAddBattery(false);
    } finally {
      setSavingBatBatch(false);
    }
  };

  const batSingleFormDuplicate = useMemo(
    () =>
      findExistingDuplicateBattery(
        batBrand,
        batModel,
        Number(batCapacityKwh) || 0,
        batteriesCatalog,
      ),
    [batBrand, batModel, batCapacityKwh, batteriesCatalog],
  );

  const handleSaveNewBattery = async (e: FormEvent) => {
    e.preventDefault();
    const rawBrand = batBrand.trim();
    const model = batModel.trim();
    const capKwh = Math.max(0.5, Number(batCapacityKwh) || 5.12);
    if (!rawBrand || !model) return;

    const brandMatch = matchRegisteredBrand(rawBrand, allEquipmentBrands);
    const brand = brandMatch.value;
    if (findExistingDuplicateBattery(brand, model, capKwh, batteriesCatalog)) {
      return;
    }

    setSavingItem(true);
    try {
      const voltageV = Number(batVoltageV) || 51.2;
      const dodPct = Math.min(100, Math.max(50, Number(batDodPct) || 90));
      const cycles = Math.max(500, Math.round(Number(batCycles) || 6000));
      const rawDist = batDistributor.trim();
      const supplierMatch = rawDist
        ? matchRegisteredSupplier(rawDist, undefined, suppliers, existingDistributorNames)
        : { name: '', supplierId: batSupplierId, matched: false };
      const distributor = supplierMatch.name || rawDist;
      const resolvedSupplierId = supplierMatch.supplierId ?? batSupplierId;

      const newBattery: OrnerStockItem = {
        id: `bat-custom-${Date.now()}`,
        category: 'bateria',
        brand,
        model,
        sku: `CUSTOM-BAT-${capKwh}KWH`,
        ...(resolvedSupplierId ? { supplier_id: resolvedSupplierId } : {}),
        quantity: 20,
        unit_cost: Math.round(capKwh * 1350),
        capacity_kwh: capKwh,
        battery_voltage_v: voltageV,
        battery_chemistry: batChemistry,
        dod_pct: dodPct,
        cycles,
        warranty_years:
          batWarrantyYears || (batChemistry.includes('Estacionária') ? 2 : 10),
        distributors: distributor ? [distributor] : ['Cadastro manual'],
        catalog_source: 'custom',
        ...(batDatasheet
          ? {
              datasheet_name: batDatasheet.name,
              datasheet_mime: batDatasheet.mimeType,
              datasheet_size_bytes: batDatasheet.sizeBytes,
              ...(batDatasheet.dataUrl
                ? { datasheet_data_url: batDatasheet.dataUrl }
                : {}),
            }
          : {}),
      };

      await onAddEquipment(newBattery);
      resetBatteryForm();
      setShowAddBattery(false);
    } finally {
      setSavingItem(false);
    }
  };

  const fdiBarWidth = Math.min(100, Math.max(8, (result.fdiRatioPct / 160) * 100));
  const fdiStyles = getFdiMeta(result.fdiRatioPct);

  const inputBase =
    'w-full h-8 px-2.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-md focus:outline-none focus:border-orange-600';

  const getDistributorLabel = (item: OrnerStockItem) => {
    if (item.distributors && item.distributors.length > 0) return item.distributors[0];
    const sup = suppliers.find((s) => s.id === item.supplier_id);
    return sup?.name ?? 'Catálogo';
  };

  const subSteps: { id: EquipmentSubStep; num: number; label: string }[] = isHybrid
    ? [
        { id: 'modulo', num: 1, label: 'Módulo (placa)' },
        { id: 'inversor', num: 2, label: 'Inversor / Microinversor' },
        { id: 'bateria', num: 3, label: 'Bateria (híbrido)' },
        { id: 'resumo', num: 4, label: 'Confirmação e geração' },
      ]
    : [
        { id: 'modulo', num: 1, label: 'Módulo (placa)' },
        { id: 'inversor', num: 2, label: 'Inversor / Microinversor' },
        { id: 'resumo', num: 3, label: 'Confirmação e geração' },
      ];

  const hasDefinedModules = result.moduleCount > 0;
  const hasDefinedInverters = result.inverterQty > 0 && hasDefinedModules;
  const currentStepIndex = subSteps.findIndex((s) => s.id === subStep);
  const currentStepObj = subSteps[currentStepIndex] ?? subSteps[0];
  const isSelectionSubStep = subStep !== 'resumo';

  return (
    <div className="space-y-4">
      {/* Trilha limpa de sub-etapas (oculta no modo consulta para ir direto ao resumo do kit escolhido) */}
      {!readOnly && (
        <nav
          aria-label="Etapas de seleção de equipamentos"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1.5 flex items-center gap-1 overflow-x-auto"
        >
          {subSteps.map((step, idx) => {
            const active = subStep === step.id;
            const completed =
              (step.id === 'modulo' && hasDefinedModules) ||
              (step.id === 'inversor' && hasDefinedInverters) ||
              (step.id === 'bateria' && isHybrid && Boolean(selectedBattery) && result.batteryQty > 0);

            return (
              <div key={step.id} className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setSubStep(step.id)}
                  className={`inline-flex items-center gap-2 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-orange-50 dark:bg-orange-950/40 text-orange-800 dark:text-orange-300 font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full inline-flex items-center justify-center text-[11px] font-semibold transition-colors ${
                      active
                        ? 'bg-orange-700 text-white'
                        : completed
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {completed && !active ? <Check className="w-3 h-3" /> : step.num}
                  </span>
                  <span>{step.label}</span>
                </button>
                {idx < subSteps.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="text-slate-300 dark:text-slate-700 text-xs px-0.5 select-none"
                  >
                    /
                  </span>
                )}
              </div>
            );
          })}
        </nav>
      )}

      {/* Layout em 2 colunas durante a seleção: Lista em cartões (esq.) + Kit do orçamento fixo (dir.) */}
      {isSelectionSubStep && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-8 space-y-4">
      {/* ===================================================================== */}
      {/* PASSO 1: ESCOLHA DA PLACA (CARTÕES SELECIONÁVEIS)                     */}
      {/* ===================================================================== */}
      {subStep === 'modulo' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-visible">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Passo {currentStepObj.num} de {subSteps.length} · Escolha o módulo fotovoltaico
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {result.requiredPowerKwp > 0 ? (
                  <>
                    Meta sugerida pelo consumo:{' '}
                    <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                      {formatNumber(result.requiredPowerKwp, 2)} kWp
                    </span>
                    {' · '}Clique em uma placa e ajuste a quantidade se precisar
                  </>
                ) : (
                  'Selecione a placa abaixo e informe a quantidade desejada neste orçamento'
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {formState.sizingMode === 'modules' && result.requiredPowerKwp > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onChange((prev) => ({
                      ...prev,
                      sizingMode: 'consumption',
                    }))
                  }
                  className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Usar qtd. automática
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAddModule((prev) => !prev)}
                className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md hover:border-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                {showAddModule ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                {showAddModule ? 'Fechar cadastro' : 'Cadastrar nova placa'}
              </button>
            </div>
          </div>

          {showAddModule && (
            <form
              onSubmit={handleSaveNewModule}
              className="p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div>
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Cadastrar novo modelo de placa
                  </span>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Salvo no banco de dados para reutilizar em futuros orçamentos e selecionado automaticamente
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={modDatasheetInputRef}
                    type="file"
                    accept=".pdf,image/jpeg,image/png,image/webp"
                    onChange={handleModuleDatasheetChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={modDatasheetReading}
                    onClick={() => modDatasheetInputRef.current?.click()}
                    className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-orange-600 hover:text-orange-700 dark:hover:text-orange-400 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
                  >
                    {modDatasheetReading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-600" />
                    ) : (
                      <FileUp className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                    )}
                    {modDatasheetReading
                      ? 'Lendo datasheet...'
                      : modDatasheet
                        ? 'Trocar datasheet'
                        : 'Anexar datasheet'}
                  </button>
                </div>
              </div>

              {modDatasheet && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Paperclip className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400 shrink-0" />
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {modDatasheet.name}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                      {formatFileSize(modDatasheet.sizeBytes)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {modDatasheet.dataUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewDatasheet({
                            title:
                              `${modBrand.trim()} ${modModel.trim()}`.trim() ||
                              'Datasheet do módulo',
                            fileName: modDatasheet.name,
                            mimeType: modDatasheet.mimeType,
                            dataUrl: modDatasheet.dataUrl!,
                            sizeBytes: modDatasheet.sizeBytes,
                          })
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-orange-700 dark:text-orange-400 hover:underline"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Visualizar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setModDatasheet(null);
                        setModDatasheetNotice(null);
                      }}
                      aria-label="Remover datasheet anexado"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400"
                    >
                      <X className="w-3.5 h-3.5" />
                      Remover
                    </button>
                  </div>
                </div>
              )}

              {modDatasheetNotice && (
                <div
                  className={`px-3 py-2.5 rounded-md border text-xs space-y-2 ${
                    modDatasheetNotice.type === 'success'
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-900 dark:text-emerald-200'
                      : modDatasheetNotice.type === 'warning'
                        ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200'
                        : 'bg-red-50/80 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-900 dark:text-red-200'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {modDatasheetNotice.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{modDatasheetNotice.message}</span>
                  </div>
                  {modDatasheetModels.length > 1 && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5 pl-6">
                      <button
                        type="button"
                        onClick={() => setShowDatasheetModelsModal(true)}
                        className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors"
                      >
                        Selecionar modelos do datasheet ({modDatasheetModels.length})
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Fabricante *
                    </label>
                    {modBrandMatchedFromSystem && (
                      <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                        Cadastro do sistema
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    required
                    list="registered-module-brands-list"
                    placeholder="Ex.: Jinko, Canadian, DMEGC"
                    value={modBrand}
                    onChange={(e) => {
                      setModBrand(e.target.value);
                      setModBrandMatchedFromSystem(false);
                    }}
                    className={inputBase}
                  />
                  <datalist id="registered-module-brands-list">
                    {moduleBrands.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Modelo *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex.: Tiger Neo 610W"
                    value={modModel}
                    onChange={(e) => setModModel(e.target.value)}
                    className={inputBase}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Potência (Wp) *
                  </label>
                  <input
                    type="number"
                    required
                    min="100"
                    max="1000"
                    step="5"
                    value={modPowerWp}
                    onChange={(e) => setModPowerWp(e.target.value)}
                    className={`${inputBase} tabular-nums`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 items-end">
                <div className="col-span-2">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Tecnologia
                  </label>
                  <select
                    value={modTech}
                    onChange={(e) => setModTech(e.target.value)}
                    className={inputBase}
                  >
                    {MODULE_TECHNOLOGIES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Eficiência (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="15"
                    max="28"
                    value={modEff}
                    onChange={(e) => setModEff(e.target.value)}
                    className={`${inputBase} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Coef. (%/°C)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={modTempCoeff}
                    onChange={(e) => setModTempCoeff(e.target.value)}
                    className={`${inputBase} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Área (m²)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    max="4"
                    value={modArea}
                    onChange={(e) => setModArea(e.target.value)}
                    className={`${inputBase} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Peso (kg)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="10"
                    max="50"
                    value={modWeight}
                    onChange={(e) => setModWeight(e.target.value)}
                    className={`${inputBase} tabular-nums`}
                  />
                </div>
              </div>

              {singleFormDuplicate && (
                <div className="px-3 py-2.5 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <Ban className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                    <span>
                      Esta placa já está cadastrada no banco (
                      <strong>
                        {singleFormDuplicate.brand} {singleFormDuplicate.model}
                      </strong>
                      ). O cadastro duplicado está bloqueado.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      handleSelectModule(singleFormDuplicate);
                      resetModuleForm();
                      setShowAddModule(false);
                    }}
                    className="h-8 px-3 text-xs font-medium text-amber-950 dark:text-amber-100 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 hover:bg-amber-100/70 dark:hover:bg-amber-950/60 rounded-md whitespace-nowrap"
                  >
                    Selecionar placa cadastrada
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="w-full max-w-sm">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Fornecedor / Distribuidor (opcional)
                    </label>
                    {modSupplierMatchedFromSystem && (
                      <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                        Cadastro do sistema
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    list="registered-suppliers-list"
                    placeholder="Ex.: Aldo Solar, BelEnergy, WEG Solar"
                    value={modDistributor}
                    onChange={(e) => {
                      setModDistributor(e.target.value);
                      setModSupplierId(undefined);
                      setModSupplierMatchedFromSystem(false);
                    }}
                    className={inputBase}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      resetModuleForm();
                      setShowAddModule(false);
                    }}
                    className="h-9 px-3 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingItem || modDatasheetReading || Boolean(singleFormDuplicate)}
                    className="h-9 px-4 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-50 rounded-md"
                  >
                    {savingItem
                      ? 'Salvando...'
                      : singleFormDuplicate
                        ? 'Placa já cadastrada'
                        : 'Salvar e selecionar placa'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Faixa discreta de filtros do catálogo */}
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span>Pesquisar no catálogo (opcional)</span>
              <span className="tabular-nums">
                {displayedModules.length}{' '}
                {displayedModules.length === 1 ? 'modelo disponível' : 'modelos disponíveis'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="relative sm:col-span-5">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={moduleSearch}
                  onChange={(e) => setModuleSearch(e.target.value)}
                  placeholder="Filtrar por modelo, potência ou tecnologia..."
                  className={`${inputBase} pl-8`}
                />
              </div>
              <div className="sm:col-span-4">
                <BrandMultiSelect
                  ariaLabel="Filtrar fabricante do módulo"
                  options={moduleBrands}
                  selected={moduleBrandFilter}
                  onChange={setModuleBrandFilter}
                  heightClass="h-8"
                />
              </div>
              <div className="sm:col-span-3">
                <select
                  aria-label="Ordenar módulos"
                  value={moduleSort}
                  onChange={(e) =>
                    setModuleSort(e.target.value as 'power_desc' | 'power_asc' | 'eff_desc')
                  }
                  className={inputBase}
                >
                  <option value="power_desc">Maior potência (Wp)</option>
                  <option value="power_asc">Menor potência (Wp)</option>
                  <option value="eff_desc">Maior eficiência (%)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Lista de módulos em cartões com separação clara entre seleção e quantidade */}
          <div className="p-4 space-y-3">
            {displayedModules.length === 0 ? (
              <div className="py-8 px-4 text-center rounded-lg border border-dashed border-slate-300 dark:border-slate-700 space-y-2">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Nenhuma placa encontrada com os filtros atuais.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setModuleSearch('');
                    setModuleBrandFilter([]);
                  }}
                  className="text-xs font-medium text-orange-700 dark:text-orange-400 hover:underline"
                >
                  Limpar filtros
                </button>
              </div>
            ) : (
              displayedModules.map((mod) => {
                const isSelected = mod.id === selectedModule.id;
                const modWp = mod.power_wp ?? 585;
                const suggestedCount =
                  result.requiredPowerKwp > 0
                    ? Math.max(1, Math.ceil((result.requiredPowerKwp * 1000) / modWp))
                    : 0;
                const rowCount = isSelected ? result.moduleCount : suggestedCount;
                const rowKwp = (rowCount * modWp) / 1000;
                const rowArea = rowCount * (mod.area_m2 ?? 2.58) * 1.12;
                const isConfirmedSelection = isSelected && rowCount > 0;
                const isPendingSelection = isSelected && rowCount === 0;

                const resolvedDataUrl = mod.datasheet_name
                  ? mod.datasheet_data_url ||
                    modulesCatalog.find(
                      (other) =>
                        other.datasheet_data_url &&
                        other.datasheet_name === mod.datasheet_name &&
                        other.datasheet_size_bytes === mod.datasheet_size_bytes,
                    )?.datasheet_data_url
                  : undefined;

                return (
                  <div
                    key={mod.id}
                    onClick={() => {
                      if (!isSelected) handleSelectModule(mod);
                    }}
                    className={`rounded-lg border transition-colors ${
                      isConfirmedSelection
                        ? 'border-orange-500 bg-white dark:bg-slate-900 ring-1 ring-orange-500/20'
                        : isPendingSelection
                          ? 'border-amber-400 dark:border-amber-700 bg-white dark:bg-slate-900'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 cursor-pointer'
                    }`}
                  >
                    <div className="p-4 flex flex-wrap sm:flex-nowrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                            isConfirmedSelection
                              ? 'border-orange-700 bg-orange-700 text-white'
                              : isPendingSelection
                                ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50'
                                : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950'
                          }`}
                        >
                          {isConfirmedSelection && <Check className="w-3 h-3" />}
                          {isPendingSelection && (
                            <span className="w-2 h-2 rounded-full bg-amber-500" />
                          )}
                        </span>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                              {mod.brand} {mod.model}
                            </h3>
                            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                              {modWp} Wp
                            </span>
                            {isPendingSelection && (
                              <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                                · Informe a quantidade abaixo
                              </span>
                            )}
                          </div>

                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>{mod.technology ?? 'Monocristalino'}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              Ef. {formatNumber(mod.efficiency ?? 22.4, 2)}%
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              Coef. {formatNumber(mod.temp_coeff_pmax ?? -0.3, 2)}%/°C
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{getDistributorLabel(mod)}</span>
                            {mod.catalog_source === 'custom' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-orange-700 dark:text-orange-400 font-medium">
                                  Salva no banco
                                </span>
                              </>
                            )}
                            {mod.datasheet_name && (
                              <>
                                <span aria-hidden="true">·</span>
                                {resolvedDataUrl ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPreviewDatasheet({
                                        title: `${mod.brand} ${mod.model}`,
                                        fileName: mod.datasheet_name ?? 'datasheet.pdf',
                                        mimeType: mod.datasheet_mime ?? 'application/pdf',
                                        dataUrl: resolvedDataUrl,
                                        sizeBytes: mod.datasheet_size_bytes,
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:text-orange-700 dark:hover:text-orange-400 font-medium underline underline-offset-2"
                                    title={`Abrir datasheet: ${mod.datasheet_name}`}
                                  >
                                    <FileText className="w-3 h-3" />
                                    Datasheet
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                                    <FileText className="w-3 h-3" />
                                    {mod.datasheet_name}
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {!isSelected && (
                        <div className="flex items-center gap-3 shrink-0 self-center ml-8 sm:ml-0">
                          {suggestedCount > 0 && (
                            <div className="text-right text-xs tabular-nums">
                              <div className="font-semibold text-slate-800 dark:text-slate-200">
                                {suggestedCount} {suggestedCount === 1 ? 'placa' : 'placas'}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {formatNumber(rowKwp, 2)} kWp
                              </div>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSelectModule(mod);
                            }}
                            className="h-9 px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 hover:border-orange-600 hover:text-orange-700 dark:hover:text-orange-400 rounded-md transition-colors whitespace-nowrap"
                          >
                            Selecionar
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Área clara de digitação/ajuste de quantidade apenas no item selecionado */}
                    {isSelected && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="px-4 py-3 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 rounded-b-lg flex flex-wrap items-center justify-between gap-4"
                      >
                        <div className="flex flex-wrap items-center gap-3">
                          <div>
                            <label
                              htmlFor={`module-qty-${mod.id}`}
                              className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                            >
                              Quantidade de placas neste orçamento
                            </label>
                            <div className="inline-flex items-center border border-slate-300 dark:border-slate-700 rounded-md overflow-hidden bg-white dark:bg-slate-900">
                              <button
                                type="button"
                                aria-label={`Diminuir quantidade de ${mod.model}`}
                                onClick={() =>
                                  handleSelectModule(mod, Math.max(1, rowCount - 1))
                                }
                                disabled={rowCount <= 1}
                                className="w-9 h-9 inline-flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <input
                                id={`module-qty-${mod.id}`}
                                type="number"
                                min={1}
                                max={5000}
                                value={rowCount > 0 ? rowCount : ''}
                                placeholder="0"
                                onChange={(e) => {
                                  const parsed = parseInt(e.target.value, 10);
                                  if (!Number.isNaN(parsed) && parsed >= 1) {
                                    handleSelectModule(mod, Math.min(5000, parsed));
                                  }
                                }}
                                className="w-16 h-9 text-center text-sm font-semibold text-slate-900 dark:text-slate-100 bg-transparent focus:outline-none tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                              <button
                                type="button"
                                aria-label={`Aumentar quantidade de ${mod.model}`}
                                onClick={() => handleSelectModule(mod, rowCount + 1)}
                                className="w-9 h-9 inline-flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {suggestedCount > 0 && rowCount !== suggestedCount && (
                            <button
                              type="button"
                              onClick={() =>
                                onChange((prev) => ({
                                  ...prev,
                                  sizingMode: 'consumption',
                                }))
                              }
                              className="self-end h-9 px-3 text-xs font-medium text-orange-700 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/40 rounded-md transition-colors whitespace-nowrap"
                            >
                              Usar sugerida ({suggestedCount})
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-5 text-xs tabular-nums">
                          <div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Potência do sistema
                            </div>
                            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {formatNumber(rowKwp, 2)} kWp
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Área estimada
                            </div>
                            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {formatNumber(rowArea, 1)} m²
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* PASSO 2: ESCOLHA DO INVERSOR, MICROINVERSOR OU HÍBRIDO                */}
      {/* ===================================================================== */}
      {subStep === 'inversor' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-visible">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Passo {currentStepObj.num} de {subSteps.length} · Escolha o inversor ou microinversor
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {hasDefinedModules ? (
                  <>
                    Dimensionando para{' '}
                    <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                      {result.moduleCount} {result.moduleCount === 1 ? 'placa' : 'placas'} (
                      {formatNumber(result.installedPowerKwp, 2)} kWp)
                    </span>
                  </>
                ) : (
                  'Defina primeiro a topologia do sistema e escolha o modelo abaixo'
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formState.autoSelectInverter}
                  onChange={(e) =>
                    onChange((prev) => ({
                      ...prev,
                      autoSelectInverter: e.target.checked,
                      inverterId: selectedInverter.id,
                      inverterQty: result.inverterQty,
                    }))
                  }
                  className="rounded border-slate-300 dark:border-slate-600 text-orange-700 focus:ring-orange-600"
                />
                Sugestão automática
              </label>
              <button
                type="button"
                onClick={openAddInverterForm}
                className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md hover:border-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                {showAddInverter ? (
                  <X className="w-3.5 h-3.5" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                {showAddInverter
                  ? 'Fechar cadastro'
                  : isMicro
                    ? 'Cadastrar microinversor'
                    : isHybrid
                      ? 'Cadastrar inversor híbrido'
                      : 'Cadastrar inversor'}
              </button>
            </div>
          </div>

          {/* Seletor visual de tipo de sistema + filtros discretos */}
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Tipo de tecnologia do inversor
                </span>
                <span className="text-[11px] font-medium text-orange-700 dark:text-orange-400">
                  {topology === 'microinversor'
                    ? 'Microinversor selecionado'
                    : topology === 'hibrido'
                      ? 'Híbrido selecionado'
                      : 'Inversor string selecionado'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {(
                  [
                    {
                      id: 'string',
                      label: 'Inversor string',
                      hint: 'On-grid padrão',
                      Icon: Cpu,
                    },
                    {
                      id: 'microinversor',
                      label: 'Microinversor',
                      hint: 'MLPE · por módulo',
                      Icon: Sun,
                    },
                    {
                      id: 'hibrido',
                      label: 'Inversor híbrido',
                      hint: 'Com bateria',
                      Icon: BatteryCharging,
                    },
                  ] as const
                ).map(({ id, label, hint, Icon }) => {
                  const active = topology === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleTopologyChange(id)}
                      className={`group relative flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-left transition-all ${
                        active
                          ? 'bg-orange-50 dark:bg-orange-950/45 border-2 border-orange-600 dark:border-orange-500 shadow-sm ring-2 ring-orange-500/15'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:border-orange-300 dark:hover:border-orange-700 hover:bg-orange-50/30 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <span
                        className={`w-9 h-9 rounded-lg inline-flex items-center justify-center shrink-0 transition-colors ${
                          active
                            ? 'bg-orange-600 text-white shadow-xs'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 group-hover:bg-orange-100/70 group-hover:text-orange-700 dark:group-hover:bg-orange-950/60 dark:group-hover:text-orange-300'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-xs font-bold leading-tight truncate ${
                            active
                              ? 'text-orange-950 dark:text-orange-100'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {label}
                        </div>
                        <div
                          className={`text-[11px] mt-0.5 truncate ${
                            active
                              ? 'text-orange-800/85 dark:text-orange-300/90 font-medium'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {hint}
                        </div>
                      </div>
                      {active ? (
                        <CheckCircle2 className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />
                      ) : (
                        <span
                          aria-hidden="true"
                          className="w-4 h-4 rounded-full border-2 border-slate-300 dark:border-slate-600 shrink-0 group-hover:border-orange-400 transition-colors"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                id="inv-filter-phase"
                aria-label="Filtrar tipo de ligação"
                value={phaseFilter}
                onChange={(e) =>
                  setPhaseFilter(e.target.value as 'all' | 'monofasico' | 'trifasico')
                }
                className={`${inputBase} h-8`}
              >
                <option value="all">Todas as ligações</option>
                <option value="monofasico">Monofásico / Bifásico</option>
                <option value="trifasico">Trifásico</option>
              </select>

              <select
                id="inv-filter-voltage"
                aria-label="Filtrar tensão de saída"
                value={voltageFilter}
                onChange={(e) => setVoltageFilter(e.target.value)}
                className={`${inputBase} h-8`}
              >
                <option value="all">Todas as tensões</option>
                {availableVoltages.map((v) => (
                  <option key={v} value={v}>
                    Tensão {v}
                  </option>
                ))}
              </select>

              <BrandMultiSelect
                id="inv-filter-brand"
                ariaLabel="Filtrar fabricante do inversor"
                options={inverterBrands}
                selected={inverterBrandFilter}
                onChange={setInverterBrandFilter}
                heightClass="h-8"
              />
            </div>

            {isHybrid && (
              <div className="p-3 rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900 dark:text-emerald-200">
                <div className="flex items-center gap-2">
                  <BatteryCharging className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span>
                    Modo híbrido ativo: depois de escolher o inversor, avance para o passo de{' '}
                    <strong>Bateria</strong> para definir autonomia.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSubStep('bateria')}
                  className="font-semibold text-emerald-800 dark:text-emerald-300 hover:underline whitespace-nowrap"
                >
                  Ir para baterias →
                </button>
              </div>
            )}

            {result.gridCompatibilityWarning && (
              <div
                role="alert"
                className="p-3 rounded-md border border-amber-300 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/40 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200"
              >
                <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>{result.gridCompatibilityWarning}</span>
              </div>
            )}
          </div>

          {showAddInverter && (
            <form
              onSubmit={handleSaveNewInverter}
              className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div>
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Cadastrar novo inversor, microinversor ou híbrido
                  </span>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {isHybrid || invType === 'Híbrido'
                      ? 'Salvo no banco de dados para futuros orçamentos · Em sistema híbrido, também aceita datasheet de baterias'
                      : 'Salvo no banco de dados para reutilizar em futuros orçamentos e selecionado automaticamente'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={invDatasheetInputRef}
                    type="file"
                    accept=".pdf,image/jpeg,image/png,image/webp"
                    onChange={handleInverterDatasheetChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={invDatasheetReading}
                    onClick={() => invDatasheetInputRef.current?.click()}
                    className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-orange-600 hover:text-orange-700 dark:hover:text-orange-400 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
                  >
                    {invDatasheetReading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-600" />
                    ) : (
                      <FileUp className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                    )}
                    {invDatasheetReading
                      ? 'Lendo datasheet...'
                      : invDatasheet
                        ? 'Trocar datasheet'
                        : isHybrid || invType === 'Híbrido'
                          ? 'Anexar datasheet (inversor / bateria)'
                          : 'Anexar datasheet'}
                  </button>
                </div>
              </div>

              {invDatasheet && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Paperclip className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400 shrink-0" />
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {invDatasheet.name}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                      {formatFileSize(invDatasheet.sizeBytes)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {invDatasheet.dataUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewDatasheet({
                            title:
                              `${invBrand.trim()} ${invModel.trim()}`.trim() ||
                              'Datasheet do equipamento',
                            fileName: invDatasheet.name,
                            mimeType: invDatasheet.mimeType,
                            dataUrl: invDatasheet.dataUrl!,
                            sizeBytes: invDatasheet.sizeBytes,
                          })
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-orange-700 dark:text-orange-400 hover:underline"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Visualizar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setInvDatasheet(null);
                        setInvDatasheetNotice(null);
                        setInvDatasheetInverters([]);
                        setInvDatasheetBatteries([]);
                      }}
                      aria-label="Remover datasheet anexado"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400"
                    >
                      <X className="w-3.5 h-3.5" />
                      Remover
                    </button>
                  </div>
                </div>
              )}

              {invDatasheetNotice && (
                <div
                  className={`px-3 py-2.5 rounded-md border text-xs space-y-2 ${
                    invDatasheetNotice.type === 'success'
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-900 dark:text-emerald-200'
                      : invDatasheetNotice.type === 'warning'
                        ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200'
                        : 'bg-red-50/80 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-900 dark:text-red-200'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {invDatasheetNotice.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{invDatasheetNotice.message}</span>
                  </div>
                  {(invDatasheetInverters.length > 1 ||
                    invDatasheetBatteries.length > 0) && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5 pl-6">
                      <button
                        type="button"
                        onClick={() => setShowInvDatasheetModal(true)}
                        className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors"
                      >
                        Selecionar equipamentos do datasheet (
                        {invDatasheetInverters.length + invDatasheetBatteries.length})
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Tipo *
                  </label>
                  <select
                    value={invType}
                    onChange={(e) => {
                      const next = e.target.value as 'String' | 'Microinversor' | 'Híbrido';
                      setInvType(next);
                      if (next === 'Microinversor') {
                        setInvPowerKw('2.0');
                        setInvMaxDcKw('2.8');
                        setInvChannels('4');
                        setInvEff('96.7');
                        setInvWarrantyYears(12);
                        setInvPhase('monofasico');
                      } else if (next === 'Híbrido') {
                        setInvPowerKw('5.0');
                        setInvMaxDcKw('6.5');
                        setInvChannels('2');
                        setInvEff('97.6');
                        setInvWarrantyYears(5);
                      } else {
                        setInvPowerKw('5.0');
                        setInvMaxDcKw('7.5');
                        setInvChannels('2');
                        setInvEff('98.0');
                        setInvWarrantyYears(10);
                      }
                    }}
                    className={inputBase}
                  >
                    <option value="String">Inversor string</option>
                    <option value="Microinversor">Microinversor (MLPE)</option>
                    <option value="Híbrido">Inversor híbrido (com bateria)</option>
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Fabricante *
                    </label>
                    {invBrandMatchedFromSystem && (
                      <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                        Cadastro do sistema
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    required
                    list="registered-inverter-brands-list"
                    placeholder={
                      invType === 'Microinversor'
                        ? 'Ex.: Hoymiles, Deye, APsystems'
                        : invType === 'Híbrido'
                          ? 'Ex.: Deye, Growatt, GoodWe, Sungrow'
                          : 'Ex.: Growatt, Sungrow, WEG'
                    }
                    value={invBrand}
                    onChange={(e) => {
                      setInvBrand(e.target.value);
                      setInvBrandMatchedFromSystem(false);
                    }}
                    className={inputBase}
                  />
                  <datalist id="registered-inverter-brands-list">
                    {allEquipmentBrands.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Modelo *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={
                      invType === 'Microinversor'
                        ? 'Ex.: HMS-2000W-4T'
                        : invType === 'Híbrido'
                          ? 'Ex.: SUN-6K-SG03LP1-EU'
                          : 'Ex.: MIN 6000TL-X'
                    }
                    value={invModel}
                    onChange={(e) => setInvModel(e.target.value)}
                    className={inputBase}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Potência CA (kW) *
                  </label>
                  <input
                    type="number"
                    required
                    step="0.1"
                    min="0.3"
                    max="150"
                    value={invPowerKw}
                    onChange={(e) => setInvPowerKw(e.target.value)}
                    className={`${inputBase} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Máx. CC (kW)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.4"
                    max="220"
                    value={invMaxDcKw}
                    onChange={(e) => setInvMaxDcKw(e.target.value)}
                    className={`${inputBase} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {invType === 'Microinversor' ? 'Entradas *' : 'MPPTs *'}
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    max="12"
                    value={invChannels}
                    onChange={(e) => setInvChannels(e.target.value)}
                    className={`${inputBase} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Tensão
                  </label>
                  <select
                    value={invVoltage}
                    onChange={(e) => setInvVoltage(e.target.value)}
                    className={inputBase}
                  >
                    {VOLTAGE_OPTIONS.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Fase
                  </label>
                  <select
                    value={invPhase}
                    onChange={(e) =>
                      setInvPhase(e.target.value as 'monofasico' | 'trifasico')
                    }
                    className={inputBase}
                  >
                    <option value="monofasico">Mono / Bi</option>
                    <option value="trifasico">Trifásico</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Eficiência (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="90"
                    max="99.5"
                    value={invEff}
                    onChange={(e) => setInvEff(e.target.value)}
                    className={`${inputBase} tabular-nums`}
                  />
                </div>
              </div>

              {invSingleFormDuplicate && (
                <div className="px-3 py-2.5 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <Ban className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                    <span>
                      Este inversor já está cadastrado no banco (
                      <strong>
                        {invSingleFormDuplicate.brand} {invSingleFormDuplicate.model}
                      </strong>
                      ). O cadastro duplicado está bloqueado.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      handleSelectInverter(invSingleFormDuplicate, 1);
                      resetInverterForm();
                      setShowAddInverter(false);
                    }}
                    className="h-8 px-3 text-xs font-medium text-amber-950 dark:text-amber-100 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 hover:bg-amber-100/70 dark:hover:bg-amber-950/60 rounded-md whitespace-nowrap"
                  >
                    Selecionar inversor cadastrado
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="w-full max-w-sm">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Fornecedor / Distribuidor (opcional)
                    </label>
                    {invSupplierMatchedFromSystem && (
                      <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                        Cadastro do sistema
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    list="registered-suppliers-list"
                    placeholder="Ex.: BelEnergy, Aldo Solar, WEG Solar"
                    value={invDistributor}
                    onChange={(e) => {
                      setInvDistributor(e.target.value);
                      setInvSupplierId(undefined);
                      setInvSupplierMatchedFromSystem(false);
                    }}
                    className={inputBase}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      resetInverterForm();
                      setShowAddInverter(false);
                    }}
                    className="h-9 px-3 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={
                      savingItem || invDatasheetReading || Boolean(invSingleFormDuplicate)
                    }
                    className="h-9 px-4 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-50 rounded-md"
                  >
                    {savingItem
                      ? 'Salvando...'
                      : invSingleFormDuplicate
                        ? 'Inversor já cadastrado'
                        : 'Salvar e selecionar'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Lista de inversores em cartões selecionáveis */}
          <div className="p-4 space-y-3">
            {displayedInverters.length === 0 ? (
              <div className="py-8 px-4 text-center rounded-lg border border-dashed border-slate-300 dark:border-slate-700 space-y-2">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Nenhum equipamento encontrado com esses filtros. Ajuste os filtros acima ou
                  cadastre o modelo manualmente.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setPhaseFilter('all');
                    setVoltageFilter('all');
                    setInverterBrandFilter([]);
                  }}
                  className="text-xs font-medium text-orange-700 dark:text-orange-400 hover:underline"
                >
                  Limpar filtros
                </button>
              </div>
            ) : (
              displayedInverters.map((inv) => {
                const isSelected = inv.id === selectedInverter.id;
                const isRowMicro = inv.inverter_type === 'Microinversor';
                const channels = isRowMicro
                  ? getEffectiveMicroInputs(inv)
                  : Math.max(1, inv.mppt_count ?? 2);
                const nomKw = inv.nominal_power_kw ?? 5;
                const suggestedQty = isRowMicro
                  ? Math.max(1, Math.ceil(Math.max(1, result.moduleCount) / channels))
                  : Math.max(1, Math.ceil(result.installedPowerKwp / (nomKw * 1.35)));
                const rowQty = isSelected ? result.inverterQty : suggestedQty;
                const rowAcKw = nomKw * rowQty;
                const rowFdi = rowAcKw > 0 ? (result.installedPowerKwp / rowAcKw) * 100 : 0;
                const rowFdiMeta = getFdiMeta(rowFdi);
                const isConfirmedSelection = isSelected && rowQty > 0 && hasDefinedModules;

                return (
                  <div
                    key={inv.id}
                    onClick={() => {
                      if (!isSelected) handleSelectInverter(inv, suggestedQty);
                    }}
                    className={`rounded-lg border transition-colors ${
                      isConfirmedSelection
                        ? 'border-orange-500 bg-white dark:bg-slate-900 ring-1 ring-orange-500/20'
                        : isSelected
                          ? 'border-amber-400 dark:border-amber-700 bg-white dark:bg-slate-900'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 cursor-pointer'
                    }`}
                  >
                    <div className="p-4 flex flex-wrap sm:flex-nowrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                            isConfirmedSelection
                              ? 'border-orange-700 bg-orange-700 text-white'
                              : isSelected
                                ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50'
                                : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950'
                          }`}
                        >
                          {isConfirmedSelection && <Check className="w-3 h-3" />}
                          {isSelected && !isConfirmedSelection && (
                            <span className="w-2 h-2 rounded-full bg-amber-500" />
                          )}
                        </span>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                              {inv.brand} {inv.model}
                            </h3>
                            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                              {formatNumber(nomKw, 2)} kW CA
                            </span>
                          </div>

                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>
                              {inv.phase === 'trifasico' ? 'Trifásico' : 'Mono/Bifásico'}{' '}
                              {inv.voltage ?? '220V'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {isRowMicro ? `${channels} entradas` : `${channels} MPPTs`}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              Ef.{' '}
                              {formatNumber(
                                inv.inverter_efficiency_pct ?? (isRowMicro ? 96.7 : 97.8),
                                1,
                              )}
                              %
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{getDistributorLabel(inv)}</span>
                            {inv.catalog_source === 'custom' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-orange-700 dark:text-orange-400 font-medium">
                                  Salvo no banco
                                </span>
                              </>
                            )}
                            {inv.datasheet_name && (() => {
                              const resolvedInvDsUrl = resolveModuleDatasheetUrl(
                                inv,
                                invertersCatalog,
                              );
                              return (
                                <>
                                  <span aria-hidden="true">·</span>
                                  {resolvedInvDsUrl ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setPreviewDatasheet({
                                          title: `${inv.brand} ${inv.model}`,
                                          fileName: inv.datasheet_name ?? 'datasheet.pdf',
                                          mimeType: inv.datasheet_mime ?? 'application/pdf',
                                          dataUrl: resolvedInvDsUrl,
                                          sizeBytes: inv.datasheet_size_bytes,
                                        });
                                      }}
                                      className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:text-orange-700 dark:hover:text-orange-400 font-medium underline underline-offset-2"
                                      title={`Abrir datasheet: ${inv.datasheet_name}`}
                                    >
                                      <FileText className="w-3 h-3" />
                                      Datasheet
                                    </button>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                                      <FileText className="w-3 h-3" />
                                      {inv.datasheet_name}
                                    </span>
                                  )}
                                </>
                              );
                            })()}
                          </div>
                        </div>
                      </div>

                      {!isSelected && (
                        <div className="flex items-center gap-3 shrink-0 self-center ml-8 sm:ml-0">
                          {hasDefinedModules && (
                            <div className="text-right text-xs tabular-nums">
                              <div className={`font-semibold ${rowFdiMeta.text}`}>
                                FDI {formatNumber(rowFdi, 0)}% · {rowFdiMeta.label}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                Sugerido: {suggestedQty} un
                              </div>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSelectInverter(inv, suggestedQty);
                            }}
                            className="h-9 px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 hover:border-orange-600 hover:text-orange-700 dark:hover:text-orange-400 rounded-md transition-colors whitespace-nowrap"
                          >
                            Selecionar
                          </button>
                        </div>
                      )}
                    </div>

                    {isSelected && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="px-4 py-3 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 rounded-b-lg flex flex-wrap items-center justify-between gap-4"
                      >
                        <div>
                          <label
                            htmlFor={`inverter-qty-${inv.id}`}
                            className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                          >
                            {isRowMicro
                              ? 'Quantidade de microinversores'
                              : 'Quantidade de inversores'}
                          </label>
                          <div className="flex flex-wrap items-center gap-2.5">
                            <div className="inline-flex items-center border border-slate-300 dark:border-slate-700 rounded-md overflow-hidden bg-white dark:bg-slate-900">
                              <button
                                type="button"
                                aria-label={`Diminuir quantidade de ${inv.model}`}
                                onClick={() =>
                                  handleSelectInverter(inv, Math.max(1, rowQty - 1))
                                }
                                disabled={rowQty <= 1}
                                className="w-9 h-9 inline-flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <input
                                id={`inverter-qty-${inv.id}`}
                                type="number"
                                min={1}
                                max={isRowMicro ? 60 : 20}
                                value={rowQty > 0 ? rowQty : ''}
                                placeholder="0"
                                onChange={(e) => {
                                  const parsed = parseInt(e.target.value, 10);
                                  if (!Number.isNaN(parsed) && parsed >= 1) {
                                    handleSelectInverter(
                                      inv,
                                      Math.min(isRowMicro ? 60 : 20, parsed),
                                    );
                                  }
                                }}
                                className="w-14 h-9 text-center text-sm font-semibold text-slate-900 dark:text-slate-100 bg-transparent focus:outline-none tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                              <button
                                type="button"
                                aria-label={`Aumentar quantidade de ${inv.model}`}
                                onClick={() =>
                                  handleSelectInverter(
                                    inv,
                                    Math.min(isRowMicro ? 60 : 20, rowQty + 1),
                                  )
                                }
                                className="w-9 h-9 inline-flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {isRowMicro && hasDefinedModules && (
                              <span
                                className={`text-xs tabular-nums ${
                                  result.moduleCount > rowQty * channels
                                    ? 'font-medium text-amber-700 dark:text-amber-400'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {result.moduleCount > rowQty * channels
                                  ? `${result.moduleCount} placas para ${rowQty * channels} entradas (faltam ${result.moduleCount - rowQty * channels})`
                                  : `${result.moduleCount} de ${rowQty * channels} entradas`}
                              </span>
                            )}

                            {hasDefinedModules && rowQty !== suggestedQty && (
                              <button
                                type="button"
                                onClick={() => handleSelectInverter(inv, suggestedQty)}
                                className="text-xs font-medium text-orange-700 dark:text-orange-400 hover:underline whitespace-nowrap"
                              >
                                Usar sugerido ({suggestedQty})
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-5 text-xs tabular-nums">
                          <div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Potência CA total
                            </div>
                            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {formatNumber(rowAcKw, 2)} kW CA
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Relação CC/CA (FDI)
                            </div>
                            <div className={`text-sm font-semibold ${rowFdiMeta.text}`}>
                              {hasDefinedModules
                                ? `${formatNumber(rowFdi, 1)}% · ${rowFdiMeta.label}`
                                : 'Aguardando placas'}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* PASSO 3 (HÍBRIDO): BANCO DE BATERIAS E AUTONOMIA DE BACKUP            */}
      {/* ===================================================================== */}
      {subStep === 'bateria' && isHybrid && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-visible">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Passo {currentStepObj.num} de {subSteps.length} · Escolha o banco de baterias
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Informe a carga essencial e as horas de autonomia desejadas para dimensionar o banco
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddBattery((prev) => !prev)}
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md hover:border-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              {showAddBattery ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {showAddBattery ? 'Fechar cadastro' : 'Cadastrar bateria'}
            </button>
          </div>

          {/* Parâmetros de autonomia / backup + filtro de marca */}
          <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/60 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-end">
            <div>
              <label
                htmlFor="backup-load"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Carga essencial no backup (kW)
              </label>
              <input
                id="backup-load"
                type="number"
                min="0.2"
                max="50"
                step="0.1"
                value={formState.backupEssentialLoadKw ?? 1.5}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    backupEssentialLoadKw: Math.max(0.2, Number(e.target.value) || 0.5),
                  }))
                }
                className={`${inputBase} h-8 tabular-nums`}
              />
            </div>

            <div>
              <label
                htmlFor="backup-hours"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Autonomia desejada (horas)
              </label>
              <input
                id="backup-hours"
                type="number"
                min="1"
                max="48"
                step="1"
                value={formState.backupTargetHours ?? 6}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    backupTargetHours: Math.max(1, Math.round(Number(e.target.value) || 1)),
                  }))
                }
                className={`${inputBase} h-8 tabular-nums`}
              />
            </div>

            <div>
              <label
                htmlFor="bat-brand-filter"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Fabricante da bateria
              </label>
              <BrandMultiSelect
                id="bat-brand-filter"
                ariaLabel="Filtrar fabricante da bateria"
                options={batteryBrands}
                selected={batteryBrandFilter}
                onChange={setBatteryBrandFilter}
                heightClass="h-8"
              />
            </div>

            <div className="p-2.5 rounded-md bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
              <div className="text-slate-500 dark:text-slate-400">Energia útil recomendada</div>
              <div className="text-sm font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                {formatNumber(requiredUsableKwh, 1)} kWh úteis ({formatNumber(backupLoadKw, 1)} kW ×{' '}
                {backupTargetHours}h)
              </div>
            </div>
          </div>

          {/* Formulário inline para incluir modelo de bateria */}
          {showAddBattery && (
            <form
              onSubmit={handleSaveNewBattery}
              className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div>
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Cadastrar novo modelo de bateria
                  </span>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Salvo no banco de dados para reutilizar em futuros orçamentos e selecionado automaticamente
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={batDatasheetInputRef}
                    type="file"
                    accept=".pdf,image/jpeg,image/png,image/webp"
                    onChange={handleBatteryDatasheetChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={batDatasheetReading}
                    onClick={() => batDatasheetInputRef.current?.click()}
                    className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-orange-600 hover:text-orange-700 dark:hover:text-orange-400 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
                  >
                    {batDatasheetReading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-600" />
                    ) : (
                      <FileUp className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                    )}
                    {batDatasheetReading
                      ? 'Lendo datasheet...'
                      : batDatasheet
                        ? 'Trocar datasheet'
                        : 'Anexar datasheet'}
                  </button>
                </div>
              </div>

              {batDatasheet && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Paperclip className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400 shrink-0" />
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {batDatasheet.name}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                      {formatFileSize(batDatasheet.sizeBytes)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {batDatasheet.dataUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewDatasheet({
                            title:
                              `${batBrand.trim()} ${batModel.trim()}`.trim() ||
                              'Datasheet da bateria',
                            fileName: batDatasheet.name,
                            mimeType: batDatasheet.mimeType,
                            dataUrl: batDatasheet.dataUrl!,
                            sizeBytes: batDatasheet.sizeBytes,
                          })
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-orange-700 dark:text-orange-400 hover:underline"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Visualizar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setBatDatasheet(null);
                        setBatDatasheetNotice(null);
                        setBatDatasheetModels([]);
                      }}
                      aria-label="Remover datasheet anexado"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400"
                    >
                      <X className="w-3.5 h-3.5" />
                      Remover
                    </button>
                  </div>
                </div>
              )}

              {batDatasheetNotice && (
                <div
                  className={`px-3 py-2.5 rounded-md border text-xs space-y-2 ${
                    batDatasheetNotice.type === 'success'
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-900 dark:text-emerald-200'
                      : batDatasheetNotice.type === 'warning'
                        ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200'
                        : 'bg-red-50/80 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-900 dark:text-red-200'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {batDatasheetNotice.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{batDatasheetNotice.message}</span>
                  </div>
                  {batDatasheetModels.length > 1 && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5 pl-6">
                      <button
                        type="button"
                        onClick={() => setShowBatDatasheetModal(true)}
                        className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors"
                      >
                        Selecionar baterias do datasheet ({batDatasheetModels.length})
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Fabricante *
                    </label>
                    {batBrandMatchedFromSystem && (
                      <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                        Cadastro do sistema
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    required
                    list="registered-battery-brands-list"
                    placeholder="Ex.: Deye, Dyness, Pylontech, BYD"
                    value={batBrand}
                    onChange={(e) => {
                      setBatBrand(e.target.value);
                      setBatBrandMatchedFromSystem(false);
                    }}
                    className={inputBase}
                  />
                  <datalist id="registered-battery-brands-list">
                    {allEquipmentBrands.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Modelo *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex.: SE-G5.1 Pro-B 5,12 kWh"
                    value={batModel}
                    onChange={(e) => setBatModel(e.target.value)}
                    className={inputBase}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Tecnologia / química
                  </label>
                  <select
                    value={batChemistry}
                    onChange={(e) => setBatChemistry(e.target.value)}
                    className={inputBase}
                  >
                    {BATTERY_CHEMISTRIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 items-end">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Capacidade (kWh) *
                  </label>
                  <input
                    type="number"
                    required
                    step="0.01"
                    min="0.5"
                    max="250"
                    value={batCapacityKwh}
                    onChange={(e) => setBatCapacityKwh(e.target.value)}
                    className={`${inputBase} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Tensão (V)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="12"
                    max="1000"
                    value={batVoltageV}
                    onChange={(e) => setBatVoltageV(e.target.value)}
                    className={`${inputBase} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    DoD útil (%)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="50"
                    max="100"
                    value={batDodPct}
                    onChange={(e) => setBatDodPct(e.target.value)}
                    className={`${inputBase} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Ciclos de vida
                  </label>
                  <input
                    type="number"
                    step="500"
                    min="500"
                    max="15000"
                    value={batCycles}
                    onChange={(e) => setBatCycles(e.target.value)}
                    className={`${inputBase} tabular-nums`}
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Distribuidor
                    </label>
                    {batSupplierMatchedFromSystem && (
                      <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                        Sistema
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    list="registered-suppliers-list"
                    placeholder="Ex.: BelEnergy"
                    value={batDistributor}
                    onChange={(e) => {
                      setBatDistributor(e.target.value);
                      setBatSupplierId(undefined);
                      setBatSupplierMatchedFromSystem(false);
                    }}
                    className={inputBase}
                  />
                </div>
              </div>

              {batSingleFormDuplicate && (
                <div className="px-3 py-2.5 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <Ban className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                    <span>
                      Esta bateria já está cadastrada no banco (
                      <strong>
                        {batSingleFormDuplicate.brand} {batSingleFormDuplicate.model}
                      </strong>
                      ). O cadastro duplicado está bloqueado.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      handleSelectBattery(batSingleFormDuplicate, 2);
                      resetBatteryForm();
                      setShowAddBattery(false);
                    }}
                    className="h-8 px-3 text-xs font-medium text-amber-950 dark:text-amber-100 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 hover:bg-amber-100/70 dark:hover:bg-amber-950/60 rounded-md whitespace-nowrap"
                  >
                    Selecionar bateria cadastrada
                  </button>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    resetBatteryForm();
                    setShowAddBattery(false);
                  }}
                  className="h-9 px-3 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={
                    savingItem || batDatasheetReading || Boolean(batSingleFormDuplicate)
                  }
                  className="h-9 px-4 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-50 rounded-md"
                >
                  {savingItem
                    ? 'Salvando...'
                    : batSingleFormDuplicate
                      ? 'Bateria já cadastrada'
                      : 'Salvar e selecionar bateria'}
                </button>
              </div>
            </form>
          )}

          {/* Lista de baterias em cartões selecionáveis */}
          <div className="p-4 space-y-3">
            {displayedBatteries.map((bat) => {
              const isSelected = selectedBattery?.id === bat.id;
              const unitKwh = bat.capacity_kwh ?? 5.12;
              const dod = (bat.dod_pct ?? 90) / 100;
              const usableUnitKwh = unitKwh * dod;
              const suggestedQty = Math.max(1, Math.ceil(requiredUsableKwh / usableUnitKwh));
              const rowQty = isSelected ? result.batteryQty : suggestedQty;
              const totalKwh = rowQty * unitKwh;
              const totalUsableKwh = totalKwh * dod;
              const autonomyHours = totalUsableKwh / backupLoadKw;

              return (
                <div
                  key={bat.id}
                  onClick={() => {
                    if (!isSelected) handleSelectBattery(bat, suggestedQty);
                  }}
                  className={`rounded-lg border transition-colors ${
                    isSelected
                      ? 'border-orange-500 bg-white dark:bg-slate-900 ring-1 ring-orange-500/20'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 cursor-pointer'
                  }`}
                >
                  <div className="p-4 flex flex-wrap sm:flex-nowrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? 'border-orange-700 bg-orange-700 text-white'
                            : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3" />}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                            {bat.brand} {bat.model}
                          </h3>
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                            {formatNumber(unitKwh, 2)} kWh/un
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>{bat.battery_chemistry ?? 'LiFePO4 (Lítio)'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {formatNumber(bat.battery_voltage_v ?? 51.2, 1)}V
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">DoD {bat.dod_pct ?? 90}%</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {formatNumber(bat.cycles ?? 6000, 0)} ciclos
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{getDistributorLabel(bat)}</span>
                          {bat.catalog_source === 'custom' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-orange-700 dark:text-orange-400 font-medium">
                                Salva no banco
                              </span>
                            </>
                          )}
                          {bat.datasheet_name && (() => {
                            const resolvedBatDsUrl = resolveModuleDatasheetUrl(
                              bat,
                              batteriesCatalog,
                            );
                            return (
                              <>
                                <span aria-hidden="true">·</span>
                                {resolvedBatDsUrl ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPreviewDatasheet({
                                        title: `${bat.brand} ${bat.model}`,
                                        fileName: bat.datasheet_name ?? 'datasheet.pdf',
                                        mimeType: bat.datasheet_mime ?? 'application/pdf',
                                        dataUrl: resolvedBatDsUrl,
                                        sizeBytes: bat.datasheet_size_bytes,
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:text-orange-700 dark:hover:text-orange-400 font-medium underline underline-offset-2"
                                    title={`Abrir datasheet: ${bat.datasheet_name}`}
                                  >
                                    <FileText className="w-3 h-3" />
                                    Datasheet
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                                    <FileText className="w-3 h-3" />
                                    {bat.datasheet_name}
                                  </span>
                                )}
                              </>
                            );
                          })()}
                        </div>
                      </div>
                    </div>

                    {!isSelected && (
                      <div className="flex items-center gap-3 shrink-0 self-center ml-8 sm:ml-0">
                        <div className="text-right text-xs tabular-nums">
                          <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                            ~{formatNumber(autonomyHours, 1)}h backup
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Sugerido: {suggestedQty} un
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectBattery(bat, suggestedQty);
                          }}
                          className="h-9 px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 hover:border-orange-600 hover:text-orange-700 dark:hover:text-orange-400 rounded-md transition-colors whitespace-nowrap"
                        >
                          Selecionar
                        </button>
                      </div>
                    )}
                  </div>

                  {isSelected && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="px-4 py-3 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 rounded-b-lg flex flex-wrap items-center justify-between gap-4"
                    >
                      <div className="flex flex-wrap items-center gap-3">
                        <div>
                          <label
                            htmlFor={`battery-qty-${bat.id}`}
                            className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                          >
                            Quantidade de baterias no banco
                          </label>
                          <div className="inline-flex items-center border border-slate-300 dark:border-slate-700 rounded-md overflow-hidden bg-white dark:bg-slate-900">
                            <button
                              type="button"
                              aria-label={`Diminuir quantidade de ${bat.model}`}
                              onClick={() => handleSelectBattery(bat, Math.max(1, rowQty - 1))}
                              disabled={rowQty <= 1}
                              className="w-9 h-9 inline-flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <input
                              id={`battery-qty-${bat.id}`}
                              type="number"
                              min={1}
                              max={20}
                              value={rowQty}
                              onChange={(e) => {
                                const parsed = parseInt(e.target.value, 10);
                                if (!Number.isNaN(parsed) && parsed >= 1) {
                                  handleSelectBattery(bat, Math.min(20, parsed));
                                }
                              }}
                              className="w-14 h-9 text-center text-sm font-semibold text-slate-900 dark:text-slate-100 bg-transparent focus:outline-none tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            />
                            <button
                              type="button"
                              aria-label={`Aumentar quantidade de ${bat.model}`}
                              onClick={() => handleSelectBattery(bat, Math.min(20, rowQty + 1))}
                              className="w-9 h-9 inline-flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {rowQty !== suggestedQty && (
                          <button
                            type="button"
                            onClick={() => handleSelectBattery(bat, suggestedQty)}
                            className="self-end h-9 px-3 text-xs font-medium text-orange-700 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/40 rounded-md transition-colors whitespace-nowrap"
                          >
                            Usar sugerida ({suggestedQty})
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-5 text-xs tabular-nums">
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Armazenamento total
                          </div>
                          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {formatNumber(totalKwh, 2)} kWh ({formatNumber(totalUsableKwh, 1)} úteis)
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Autonomia estimada
                          </div>
                          <div className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                            ~{formatNumber(autonomyHours, 1)}h
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
          </div>

          {/* Painel Lateral Fixo: Kit do orçamento (substitui a faixa do topo e o rodapé interno) */}
          <aside className="lg:col-span-4 lg:sticky lg:top-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Kit do orçamento
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Resumo em tempo real dos equipamentos escolhidos
              </p>
            </div>

            <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
              {/* Item 1: Placa */}
              <button
                type="button"
                onClick={() => setSubStep('modulo')}
                className={`w-full px-4 py-3 text-left transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                  subStep === 'modulo' ? 'bg-orange-50/40 dark:bg-orange-950/20' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Sun className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                    1. Placa fotovoltaica
                  </span>
                  {subStep !== 'modulo' && (
                    <span className="text-orange-700 dark:text-orange-400 font-medium">
                      Alterar
                    </span>
                  )}
                </div>
                {hasDefinedModules ? (
                  <div className="mt-1">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {result.moduleCount}× {selectedModule.brand} {selectedModule.model}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                      {formatNumber(result.installedPowerKwp, 2)} kWp · Área{' '}
                      {formatNumber(result.totalAreaM2, 1)} m²
                    </div>
                  </div>
                ) : (
                  <div className="mt-1 text-xs text-amber-700 dark:text-amber-400 font-medium">
                    Aguardando quantidade de placas
                  </div>
                )}
              </button>

              {/* Item 2: Inversor */}
              <button
                type="button"
                onClick={() => setSubStep('inversor')}
                className={`w-full px-4 py-3 text-left transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                  subStep === 'inversor' ? 'bg-orange-50/40 dark:bg-orange-950/20' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Cpu className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                    2. {isMicro ? 'Microinversor' : isHybrid ? 'Inversor híbrido' : 'Inversor'}
                  </span>
                  {subStep !== 'inversor' && (
                    <span className="text-orange-700 dark:text-orange-400 font-medium">
                      Alterar
                    </span>
                  )}
                </div>
                {hasDefinedInverters ? (
                  <div className="mt-1">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {result.inverterQty}× {selectedInverter.brand} {selectedInverter.model}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                      {formatNumber(result.inverterTotalAcKw, 2)} kW CA ·{' '}
                      {selectedInverter.voltage ?? '220V'}
                    </div>
                  </div>
                ) : (
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Aguardando definição do sistema
                  </div>
                )}
              </button>

              {/* Item 3: Bateria (quando híbrido) */}
              {isHybrid && (
                <button
                  type="button"
                  onClick={() => setSubStep('bateria')}
                  className={`w-full px-4 py-3 text-left transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                    subStep === 'bateria' ? 'bg-orange-50/40 dark:bg-orange-950/20' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <BatteryCharging className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      3. Banco de baterias
                    </span>
                    {subStep !== 'bateria' && (
                      <span className="text-orange-700 dark:text-orange-400 font-medium">
                        Alterar
                      </span>
                    )}
                  </div>
                  {selectedBattery && result.batteryQty > 0 ? (
                    <div className="mt-1">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {result.batteryQty}× {selectedBattery.brand} {selectedBattery.model}
                      </div>
                      <div className="text-xs text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                        {formatNumber(result.batteryTotalKwh, 1)} kWh · ~
                        {formatNumber(result.estimatedAutonomyHours, 1)}h backup
                      </div>
                    </div>
                  ) : (
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Aguardando escolha da bateria
                    </div>
                  )}
                </button>
              )}
            </div>

            {/* Indicadores técnicos: FDI + Geração */}
            <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-3">
              <div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-600 dark:text-slate-400">Relação CC/CA (FDI)</span>
                  <span className={`font-semibold tabular-nums ${fdiStyles.text}`}>
                    {hasDefinedModules
                      ? `${formatNumber(result.fdiRatioPct, 1)}% · ${fdiStyles.label}`
                      : '—'}
                  </span>
                </div>
                <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden mt-1.5">
                  <div
                    className={`h-full transition-all duration-200 ${hasDefinedModules ? fdiStyles.bar : 'bg-slate-300 dark:bg-slate-700'}`}
                    style={{ width: `${hasDefinedModules ? fdiBarWidth : 0}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1 text-xs tabular-nums">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Geração estimada
                  </div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                    {formatNumber(result.estimatedMonthlyGenKwh, 0)} kWh/mês
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Potência total
                  </div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                    {formatNumber(result.installedPowerKwp, 2)} kWp
                  </div>
                </div>
              </div>
            </div>

            {/* Ação principal única para avançar no passo a passo */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
              {subStep === 'modulo' && (
                <button
                  type="button"
                  onClick={() => goToSubStep('inversor')}
                  className="w-full h-10 px-4 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-orange-700 hover:bg-orange-800 rounded-md transition-colors whitespace-nowrap"
                >
                  Avançar para inversor
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

              {subStep === 'inversor' && (
                <>
                  <button
                    type="button"
                    onClick={() => goToSubStep(isHybrid ? 'bateria' : 'resumo')}
                    className="w-full h-10 px-4 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-orange-700 hover:bg-orange-800 rounded-md transition-colors whitespace-nowrap"
                  >
                    {isHybrid ? 'Avançar para bateria' : 'Confirmar kit e ver geração'}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => goToSubStep('modulo')}
                    className="w-full h-9 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Voltar para placas
                  </button>
                </>
              )}

              {subStep === 'bateria' && (
                <>
                  <button
                    type="button"
                    onClick={() => goToSubStep('resumo')}
                    className="w-full h-10 px-4 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-orange-700 hover:bg-orange-800 rounded-md transition-colors whitespace-nowrap"
                  >
                    Confirmar kit e ver geração
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => goToSubStep('inversor')}
                    className="w-full h-9 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Voltar para inversor
                  </button>
                </>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* ===================================================================== */}
      {/* CONFIRMAÇÃO DO KIT, FDI, ESTRUTURAL E GRÁFICO LADO A LADO             */}
      {/* ===================================================================== */}
      {subStep === 'resumo' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
          {/* Coluna Esquerda: Lista Técnica + FDI + Estrutural */}
          <div className="lg:col-span-7 space-y-3">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Kit fotovoltaico configurado
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {result.moduleCount}× {selectedModule.brand} {selectedModule.model} +{' '}
                    {result.inverterQty}× {selectedInverter.brand} {selectedInverter.model}
                    {isHybrid && selectedBattery
                      ? ` + ${result.batteryQty}× ${selectedBattery.brand} ${selectedBattery.model}`
                      : ''}
                  </p>
                </div>
                {!readOnly && (
                  <div className="flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => setSubStep('modulo')}
                      className="font-medium text-slate-600 dark:text-slate-400 hover:text-orange-700 dark:hover:text-orange-400"
                    >
                      Alterar placa
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubStep('inversor')}
                      className="font-medium text-slate-600 dark:text-slate-400 hover:text-orange-700 dark:hover:text-orange-400"
                    >
                      Alterar inversor
                    </button>
                    {isHybrid && (
                      <button
                        type="button"
                        onClick={() => setSubStep('bateria')}
                        className="font-medium text-orange-700 dark:text-orange-400 hover:underline"
                      >
                        Alterar bateria
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="p-3.5 space-y-2.5">
                {result.gridCompatibilityWarning && (
                  <div
                    role="alert"
                    className="p-3 rounded-md border border-amber-300 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/40 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200"
                  >
                    <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                    <span>{result.gridCompatibilityWarning}</span>
                  </div>
                )}

                {/* Indicador FDI (Relação CC/CA) */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-1.5">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Relação CC/CA (FDI) · {fdiStyles.label}
                    </span>
                    <span className={`font-semibold tabular-nums ${fdiStyles.text}`}>
                      {formatNumber(result.fdiRatioPct, 1)}% (
                      {formatNumber(result.installedPowerKwp, 2)} /{' '}
                      {formatNumber(result.inverterTotalAcKw, 2)} kW)
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-200 ${fdiStyles.bar}`}
                      style={{ width: `${fdiBarWidth}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                    {result.fdiMessage}
                  </p>
                </div>

                {/* Resumo Estrutural e Ambiental */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Área útil estimada</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                      {formatNumber(result.totalAreaM2, 1)} m²
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Peso no telhado</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                      {formatNumber(result.totalWeightKg, 0)} kg
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Sobrecarga</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                      {formatNumber(result.weightPerM2, 1)} kg/m²
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">CO₂ evitado / ano</div>
                    <div className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                      {formatNumber(result.co2AvoidedTonsYear, 2)} t
                    </div>
                  </div>
                </div>
              </div>

              {/* Lista técnica de materiais (sem valores comerciais) */}
              <div className="border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-2 px-3.5">Componente técnico do kit</th>
                      <th className="py-2 px-2.5">Especificação</th>
                      <th className="py-2 px-3.5 text-right">Quantidade</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    <tr className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="py-2 px-3.5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {selectedModule.brand} {selectedModule.model}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Placa fotovoltaica · {selectedModule.technology ?? 'Monocristalino'}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                        {selectedModule.power_wp ?? 585} Wp · Total{' '}
                        {formatNumber(result.installedPowerKwp, 2)} kWp
                      </td>
                      <td className="py-2 px-3.5 text-right font-semibold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {result.moduleCount} {result.moduleCount === 1 ? 'placa' : 'placas'}
                      </td>
                    </tr>

                    <tr className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="py-2 px-3.5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {selectedInverter.brand} {selectedInverter.model}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {isMicro
                            ? 'Microinversor (MLPE)'
                            : isHybrid
                              ? 'Inversor híbrido'
                              : 'Inversor string'}{' '}
                          · {selectedInverter.voltage ?? '220V'}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                        {formatNumber(selectedInverter.nominal_power_kw ?? 5, 2)} kW/un ·{' '}
                        {isMicro
                          ? `${result.moduleCount}/${microTotalInputs} entradas${microFreeInputs > 0 ? ` (${microFreeInputs} livre)` : ''}`
                          : `${selectedInverter.mppt_count ?? 2} MPPTs`}
                      </td>
                      <td className="py-2 px-3.5 text-right font-semibold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {result.inverterQty} un
                      </td>
                    </tr>

                    {isHybrid && selectedBattery && (
                      <tr className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                        <td className="py-2 px-3.5">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {selectedBattery.brand} {selectedBattery.model}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Banco de baterias ·{' '}
                            {selectedBattery.battery_chemistry ?? 'LiFePO4 (Lítio)'}
                          </div>
                        </td>
                        <td className="py-2 px-2.5 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                          {formatNumber(result.batteryTotalKwh, 2)} kWh total ·{' '}
                          {formatNumber(result.batteryUsableKwh, 1)} kWh úteis (~
                          {formatNumber(result.estimatedAutonomyHours, 1)}h)
                        </td>
                        <td className="py-2 px-3.5 text-right font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          {result.batteryQty} un
                        </td>
                      </tr>
                    )}

                    <tr className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="py-2 px-3.5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          Estrutura — {selectedRoof.label}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {selectedRoof.description}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 text-xs text-slate-600 dark:text-slate-400">
                        Trilhos, grampos e fixação completa
                      </td>
                      <td className="py-2 px-3.5 text-right font-medium tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        Para {result.moduleCount} placas
                      </td>
                    </tr>

                    <tr className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="py-2 px-3.5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {isMicro
                            ? 'Cabo tronco CA, conectores e proteções CA'
                            : isHybrid
                              ? 'Quadro de cargas críticas (backup), string box e cabos'
                              : 'String box CC/CA, DPS e cabeamento solar'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {isMicro
                            ? 'Barramento CA trunk, end-cap, DPS CA e disjuntor'
                            : isHybrid
                              ? 'Proteções CC/CA, disjuntor de bateria, chave de transferência e cabos'
                              : 'Cabos solares 6 mm², MC4, DPS classe II e disjuntores'}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 text-xs text-slate-600 dark:text-slate-400">
                        Dimensionado para {formatNumber(result.installedPowerKwp, 2)} kWp
                      </td>
                      <td className="py-2 px-3.5 text-right font-medium tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        1 conjunto
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            {/* Ficha Técnica aplicada ao Rendimento */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Parâmetros técnicos de rendimento
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Especificações da placa, inversor e armazenamento aplicadas na simulação
                </p>
              </div>
              <div className="p-3 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Tipo de sistema</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {isMicro
                      ? 'Microinversor (MLPE)'
                      : isHybrid
                        ? 'Híbrido com bateria'
                        : 'Inversor string'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Coeficiente térmico</span>
                  <span className="tabular-nums text-slate-800 dark:text-slate-200">
                    {formatNumber(result.moduleTempCoeffPmax, 2)}%/°C
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Eficiência do inversor</span>
                  <span className="tabular-nums text-slate-800 dark:text-slate-200">
                    {formatNumber(result.inverterEfficiencyPct, 1)}%
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Degradação anual</span>
                  <span className="tabular-nums text-slate-800 dark:text-slate-200">
                    {formatNumber(formState.financial.annualDegradationPct, 2)}%/ano
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">PR efetivo aplicado</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatNumber(result.effectivePr * 100, 1)}%
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    Autoconsumo (simultaneidade)
                  </span>
                  <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatNumber(result.effectiveSimultaneityPct, 0)}%
                    {isHybrid ? ' (com bateria)' : ''}
                  </span>
                </div>
              </div>
            </section>
          </div>

          {/* Coluna Direita: Gráfico Mensal lado a lado + Integração Financeira */}
          <div className="lg:col-span-5 space-y-3">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Geração estimada vs. consumo (kWh)
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    Média {formatNumber(result.estimatedMonthlyGenKwh, 0)} kWh/mês · Anual{' '}
                    {formatNumber(result.estimatedAnnualGenKwh, 0)} kWh
                  </p>
                </div>
                {onNavigateFinancial && (
                  <button
                    type="button"
                    onClick={onNavigateFinancial}
                    className="text-xs font-medium text-orange-700 dark:text-orange-400 hover:text-orange-800 dark:hover:text-orange-300 whitespace-nowrap shrink-0"
                  >
                    Ver 25 anos
                  </button>
                )}
              </div>
              <div className="p-3">
                <GenerationChart data={result.monthlyData} height={220} />
                <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex items-center gap-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-orange-600 inline-block" />
                      Geração estimada
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-slate-500 inline-block" />
                      Consumo mensal
                    </span>
                  </div>
                  <span className="tabular-nums text-slate-700 dark:text-slate-300">
                    {formatNumber(result.specificYieldAnnual, 0)} kWh/kWp/ano
                  </span>
                </div>
              </div>
            </section>

            {/* Integração com Fechamento Financeiro do Sistema Orner */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
                <Link2 className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Integração financeira (Sistema Orner)
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Custos de kit, instalação, deslocamento e margens vêm do módulo financeiro
                  </p>
                </div>
              </div>

              <div className="p-3 space-y-2">
                <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                  <div className="font-medium text-slate-800 dark:text-slate-200">
                    Dados técnicos enviados ao fechamento financeiro
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">
                      Instalação (quantidade de placas)
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {result.moduleCount} placas
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Potência total do kit</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatNumber(result.installedPowerKwp, 2)} kWp
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">
                      {isMicro
                        ? 'Microinversores'
                        : isHybrid
                          ? 'Inversor híbrido'
                          : 'Inversores'}
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {result.inverterQty} un ({formatNumber(result.inverterTotalAcKw, 2)} kW CA)
                    </span>
                  </div>
                  {isHybrid && selectedBattery && (
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">Banco de baterias</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {result.batteryQty} un ({formatNumber(result.batteryTotalKwh, 1)} kWh)
                      </span>
                    </div>
                  )}
                </div>

                {hasLockedExternalPrice ? (
                  <div className="flex items-baseline justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div>
                      <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        Preço de venda final (Orner)
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Sincronizado automaticamente para Payback e Proposta
                      </div>
                    </div>
                    <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatBRL(result.finalPrice, 2)}
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="external-final-price"
                        className="text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        Preço de venda final do financeiro (opcional para teste)
                      </label>
                      {formState.externalFinalPrice && formState.externalFinalPrice > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            onChange((prev) => ({
                              ...prev,
                              externalFinalPrice: null,
                            }))
                          }
                          className="text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                        >
                          Limpar
                        </button>
                      ) : null}
                    </div>
                    <input
                      id="external-final-price"
                      type="number"
                      min="0"
                      step="100"
                      placeholder={`Automático de referência (${formatBRL(result.finalPrice, 2)})`}
                      value={formState.externalFinalPrice ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        onChange((prev) => ({
                          ...prev,
                          externalFinalPrice:
                            raw === '' ? null : Math.max(0, Number(raw) || 0),
                        }));
                      }}
                      className={`${inputBase} h-8 tabular-nums`}
                    />
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                      No sistema principal, esse valor é recebido automaticamente via prop{' '}
                      <code className="text-slate-700 dark:text-slate-300">
                        externalFinalPrice
                      </code>{' '}
                      para calcular Payback, TIR e a Proposta comercial.
                    </p>
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}
      {showDatasheetModelsModal && modDatasheetModels.length > 1 && (() => {
        const duplicateByKey = new Map<string, OrnerStockItem | undefined>();
        for (const variant of modDatasheetModels) {
          duplicateByKey.set(
            variant.key,
            findExistingDuplicateModule(
              modBrand,
              variant.model,
              variant.power_wp,
              modulesCatalog,
            ),
          );
        }
        const duplicateCount = modDatasheetModels.filter((m) =>
          Boolean(duplicateByKey.get(m.key)),
        ).length;
        const availableCount = modDatasheetModels.length - duplicateCount;
        const selectedList = modDatasheetModels.filter(
          (m) => m.selected && !duplicateByKey.get(m.key),
        );
        const selectedCount = selectedList.length;
        const allAlreadyRegistered = availableCount === 0;

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Selecionar modelos do datasheet para cadastrar"
            onClick={() => !savingBatchModels && setShowDatasheetModelsModal(false)}
            className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[1px] flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-4xl max-h-[90vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl overflow-hidden flex flex-col"
            >
              <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Selecionar modelos de placa do datasheet
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {modDatasheet?.name ? `${modDatasheet.name} · ` : ''}
                    {modDatasheetModels.length} modelos encontrados · Cada placa selecionada será cadastrada individualmente no banco de dados
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingBatchModels}
                  onClick={() => setShowDatasheetModelsModal(false)}
                  aria-label="Fechar seleção de modelos"
                  className="h-8 w-8 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {allAlreadyRegistered && (
                <div className="mx-5 mt-3 px-3 py-2.5 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <Ban className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                  <span>
                    Todas as placas encontradas neste datasheet já estão cadastradas no banco de dados. A importação está bloqueada para evitar duplicação.
                  </span>
                </div>
              )}

              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Fabricante *
                    </label>
                    {modBrandMatchedFromSystem && (
                      <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                        Descrição puxada do cadastro
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    list="registered-module-brands-list"
                    value={modBrand}
                    onChange={(e) => {
                      setModBrand(e.target.value);
                      setModBrandMatchedFromSystem(false);
                    }}
                    placeholder="Ex.: Jinko Solar, Canadian Solar"
                    className={inputBase}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Fornecedor / Distribuidor (opcional)
                    </label>
                    {modSupplierMatchedFromSystem && (
                      <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                        Fornecedor cadastrado no sistema
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    list="registered-suppliers-list"
                    value={modDistributor}
                    onChange={(e) => {
                      setModDistributor(e.target.value);
                      setModSupplierId(undefined);
                      setModSupplierMatchedFromSystem(false);
                    }}
                    placeholder="Ex.: Aldo Solar, BelEnergy, WEG Solar"
                    className={inputBase}
                  />
                </div>
              </div>

              <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 dark:text-slate-400 tabular-nums">
                  <strong className="text-slate-900 dark:text-slate-100">
                    {selectedCount}
                  </strong>{' '}
                  de {availableCount}{' '}
                  {availableCount === 1
                    ? 'placa nova selecionada'
                    : 'placas novas selecionadas'}
                  {duplicateCount > 0 && (
                    <>
                      {' · '}
                      <span className="text-amber-700 dark:text-amber-400 font-medium">
                        {duplicateCount}{' '}
                        {duplicateCount === 1
                          ? 'já cadastrada (bloqueada)'
                          : 'já cadastradas (bloqueadas)'}
                      </span>
                    </>
                  )}
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={availableCount === 0}
                    onClick={() =>
                      setModDatasheetModels((prev) =>
                        prev.map((m) => ({
                          ...m,
                          selected: !duplicateByKey.get(m.key),
                        })),
                      )
                    }
                    className="font-medium text-orange-700 dark:text-orange-400 hover:underline disabled:opacity-40 disabled:no-underline"
                  >
                    {duplicateCount > 0 ? 'Selecionar novas' : 'Selecionar todos'}
                  </button>
                  <button
                    type="button"
                    disabled={selectedCount === 0}
                    onClick={() =>
                      setModDatasheetModels((prev) =>
                        prev.map((m) => ({ ...m, selected: false })),
                      )
                    }
                    className="font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-40"
                  >
                    Limpar seleção
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="py-2.5 px-4 w-10 text-center">Importar</th>
                      <th className="py-2.5 px-3">Modelo da placa</th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap">Potência</th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap">Eficiência</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Tecnologia</th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap">Coef. / Área / Peso</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {modDatasheetModels.map((variant) => {
                      const duplicateMatch = duplicateByKey.get(variant.key);
                      const isDuplicate = Boolean(duplicateMatch);
                      const isChecked = variant.selected && !isDuplicate;

                      return (
                        <tr
                          key={variant.key}
                          onClick={() => {
                            if (isDuplicate) return;
                            setModDatasheetModels((prev) =>
                              prev.map((m) =>
                                m.key === variant.key
                                  ? { ...m, selected: !m.selected }
                                  : m,
                              ),
                            );
                          }}
                          className={`transition-colors ${
                            isDuplicate
                              ? 'bg-slate-50/90 dark:bg-slate-950/60 cursor-not-allowed'
                              : isChecked
                                ? 'bg-orange-50/50 dark:bg-orange-950/20 cursor-pointer'
                                : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer'
                          }`}
                        >
                          <td
                            className="py-3 px-4 text-center"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              disabled={isDuplicate}
                              onChange={(e) => {
                                if (isDuplicate) return;
                                setModDatasheetModels((prev) =>
                                  prev.map((m) =>
                                    m.key === variant.key
                                      ? { ...m, selected: e.target.checked }
                                      : m,
                                  ),
                                );
                              }}
                              aria-label={
                                isDuplicate
                                  ? `${variant.model} já cadastrada no banco`
                                  : `Selecionar ${variant.model}`
                              }
                              title={
                                isDuplicate
                                  ? 'Placa já cadastrada no banco de dados'
                                  : 'Selecionar para importar'
                              }
                              className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-orange-700 focus:ring-orange-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-45"
                            />
                          </td>
                          <td
                            className="py-2.5 px-3"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="text"
                              value={variant.model}
                              onChange={(e) =>
                                setModDatasheetModels((prev) =>
                                  prev.map((m) =>
                                    m.key === variant.key
                                      ? { ...m, model: e.target.value }
                                      : m,
                                  ),
                                )
                              }
                              className={`w-full h-8 px-2.5 text-xs font-medium bg-white dark:bg-slate-950 border rounded focus:outline-none focus:border-orange-600 ${
                                isDuplicate
                                  ? 'border-amber-300 dark:border-amber-800 text-slate-600 dark:text-slate-400'
                                  : 'border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                              }`}
                            />
                            {isDuplicate && duplicateMatch && (
                              <span className="inline-flex items-center gap-1 mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                                <Ban className="w-3 h-3 shrink-0" />
                                Já cadastrada ({duplicateMatch.brand} {duplicateMatch.model}) — importação bloqueada
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-center font-semibold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                            {variant.power_wp} W
                          </td>
                          <td className="py-3 px-3 text-center text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                            {formatNumber(variant.efficiency, 2)}%
                          </td>
                          <td className="py-3 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {variant.technology}
                          </td>
                          <td className="py-3 px-3 text-center text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                            {formatNumber(variant.temp_coeff_pmax, 2)}%/°C ·{' '}
                            {formatNumber(variant.area_m2, 2)} m² ·{' '}
                            {formatNumber(variant.weight_kg, 1)} kg
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={savingBatchModels}
                  onClick={() => setShowDatasheetModelsModal(false)}
                  className="h-9 px-3 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Fechar
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedCount === 1 && (
                    <button
                      type="button"
                      disabled={savingBatchModels}
                      onClick={() => {
                        applyVariantToSingleForm(selectedList[0]);
                        setShowDatasheetModelsModal(false);
                      }}
                      className="h-9 px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Carregar no formulário
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={
                      savingBatchModels || selectedCount === 0 || !modBrand.trim()
                    }
                    onClick={handleSaveSelectedDatasheetModels}
                    className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-50 rounded-md transition-colors"
                  >
                    {savingBatchModels ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : allAlreadyRegistered ? (
                      <Ban className="w-3.5 h-3.5" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    {savingBatchModels
                      ? 'Salvando no banco...'
                      : allAlreadyRegistered
                        ? 'Todas as placas já cadastradas'
                        : selectedCount === 1
                          ? 'Cadastrar 1 placa no banco'
                          : `Cadastrar ${selectedCount} placas no banco`}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
      {showInvDatasheetModal &&
        (invDatasheetInverters.length > 0 || invDatasheetBatteries.length > 0) && (() => {
          const resolvedBrand =
            matchRegisteredBrand(invBrand, allEquipmentBrands).value || invBrand.trim();
          const invDupByKey = new Map<string, OrnerStockItem | undefined>(
            invDatasheetInverters.map((v) => [
              v.key,
              findExistingDuplicateInverter(
                resolvedBrand,
                v.model,
                v.nominal_power_kw,
                invertersCatalog,
              ),
            ]),
          );
          const batDupByKey = new Map<string, OrnerStockItem | undefined>(
            invDatasheetBatteries.map((b) => [
              b.key,
              findExistingDuplicateBattery(
                resolvedBrand,
                b.model,
                b.capacity_kwh,
                batteriesCatalog,
              ),
            ]),
          );

          const invDupCount = invDatasheetInverters.filter((v) =>
            Boolean(invDupByKey.get(v.key)),
          ).length;
          const batDupCount = invDatasheetBatteries.filter((b) =>
            Boolean(batDupByKey.get(b.key)),
          ).length;
          const totalCount =
            invDatasheetInverters.length + invDatasheetBatteries.length;
          const duplicateCount = invDupCount + batDupCount;
          const availableCount = totalCount - duplicateCount;

          const selectedInvs = invDatasheetInverters.filter(
            (v) => v.selected && !invDupByKey.get(v.key),
          );
          const selectedBats = invDatasheetBatteries.filter(
            (b) => b.selected && !batDupByKey.get(b.key),
          );
          const selectedCount = selectedInvs.length + selectedBats.length;
          const allAlreadyRegistered = availableCount === 0;
          const hasInvs = invDatasheetInverters.length > 0;
          const hasBats = invDatasheetBatteries.length > 0;

          return (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Selecionar equipamentos do datasheet para cadastrar"
              onClick={() => !savingInvBatch && setShowInvDatasheetModal(false)}
              className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[1px] flex items-center justify-center p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-4xl max-h-[90vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl overflow-hidden flex flex-col"
              >
                <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {hasInvs && hasBats
                        ? 'Selecionar inversores e baterias do datasheet'
                        : hasBats
                          ? 'Selecionar baterias do datasheet'
                          : 'Selecionar modelos de inversor do datasheet'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {invDatasheet?.name ? `${invDatasheet.name} · ` : ''}
                      {totalCount}{' '}
                      {totalCount === 1
                        ? 'equipamento encontrado'
                        : 'equipamentos encontrados'}{' '}
                      · Cada item selecionado será cadastrado individualmente no banco de dados
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingInvBatch}
                    onClick={() => setShowInvDatasheetModal(false)}
                    aria-label="Fechar seleção de equipamentos"
                    className="h-8 w-8 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {allAlreadyRegistered && (
                  <div className="mx-5 mt-3 px-3 py-2.5 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                    <Ban className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                    <span>
                      Todos os equipamentos encontrados neste datasheet já estão cadastrados no banco de dados. A importação está bloqueada para evitar duplicação.
                    </span>
                  </div>
                )}

                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Fabricante *
                      </label>
                      {invBrandMatchedFromSystem && (
                        <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                          Descrição puxada do cadastro
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      list="registered-inverter-brands-list"
                      value={invBrand}
                      onChange={(e) => {
                        setInvBrand(e.target.value);
                        setInvBrandMatchedFromSystem(false);
                      }}
                      placeholder="Ex.: Deye, Growatt, Hoymiles, Sungrow"
                      className={inputBase}
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Fornecedor / Distribuidor (opcional)
                      </label>
                      {invSupplierMatchedFromSystem && (
                        <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                          Fornecedor cadastrado no sistema
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      list="registered-suppliers-list"
                      value={invDistributor}
                      onChange={(e) => {
                        setInvDistributor(e.target.value);
                        setInvSupplierId(undefined);
                        setInvSupplierMatchedFromSystem(false);
                      }}
                      placeholder="Ex.: BelEnergy, Aldo Solar, WEG Solar"
                      className={inputBase}
                    />
                  </div>
                </div>

                <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-600 dark:text-slate-400 tabular-nums">
                    <strong className="text-slate-900 dark:text-slate-100">
                      {selectedCount}
                    </strong>{' '}
                    de {availableCount}{' '}
                    {availableCount === 1
                      ? 'equipamento novo selecionado'
                      : 'equipamentos novos selecionados'}
                    {duplicateCount > 0 && (
                      <>
                        {' · '}
                        <span className="text-amber-700 dark:text-amber-400 font-medium">
                          {duplicateCount}{' '}
                          {duplicateCount === 1
                            ? 'já cadastrado (bloqueado)'
                            : 'já cadastrados (bloqueados)'}
                        </span>
                      </>
                    )}
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={availableCount === 0}
                      onClick={() => {
                        setInvDatasheetInverters((prev) =>
                          prev.map((v) => ({
                            ...v,
                            selected: !invDupByKey.get(v.key),
                          })),
                        );
                        setInvDatasheetBatteries((prev) =>
                          prev.map((b) => ({
                            ...b,
                            selected: !batDupByKey.get(b.key),
                          })),
                        );
                      }}
                      className="font-medium text-orange-700 dark:text-orange-400 hover:underline disabled:opacity-40 disabled:no-underline"
                    >
                      {duplicateCount > 0 ? 'Selecionar novos' : 'Selecionar todos'}
                    </button>
                    <button
                      type="button"
                      disabled={selectedCount === 0}
                      onClick={() => {
                        setInvDatasheetInverters((prev) =>
                          prev.map((v) => ({ ...v, selected: false })),
                        );
                        setInvDatasheetBatteries((prev) =>
                          prev.map((b) => ({ ...b, selected: false })),
                        );
                      }}
                      className="font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-40"
                    >
                      Limpar seleção
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-auto divide-y divide-slate-200 dark:divide-slate-800">
                  {hasInvs && (
                    <div>
                      {hasBats && (
                        <div className="px-4 py-2 bg-slate-100/80 dark:bg-slate-800/70 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                          Inversores detectados ({invDatasheetInverters.length})
                        </div>
                      )}
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                          <tr>
                            <th className="py-2.5 px-4 w-10 text-center">Importar</th>
                            <th className="py-2.5 px-3">Modelo do inversor</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Tipo</th>
                            <th className="py-2.5 px-3 text-center whitespace-nowrap">
                              Potência CA
                            </th>
                            <th className="py-2.5 px-3 text-center whitespace-nowrap">
                              MPPTs / Máx. CC
                            </th>
                            <th className="py-2.5 px-3 text-center whitespace-nowrap">
                              Rede / Eficiência
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                          {invDatasheetInverters.map((variant) => {
                            const duplicateMatch = invDupByKey.get(variant.key);
                            const isDuplicate = Boolean(duplicateMatch);
                            const isChecked = variant.selected && !isDuplicate;

                            return (
                              <tr
                                key={variant.key}
                                onClick={() => {
                                  if (isDuplicate) return;
                                  setInvDatasheetInverters((prev) =>
                                    prev.map((m) =>
                                      m.key === variant.key
                                        ? { ...m, selected: !m.selected }
                                        : m,
                                    ),
                                  );
                                }}
                                className={`transition-colors ${
                                  isDuplicate
                                    ? 'bg-slate-50/90 dark:bg-slate-950/60 cursor-not-allowed'
                                    : isChecked
                                      ? 'bg-orange-50/50 dark:bg-orange-950/20 cursor-pointer'
                                      : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer'
                                }`}
                              >
                                <td
                                  className="py-3 px-4 text-center"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    disabled={isDuplicate}
                                    onChange={(e) => {
                                      if (isDuplicate) return;
                                      setInvDatasheetInverters((prev) =>
                                        prev.map((m) =>
                                          m.key === variant.key
                                            ? { ...m, selected: e.target.checked }
                                            : m,
                                        ),
                                      );
                                    }}
                                    aria-label={
                                      isDuplicate
                                        ? `${variant.model} já cadastrado no banco`
                                        : `Selecionar ${variant.model}`
                                    }
                                    className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-orange-700 focus:ring-orange-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-45"
                                  />
                                </td>
                                <td
                                  className="py-2.5 px-3"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <input
                                    type="text"
                                    value={variant.model}
                                    onChange={(e) =>
                                      setInvDatasheetInverters((prev) =>
                                        prev.map((m) =>
                                          m.key === variant.key
                                            ? { ...m, model: e.target.value }
                                            : m,
                                        ),
                                      )
                                    }
                                    className={`w-full h-8 px-2.5 text-xs font-medium bg-white dark:bg-slate-950 border rounded focus:outline-none focus:border-orange-600 ${
                                      isDuplicate
                                        ? 'border-amber-300 dark:border-amber-800 text-slate-600 dark:text-slate-400'
                                        : 'border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                                    }`}
                                  />
                                  {isDuplicate && duplicateMatch && (
                                    <span className="inline-flex items-center gap-1 mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                                      <Ban className="w-3 h-3 shrink-0" />
                                      Já cadastrado ({duplicateMatch.brand}{' '}
                                      {duplicateMatch.model}) — importação bloqueada
                                    </span>
                                  )}
                                </td>
                                <td className="py-3 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap font-medium">
                                  {variant.inverter_type === 'Microinversor'
                                    ? 'Microinversor'
                                    : variant.inverter_type === 'Híbrido'
                                      ? 'Híbrido'
                                      : 'String'}
                                </td>
                                <td className="py-3 px-3 text-center font-semibold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                                  {formatNumber(variant.nominal_power_kw, 2)} kW
                                </td>
                                <td className="py-3 px-3 text-center text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                                  {variant.mppt_count}{' '}
                                  {variant.inverter_type === 'Microinversor'
                                    ? 'entr.'
                                    : 'MPPT'}{' '}
                                  · {formatNumber(variant.max_dc_power_kw, 2)} kW
                                </td>
                                <td className="py-3 px-3 text-center text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                                  {variant.phase === 'trifasico' ? 'Tri' : 'Mono/Bi'}{' '}
                                  {variant.voltage} ·{' '}
                                  {formatNumber(variant.inverter_efficiency_pct, 1)}%
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {hasBats && (
                    <div>
                      {hasInvs && (
                        <div className="px-4 py-2 bg-emerald-50/80 dark:bg-emerald-950/40 text-[11px] font-semibold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                          Baterias detectadas ({invDatasheetBatteries.length})
                        </div>
                      )}
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                          <tr>
                            <th className="py-2.5 px-4 w-10 text-center">Importar</th>
                            <th className="py-2.5 px-3">Modelo da bateria</th>
                            <th className="py-2.5 px-3 text-center whitespace-nowrap">
                              Capacidade
                            </th>
                            <th className="py-2.5 px-3 text-center whitespace-nowrap">
                              Tensão
                            </th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Química</th>
                            <th className="py-2.5 px-3 text-center whitespace-nowrap">
                              DoD / Ciclos
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                          {invDatasheetBatteries.map((variant) => {
                            const duplicateMatch = batDupByKey.get(variant.key);
                            const isDuplicate = Boolean(duplicateMatch);
                            const isChecked = variant.selected && !isDuplicate;

                            return (
                              <tr
                                key={variant.key}
                                onClick={() => {
                                  if (isDuplicate) return;
                                  setInvDatasheetBatteries((prev) =>
                                    prev.map((m) =>
                                      m.key === variant.key
                                        ? { ...m, selected: !m.selected }
                                        : m,
                                    ),
                                  );
                                }}
                                className={`transition-colors ${
                                  isDuplicate
                                    ? 'bg-slate-50/90 dark:bg-slate-950/60 cursor-not-allowed'
                                    : isChecked
                                      ? 'bg-orange-50/50 dark:bg-orange-950/20 cursor-pointer'
                                      : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer'
                                }`}
                              >
                                <td
                                  className="py-3 px-4 text-center"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    disabled={isDuplicate}
                                    onChange={(e) => {
                                      if (isDuplicate) return;
                                      setInvDatasheetBatteries((prev) =>
                                        prev.map((m) =>
                                          m.key === variant.key
                                            ? { ...m, selected: e.target.checked }
                                            : m,
                                        ),
                                      );
                                    }}
                                    aria-label={
                                      isDuplicate
                                        ? `${variant.model} já cadastrada no banco`
                                        : `Selecionar ${variant.model}`
                                    }
                                    className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-orange-700 focus:ring-orange-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-45"
                                  />
                                </td>
                                <td
                                  className="py-2.5 px-3"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <input
                                    type="text"
                                    value={variant.model}
                                    onChange={(e) =>
                                      setInvDatasheetBatteries((prev) =>
                                        prev.map((m) =>
                                          m.key === variant.key
                                            ? { ...m, model: e.target.value }
                                            : m,
                                        ),
                                      )
                                    }
                                    className={`w-full h-8 px-2.5 text-xs font-medium bg-white dark:bg-slate-950 border rounded focus:outline-none focus:border-orange-600 ${
                                      isDuplicate
                                        ? 'border-amber-300 dark:border-amber-800 text-slate-600 dark:text-slate-400'
                                        : 'border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                                    }`}
                                  />
                                  {isDuplicate && duplicateMatch && (
                                    <span className="inline-flex items-center gap-1 mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                                      <Ban className="w-3 h-3 shrink-0" />
                                      Já cadastrada ({duplicateMatch.brand}{' '}
                                      {duplicateMatch.model}) — importação bloqueada
                                    </span>
                                  )}
                                </td>
                                <td className="py-3 px-3 text-center font-semibold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                                  {formatNumber(variant.capacity_kwh, 2)} kWh
                                </td>
                                <td className="py-3 px-3 text-center text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                                  {formatNumber(variant.battery_voltage_v, 1)} V
                                </td>
                                <td className="py-3 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                  {variant.battery_chemistry}
                                </td>
                                <td className="py-3 px-3 text-center text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                                  DoD {variant.dod_pct}% ·{' '}
                                  {formatNumber(variant.cycles, 0)} ciclos
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={savingInvBatch}
                    onClick={() => setShowInvDatasheetModal(false)}
                    className="h-9 px-3 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Fechar
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    {selectedInvs.length === 1 && selectedBats.length === 0 && (
                      <button
                        type="button"
                        disabled={savingInvBatch}
                        onClick={() => {
                          applyInverterVariantToSingleForm(selectedInvs[0]);
                          setShowInvDatasheetModal(false);
                        }}
                        className="h-9 px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Carregar no formulário
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={
                        savingInvBatch || selectedCount === 0 || !invBrand.trim()
                      }
                      onClick={handleSaveSelectedInverterDatasheetModels}
                      className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-50 rounded-md transition-colors"
                    >
                      {savingInvBatch ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : allAlreadyRegistered ? (
                        <Ban className="w-3.5 h-3.5" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      {savingInvBatch
                        ? 'Salvando no banco...'
                        : allAlreadyRegistered
                          ? 'Todos já cadastrados'
                          : selectedCount === 1
                            ? selectedBats.length === 1
                              ? 'Cadastrar 1 bateria no banco'
                              : 'Cadastrar 1 inversor no banco'
                            : hasBats && !hasInvs
                              ? `Cadastrar ${selectedCount} baterias no banco`
                              : hasInvs && !hasBats
                                ? `Cadastrar ${selectedCount} inversores no banco`
                                : `Cadastrar ${selectedCount} equipamentos no banco`}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
      {showBatDatasheetModal && batDatasheetModels.length > 0 && (() => {
        const resolvedBrand =
          matchRegisteredBrand(batBrand, allEquipmentBrands).value || batBrand.trim();
        const duplicateByKey = new Map<string, OrnerStockItem | undefined>(
          batDatasheetModels.map((b) => [
            b.key,
            findExistingDuplicateBattery(
              resolvedBrand,
              b.model,
              b.capacity_kwh,
              batteriesCatalog,
            ),
          ]),
        );
        const duplicateCount = batDatasheetModels.filter((b) =>
          Boolean(duplicateByKey.get(b.key)),
        ).length;
        const availableCount = batDatasheetModels.length - duplicateCount;
        const selectedList = batDatasheetModels.filter(
          (b) => b.selected && !duplicateByKey.get(b.key),
        );
        const selectedCount = selectedList.length;
        const allAlreadyRegistered = availableCount === 0;

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Selecionar modelos de bateria do datasheet para cadastrar"
            onClick={() => !savingBatBatch && setShowBatDatasheetModal(false)}
            className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[1px] flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-4xl max-h-[90vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl overflow-hidden flex flex-col"
            >
              <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Selecionar modelos de bateria do datasheet
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {batDatasheet?.name ? `${batDatasheet.name} · ` : ''}
                    {batDatasheetModels.length} modelos encontrados · Cada bateria selecionada será cadastrada individualmente no banco de dados
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingBatBatch}
                  onClick={() => setShowBatDatasheetModal(false)}
                  aria-label="Fechar seleção de baterias"
                  className="h-8 w-8 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {allAlreadyRegistered && (
                <div className="mx-5 mt-3 px-3 py-2.5 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <Ban className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                  <span>
                    Todas as baterias encontradas neste datasheet já estão cadastradas no banco de dados. A importação está bloqueada para evitar duplicação.
                  </span>
                </div>
              )}

              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Fabricante *
                    </label>
                    {batBrandMatchedFromSystem && (
                      <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                        Descrição puxada do cadastro
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    list="registered-battery-brands-list"
                    value={batBrand}
                    onChange={(e) => {
                      setBatBrand(e.target.value);
                      setBatBrandMatchedFromSystem(false);
                    }}
                    placeholder="Ex.: Deye, Dyness, Pylontech, BYD"
                    className={inputBase}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Fornecedor / Distribuidor (opcional)
                    </label>
                    {batSupplierMatchedFromSystem && (
                      <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                        Fornecedor cadastrado no sistema
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    list="registered-suppliers-list"
                    value={batDistributor}
                    onChange={(e) => {
                      setBatDistributor(e.target.value);
                      setBatSupplierId(undefined);
                      setBatSupplierMatchedFromSystem(false);
                    }}
                    placeholder="Ex.: BelEnergy, Aldo Solar"
                    className={inputBase}
                  />
                </div>
              </div>

              <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 dark:text-slate-400 tabular-nums">
                  <strong className="text-slate-900 dark:text-slate-100">
                    {selectedCount}
                  </strong>{' '}
                  de {availableCount}{' '}
                  {availableCount === 1
                    ? 'bateria nova selecionada'
                    : 'baterias novas selecionadas'}
                  {duplicateCount > 0 && (
                    <>
                      {' · '}
                      <span className="text-amber-700 dark:text-amber-400 font-medium">
                        {duplicateCount}{' '}
                        {duplicateCount === 1
                          ? 'já cadastrada (bloqueada)'
                          : 'já cadastradas (bloqueadas)'}
                      </span>
                    </>
                  )}
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={availableCount === 0}
                    onClick={() =>
                      setBatDatasheetModels((prev) =>
                        prev.map((m) => ({
                          ...m,
                          selected: !duplicateByKey.get(m.key),
                        })),
                      )
                    }
                    className="font-medium text-orange-700 dark:text-orange-400 hover:underline disabled:opacity-40 disabled:no-underline"
                  >
                    {duplicateCount > 0 ? 'Selecionar novas' : 'Selecionar todos'}
                  </button>
                  <button
                    type="button"
                    disabled={selectedCount === 0}
                    onClick={() =>
                      setBatDatasheetModels((prev) =>
                        prev.map((m) => ({ ...m, selected: false })),
                      )
                    }
                    className="font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-40"
                  >
                    Limpar seleção
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="py-2.5 px-4 w-10 text-center">Importar</th>
                      <th className="py-2.5 px-3">Modelo da bateria</th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap">
                        Capacidade
                      </th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap">
                        Tensão
                      </th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Química</th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap">
                        DoD / Ciclos
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {batDatasheetModels.map((variant) => {
                      const duplicateMatch = duplicateByKey.get(variant.key);
                      const isDuplicate = Boolean(duplicateMatch);
                      const isChecked = variant.selected && !isDuplicate;

                      return (
                        <tr
                          key={variant.key}
                          onClick={() => {
                            if (isDuplicate) return;
                            setBatDatasheetModels((prev) =>
                              prev.map((m) =>
                                m.key === variant.key
                                  ? { ...m, selected: !m.selected }
                                  : m,
                              ),
                            );
                          }}
                          className={`transition-colors ${
                            isDuplicate
                              ? 'bg-slate-50/90 dark:bg-slate-950/60 cursor-not-allowed'
                              : isChecked
                                ? 'bg-orange-50/50 dark:bg-orange-950/20 cursor-pointer'
                                : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer'
                          }`}
                        >
                          <td
                            className="py-3 px-4 text-center"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              disabled={isDuplicate}
                              onChange={(e) => {
                                if (isDuplicate) return;
                                setBatDatasheetModels((prev) =>
                                  prev.map((m) =>
                                    m.key === variant.key
                                      ? { ...m, selected: e.target.checked }
                                      : m,
                                  ),
                                );
                              }}
                              aria-label={
                                isDuplicate
                                  ? `${variant.model} já cadastrada no banco`
                                  : `Selecionar ${variant.model}`
                              }
                              className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-orange-700 focus:ring-orange-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-45"
                            />
                          </td>
                          <td
                            className="py-2.5 px-3"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="text"
                              value={variant.model}
                              onChange={(e) =>
                                setBatDatasheetModels((prev) =>
                                  prev.map((m) =>
                                    m.key === variant.key
                                      ? { ...m, model: e.target.value }
                                      : m,
                                  ),
                                )
                              }
                              className={`w-full h-8 px-2.5 text-xs font-medium bg-white dark:bg-slate-950 border rounded focus:outline-none focus:border-orange-600 ${
                                isDuplicate
                                  ? 'border-amber-300 dark:border-amber-800 text-slate-600 dark:text-slate-400'
                                  : 'border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                              }`}
                            />
                            {isDuplicate && duplicateMatch && (
                              <span className="inline-flex items-center gap-1 mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                                <Ban className="w-3 h-3 shrink-0" />
                                Já cadastrada ({duplicateMatch.brand}{' '}
                                {duplicateMatch.model}) — importação bloqueada
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-center font-semibold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                            {formatNumber(variant.capacity_kwh, 2)} kWh
                          </td>
                          <td className="py-3 px-3 text-center text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                            {formatNumber(variant.battery_voltage_v, 1)} V
                          </td>
                          <td className="py-3 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {variant.battery_chemistry}
                          </td>
                          <td className="py-3 px-3 text-center text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                            DoD {variant.dod_pct}% · {formatNumber(variant.cycles, 0)}{' '}
                            ciclos
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={savingBatBatch}
                  onClick={() => setShowBatDatasheetModal(false)}
                  className="h-9 px-3 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Fechar
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedCount === 1 && (
                    <button
                      type="button"
                      disabled={savingBatBatch}
                      onClick={() => {
                        applyBatteryVariantToSingleForm(selectedList[0]);
                        setShowBatDatasheetModal(false);
                      }}
                      className="h-9 px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Carregar no formulário
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={
                      savingBatBatch || selectedCount === 0 || !batBrand.trim()
                    }
                    onClick={handleSaveSelectedBatteryDatasheetModels}
                    className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-medium text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-50 rounded-md transition-colors"
                  >
                    {savingBatBatch ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : allAlreadyRegistered ? (
                      <Ban className="w-3.5 h-3.5" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    {savingBatBatch
                      ? 'Salvando no banco...'
                      : allAlreadyRegistered
                        ? 'Todas as baterias já cadastradas'
                        : selectedCount === 1
                          ? 'Cadastrar 1 bateria no banco'
                          : `Cadastrar ${selectedCount} baterias no banco`}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
      {previewDatasheet && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Datasheet de ${previewDatasheet.title}`}
          onClick={() => setPreviewDatasheet(null)}
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[90vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl overflow-hidden flex flex-col"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {previewDatasheet.title}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {previewDatasheet.fileName}
                  {previewDatasheet.sizeBytes
                    ? ` · ${formatFileSize(previewDatasheet.sizeBytes)}`
                    : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewDatasheet.dataUrl}
                  download={previewDatasheet.fileName}
                  className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  Baixar
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewDatasheet(null)}
                  aria-label="Fechar visualização do datasheet"
                  className="h-8 w-8 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-[65vh] bg-slate-100 dark:bg-slate-950 overflow-auto flex items-center justify-center p-2">
              {previewDatasheet.mimeType === 'application/pdf' ? (
                <iframe
                  src={previewDatasheet.dataUrl}
                  title={previewDatasheet.fileName}
                  className="w-full h-[72vh] rounded border border-slate-200 dark:border-slate-800 bg-white"
                />
              ) : (
                <img
                  src={previewDatasheet.dataUrl}
                  alt={previewDatasheet.fileName}
                  className="max-w-full max-h-[72vh] object-contain rounded"
                />
              )}
            </div>
          </div>
        </div>
      )}
      <datalist id="registered-suppliers-list">
        {existingDistributorNames.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </div>
  );
}
