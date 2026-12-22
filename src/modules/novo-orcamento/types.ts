export type OrnerCollection =
  | 'orcamentos'
  | 'lavagem_clients'
  | 'stock_items'
  | 'suppliers'
  | 'instaladores'
  | 'system_configs';

export interface OrnerUser {
  id: string;
  name: string;
  profileId?: string;
  phone?: string;
  email?: string;
}

export interface OrnerDataProvider {
  getAll<T = any>(collection: OrnerCollection): Promise<T[]>;
  getById<T = any>(collection: OrnerCollection, id: string): Promise<T | null>;
  save<T = any>(collection: OrnerCollection, item: T): Promise<T>;
  update<T = any>(collection: OrnerCollection, id: string, partial: Partial<T>): Promise<T | null>;
  delete(collection: OrnerCollection, id: string): Promise<boolean>;
}

export type OrnerBudgetStatus =
  | 'Em Aberto'
  | 'Aprovado'
  | 'Finalizado'
  | 'Parado'
  | 'Perdido';

export interface OrnerClient {
  id: string;
  name: string;
  phone: string;
  cep: string;
  address: string;
  address_number: string;
  neighborhood?: string;
  complement: string;
  city: string;
  uf: string;
  plates_count: number;
  // Campos opcionais estendidos para orçamento fotovoltaico
  document?: string;
  email?: string;
  consumer_unit?: string;
  segment?: 'Residencial' | 'Comercial' | 'Industrial' | 'Rural';
}

export interface OrnerSupplier {
  id: string;
  name: string;
  cnpj?: string;
  phone?: string;
  email?: string;
  lead_time_days?: number;
}

export interface OrnerStockItem {
  id: string;
  category: 'modulo' | 'inversor' | 'bateria' | 'estrutura' | 'protecao' | string;
  name?: string;
  brand: string;
  model: string;
  sku?: string;
  supplier_id?: string;
  quantity: number;
  unit_cost: number;
  // Atributos de módulo fotovoltaico
  power_wp?: number;
  efficiency?: number;
  temp_coeff_pmax?: number; // Coef. de temperatura Pmax (%/°C, ex.: -0.29 N-Type vs -0.35 PERC)
  degradation_annual_pct?: number; // Degradação anual de datasheet (%/ano, ex.: 0.40)
  area_m2?: number;
  weight_kg?: number;
  technology?: string;
  warranty_product_years?: number;
  warranty_performance_years?: number;
  // Atributos de inversor
  inverter_type?: 'String' | 'Microinversor' | 'Híbrido';
  nominal_power_kw?: number;
  max_dc_power_kw?: number;
  mppt_count?: number;
  inverter_efficiency_pct?: number; // Eficiência europeia/CEC de datasheet (%, ex.: 98.2)
  voltage?: string;
  phase?: 'monofasico' | 'trifasico';
  warranty_years?: number;
  // Atributos de bateria (sistemas híbridos)
  capacity_kwh?: number;
  battery_voltage_v?: number;
  battery_chemistry?: string;
  dod_pct?: number;
  cycles?: number;
  // Metadados de sincronização de distribuidores no Brasil
  distributors?: string[];
  catalog_source?: 'local' | 'synced' | 'custom';
  synced_at?: string;
  // Datasheet anexado ao equipamento (salvo no banco para reutilização em futuros orçamentos)
  datasheet_name?: string;
  datasheet_mime?: string;
  datasheet_size_bytes?: number;
  datasheet_data_url?: string;
}

export interface BrandCatalogPreferences {
  moduleBrands: string[];
  stringInverterBrands: string[];
  microInverterBrands: string[];
  hybridInverterBrands: string[];
  batteryBrands?: string[];
  distributors: string[];
  autoSyncOnLoad: boolean;
  lastSyncedAt?: string;
}

export interface CatalogSyncSource {
  title: string;
  uri: string;
}

export type CatalogSyncItemAction = 'added' | 'updated';
export type CatalogSyncScope = 'selected' | 'all' | 'specific';
export type CatalogSyncSpecificCategory =
  | 'auto'
  | 'modulo'
  | 'string'
  | 'micro'
  | 'hibrido'
  | 'bateria';

export interface CatalogSyncRequestOptions {
  scope: CatalogSyncScope;
  specificQuery?: string;
  specificCategory?: CatalogSyncSpecificCategory;
}

export interface CatalogSyncItemSnapshot {
  id: string;
  action: CatalogSyncItemAction;
  category: 'modulo' | 'inversor' | 'bateria' | string;
  inverter_type?: 'String' | 'Microinversor' | 'Híbrido';
  brand: string;
  model: string;
  power_wp?: number;
  nominal_power_kw?: number;
  efficiency?: number;
  inverter_efficiency_pct?: number;
  mppt_count?: number;
  voltage?: string;
  phase?: 'monofasico' | 'trifasico';
  technology?: string;
  unit_cost?: number;
  distributors?: string[];
}

export interface CatalogSyncHistoryEntry {
  id: string;
  syncedAt: string;
  scope?: CatalogSyncScope;
  specificQuery?: string;
  addedCount: number;
  updatedCount: number;
  totalCount: number;
  modulesCount: number;
  stringInvertersCount: number;
  microInvertersCount: number;
  hybridInvertersCount: number;
  items: CatalogSyncItemSnapshot[];
  sources: CatalogSyncSource[];
  cached?: boolean;
}

export interface CatalogSyncSummary {
  syncedAt: string;
  scope: CatalogSyncScope;
  specificQuery?: string;
  addedCount: number;
  updatedCount: number;
  totalCount: number;
  modulesCount: number;
  stringInvertersCount: number;
  microInvertersCount: number;
  hybridInvertersCount: number;
  sources: CatalogSyncSource[];
  cached?: boolean;
  entry: CatalogSyncHistoryEntry;
}

export interface OrnerInstalador {
  id: string;
  nome: string;
  cep: string;
  endereco: string;
  cidade: string;
  uf: string;
  valor_km: number;
  ativo: boolean;
}

export interface OrnerSystemConfig {
  id: string;
  key: string;
  value: string | number | boolean;
  label?: string;
}

export type SizingMode = 'consumption' | 'bill' | 'power' | 'modules';
export type InverterTopology = 'string' | 'microinversor' | 'hibrido';
export type ConnectionPhase = 'monofasico' | 'bifasico' | 'trifasico';
export type GridVoltageOptionId =
  | 'mono_127'
  | 'mono_220'
  | 'bi_127_220'
  | 'bi_220_380'
  | 'bi_277_480'
  | 'tri_127_220'
  | 'tri_220_380'
  | 'tri_277_480';
export type RoofTypeId = 'ceramico' | 'fibrocimento' | 'metalico' | 'laje' | 'solo';
export type ShadingLevel = 'nenhum' | 'pouco' | 'medio' | 'alto';
export type OrientationId =
  | 'norte'
  | 'nordeste_noroeste'
  | 'leste_oeste'
  | 'sudeste_sudoeste'
  | 'sul';
export type ActiveTab =
  | 'formacao'
  | 'dimensionamento'
  | 'equipamentos'
  | 'catalogo'
  | 'financeiro'
  | 'proposta'
  | 'salvos';

export interface CitySolarData {
  id: string;
  city: string;
  state: string;
  region: string;
  utility: string;
  defaultTariff: number;
  hspAnnual: number;
  hspMonthly: [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
}

export interface RoofTypeOption {
  id: RoofTypeId;
  label: string;
  structureCostPerModule: number;
  tiltLossFactor: number;
  description: string;
}

export interface OrientationOption {
  id: OrientationId;
  label: string;
  azimuthRange: string;
  yieldFactor: number;
}

export interface PricingInputs {
  engineeringCost: number;
  installationPerKwp: number;
  bosPerKwp: number;
  extraFreightCost: number;
  installerId: string;
  distanceKm: number; // Distância só ida (cálculo usa ida e volta × valor_km)
  commissionPct: number;
  taxPct: number;
  marginPct: number;
  discountPct: number;
}

export interface FinancialInputs {
  tariffRPerKwh: number;
  fioBPct: number;
  simultaneityPct: number;
  applyLei14300: boolean;
  cipMonthly: number;
  energyInflationPct: number;
  annualDegradationPct: number;
  financingRateMonthlyPct: number;
  financingMonths: number;
}

export type QuoteAttachmentCategory =
  | 'conta_energia'
  | 'foto_local'
  | 'documento'
  | 'outro';

export type BillAuditCheckStatus = 'ok' | 'alerta' | 'info';

export interface BillAuditCheck {
  id: string;
  label: string;
  status: BillAuditCheckStatus;
  detail: string;
}

export interface EnergyBillAuditResult {
  status: 'ok' | 'alerta';
  summary: string;
  recommendation: string;
  fileName: string;
  analyzedAt: string;
  utilityName?: string;
  referenceMonth?: string;
  consumerUnit?: string;
  clientName?: string;
  clientDocument?: string;
  clientPhone?: string;
  clientEmail?: string;
  clientCep?: string;
  clientAddress?: string;
  clientAddressNumber?: string;
  clientNeighborhood?: string;
  clientComplement?: string;
  clientCity?: string;
  clientUf?: string;
  connectionPhase?: ConnectionPhase;
  segment?: ClientFormData['segment'];
  currentMonthKwh?: number;
  measuredKwh?: number;
  avgConsumptionKwh?: number;
  monthlyHistoryKwh?: [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  monthsDetectedCount: number;
  totalAmountBrl?: number;
  cipBrl?: number;
  effectiveTariffBrlPerKwh?: number;
  lateFeesOrFinesBrl?: number;
  tariffFlag?: string;
  hasSolarGdCredits?: boolean;
  billingType:
    | 'leitura_real'
    | 'media_estimada'
    | 'custo_disponibilidade'
    | 'impedimento_leitura'
    | 'desconhecido';
  checks: BillAuditCheck[];
}

export interface QuoteAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  category: QuoteAttachmentCategory;
  uploadedAt: string;
  dataUrl: string;
}

export interface ClientFormData {
  clientId?: string;
  name: string;
  document: string;
  phone: string;
  email: string;
  cep: string;
  address: string;
  addressNumber: string;
  neighborhood?: string;
  complement: string;
  city: string;
  uf: string;
  consumerUnit: string;
  segment: 'Residencial' | 'Comercial' | 'Industrial' | 'Rural';
}

export interface QuoteFormState {
  id: string;
  code: string;
  createdAt: string;
  validUntilDays: number;
  status: OrnerBudgetStatus;
  sellerName: string;
  sellerPhone?: string;
  sellerEmail?: string;
  companyName: string;
  client: ClientFormData;
  cityId: string;
  customUtility?: string;
  useCustomHsp: boolean;
  customHsp: number;
  sizingMode: SizingMode;
  avgConsumptionKwh: number;
  useMonthlyHistory: boolean;
  monthlyHistoryKwh: [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  monthlyBillR: number;
  targetPowerKwp: number;
  manualModuleCount: number;
  oversizeTargetPct: number;
  connectionPhase: ConnectionPhase;
  gridVoltage: GridVoltageOptionId;
  roofType: RoofTypeId;
  roofTiltDeg?: number;
  shadingLevel?: ShadingLevel;
  orientation: OrientationId;
  performanceRatioPct: number;
  performanceRatioCustomized?: boolean;
  inverterTopology: InverterTopology;
  moduleId: string;
  autoSelectInverter: boolean;
  inverterId: string;
  inverterQty: number;
  batteryId?: string;
  batteryQty?: number;
  backupTargetHours?: number;
  backupEssentialLoadKw?: number;
  externalFinalPrice?: number | null;
  pricing: PricingInputs;
  financial: FinancialInputs;
  paymentConditions?: string;
  exclusionsText?: string;
  internalNotes?: string;
  attachments?: QuoteAttachment[];
  billAudit?: EnergyBillAuditResult | null;
  notes: string;
}

export interface MonthlySimulationPoint {
  month: string;
  days: number;
  hsp: number;
  generationKwh: number;
  consumptionKwh: number;
  balanceKwh: number;
  billWithoutSolar: number;
  billWithSolar: number;
  savingsR: number;
}

export interface CashflowYearPoint {
  year: number;
  calendarYear?: number;
  fioBTransitionPct?: number;
  generationKwh: number;
  tariff: number;
  annualSavingsR: number;
  cumulativeSavingsR: number;
  netCashflowR: number;
}

export type FdiStatus = 'ideal' | 'atencao' | 'subdimensionado' | 'sobrecarga';

export interface SolarCalculationResult {
  effectiveAvgConsumptionKwh: number;
  availabilityCostKwh: number;
  compensableConsumptionKwh: number;
  annualHsp: number;
  effectivePr: number;
  idealTiltDeg: number;
  appliedTiltDeg: number;
  tiltYieldFactor: number;
  shadingLevel: ShadingLevel;
  shadingYieldFactor: number;
  topologyYieldFactor: number;
  moduleThermalFactor: number;
  inverterEfficiencyFactor: number;
  moduleTempCoeffPmax: number;
  inverterEfficiencyPct: number;
  inverterTopology: InverterTopology;
  specificYieldAnnual: number;
  specificYieldMonthly: number;
  requiredPowerKwp: number;
  moduleCount: number;
  installedPowerKwp: number;
  estimatedMonthlyGenKwh: number;
  estimatedAnnualGenKwh: number;
  coveragePct: number;
  selectedModule: OrnerStockItem;
  selectedInverter: OrnerStockItem;
  inverterQty: number;
  inverterTotalAcKw: number;
  isHybrid: boolean;
  selectedBattery?: OrnerStockItem;
  batteryQty: number;
  batteryTotalKwh: number;
  batteryUsableKwh: number;
  estimatedAutonomyHours: number;
  batteryCost: number;
  effectiveSimultaneityPct: number;
  fdiRatioPct: number;
  fdiStatus: FdiStatus;
  fdiMessage: string;
  gridCompatibilityWarning?: string;
  totalAreaM2: number;
  totalWeightKg: number;
  weightPerM2: number;
  modulesCost: number;
  inverterCost: number;
  structureCost: number;
  bosCost: number;
  kitTotalCost: number;
  installationCost: number;
  engineeringCost: number;
  displacementCost: number;
  valorKmAplicado: number;
  extraFreightCost: number;
  freightTotalCost: number;
  directCostTotal: number;
  commissionValue: number;
  taxValue: number;
  marginValue: number;
  subtotalBeforeDiscount: number;
  discountValue: number;
  finalPrice: number;
  usingExternalPrice: boolean;
  pricePerWp: number;
  avgBillWithoutSolar: number;
  avgBillWithSolar: number;
  monthlySavingsAvg: number;
  firstYearSavings: number;
  savings25Years: number;
  netProfit25Years: number;
  paybackYears: number;
  paybackMonthsRemainder: number;
  paybackTotalYears: number;
  referenceStartYear?: number;
  firstYearFioBTransitionPct?: number;
  irrAnnualPct: number;
  roi25YearsPct: number;
  financingInstallment: number;
  co2AvoidedTonsYear: number;
  co2Avoided25Years: number;
  treesEquivalent: number;
  monthlyData: MonthlySimulationPoint[];
  cashflow25Years: CashflowYearPoint[];
}

export interface OrnerCustosEstimados {
  modulos: number;
  inversores: number;
  estrutura: number;
  bos: number;
  instalacao: number;
  engenharia: number;
  deslocamento_instalador: number;
  frete_extra: number;
  custo_direto_total: number;
  comissao: number;
  impostos: number;
  margem_liquida: number;
  valor_venda_final: number;
}

export interface OrnerOrcamento {
  id: string;
  code: string;
  owner_id: string;
  owner_name?: string;
  savedAt: string;
  status: OrnerBudgetStatus;
  client_id?: string;
  formState: QuoteFormState;
  calculated: SolarCalculationResult;
  custos_estimados: OrnerCustosEstimados;
  variants?: Array<{
    name: string;
    formState: QuoteFormState;
    calculated: SolarCalculationResult;
  }>;
}

export interface NovoOrcamentoModuloControlHandle {
  getFormState: () => QuoteFormState;
  setFormState: (next: QuoteFormState) => void;
  getResult: () => SolarCalculationResult;
  setActiveTab: (tab: ActiveTab) => void;
  triggerSave: () => Promise<void>;
}

export interface NovoOrcamentoModuloProps {
  currentUser: OrnerUser;
  dataProvider: OrnerDataProvider;
  initialBudget?: any;
  externalFinalPrice?: number;
  catalogSyncEndpoint?: string;
  billImportEndpoint?: string;
  datasheetAnalyzeEndpoint?: string;
  onSaved?: (budget: OrnerOrcamento) => void | Promise<void>;
  onCancel?: () => void;
  onOpenSavedList?: () => void;
  renderPricingTab?: () => React.ReactNode;
  topOptionsBar?: React.ReactNode;
  activeVariantName?: string;
  externalClientName?: string;
  onSolarStateChange?: (payload: {
    formState: QuoteFormState;
    result: SolarCalculationResult;
    activeTab: ActiveTab;
  }) => void;
  solarControlRef?: { current: NovoOrcamentoModuloControlHandle | null };
  onBeforeSave?: (payload: OrnerOrcamento) => OrnerOrcamento;
  onSelectSavedQuote?: (quote: OrnerOrcamento) => void;
  onCreateNewQuote?: () => void;
  pricingValidated?: boolean;
  hideCatalogButton?: boolean;
  isReadOnly?: boolean;
}
