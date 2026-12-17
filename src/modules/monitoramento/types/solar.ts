export type SolarBrand =
  | 'growatt'
  | 'foxess'
  | 'deye'
  | 'apsystems'
  | 'goodwe'
  | 'intelbras';

export type PlantStatus = 'online' | 'warning' | 'offline';

export type AlertSeverity = 'critical' | 'warning' | 'info';

export type ActiveView =
  | 'overview'
  | 'systems'
  | 'clients'
  | 'alerts'
  | 'connectors';

export interface HourlyPoint {
  hour: string;
  kw: number;
  expectedKw: number;
}

export interface DailyPoint {
  date: string;
  label: string;
  kwh: number;
  expectedKwh: number;
}

export interface MonthlyPoint {
  month: string;
  kwh: number;
  expectedKwh: number;
}

export interface SolarPlant {
  id: string;
  externalClientId: string;
  clientName: string;
  clientPhone: string;
  plantName: string;
  city: string;
  state: string;
  brand: SolarBrand;
  portalName: string;
  inverterModel: string;
  serialNumber: string;
  dataloggerId: string;
  installedKwp: number;
  currentPowerKw: number;
  todayEnergyKwh: number;
  expectedTodayKwh: number;
  monthEnergyKwh: number;
  totalEnergyMwh: number;
  performanceRatio: number;
  status: PlantStatus;
  faultCode?: string;
  faultMessage?: string;
  lastSyncAt: string;
  hourlyCurve: HourlyPoint[];
  dailyHistory: DailyPoint[];
  monthlyHistory: MonthlyPoint[];
  notes?: string;
}

export interface SolarAlert {
  id: string;
  plantId: string;
  clientName: string;
  plantName: string;
  brand: SolarBrand;
  severity: AlertSeverity;
  code: string;
  title: string;
  description: string;
  occurredAt: string;
  resolved: boolean;
  resolvedAt?: string;
  technicianNote?: string;
}

export interface BrandMeta {
  id: SolarBrand;
  name: string;
  portal: string;
  apiProtocol: string;
  architecture: string;
  chartColor: string;
  accentText: string;
  accentBg: string;
}

export const BRAND_CATALOG: Record<SolarBrand, BrandMeta> = {
  growatt: {
    id: 'growatt',
    name: 'Growatt',
    portal: 'ShineServer / ShinePhone',
    apiProtocol: 'Growatt OpenAPI v1 (REST + Token)',
    architecture: 'Inversores String e Híbridos',
    chartColor: '#059669',
    accentText: 'text-emerald-700 dark:text-emerald-400',
    accentBg: 'bg-emerald-600',
  },
  foxess: {
    id: 'foxess',
    name: 'FoxESS',
    portal: 'FoxCloud 2.0',
    apiProtocol: 'FoxESS OpenAPI (HMAC-SHA256)',
    architecture: 'Inversores String, Trifásicos e BESS',
    chartColor: '#EA580C',
    accentText: 'text-orange-700 dark:text-orange-400',
    accentBg: 'bg-orange-600',
  },
  deye: {
    id: 'deye',
    name: 'Deye',
    portal: 'SOLARMAN Business / DeyeCloud',
    apiProtocol: 'SOLARMAN Business / DeyeCloud OpenAPI',
    architecture: 'Microinversores e Híbridos SUN',
    chartColor: '#0284C7',
    accentText: 'text-sky-700 dark:text-sky-400',
    accentBg: 'bg-sky-600',
  },
  apsystems: {
    id: 'apsystems',
    name: 'APsystems',
    portal: 'EMA Manager',
    apiProtocol: 'APsystems OpenAPI v2 (HMAC-SHA256)',
    architecture: 'Microinversores DS3D / QT2 + ECU',
    chartColor: '#4F46E5',
    accentText: 'text-indigo-700 dark:text-indigo-400',
    accentBg: 'bg-indigo-600',
  },
  goodwe: {
    id: 'goodwe',
    name: 'GoodWe',
    portal: 'SEMS Portal',
    apiProtocol: 'GoodWe SEMS Portal API v2',
    architecture: 'Inversores String, Trifásicos e Híbridos',
    chartColor: '#DC2626',
    accentText: 'text-red-700 dark:text-red-400',
    accentBg: 'bg-red-600',
  },
  intelbras: {
    id: 'intelbras',
    name: 'Intelbras Solar',
    portal: 'Intelbras Solar Monitoramento',
    apiProtocol: 'Portal Intelbras Solar (Login Direto)',
    architecture: 'Inversores On-Grid e Microinversores Intelbras',
    chartColor: '#00A335',
    accentText: 'text-emerald-700 dark:text-emerald-400',
    accentBg: 'bg-emerald-600',
  },
};

export const BRAND_ORDER: SolarBrand[] = [
  'growatt',
  'foxess',
  'deye',
  'apsystems',
  'goodwe',
  'intelbras',
];
