import { authService } from '../../../../services/authService';
import { buildCurvesForPlant } from '../data/initialSolarData';
import {
  BRAND_CATALOG,
  PlantStatus,
  SolarBrand,
  SolarPlant,
} from '../types/solar';
import { computePlantTodayPr } from '../utils/solarPerformance';

export interface ConnectorStatusItem {
  brand: SolarBrand;
  name: string;
  portalName: string;
  configured: boolean;
  requiredEnvVars: string[];
  missingEnvVars: string[];
  optionalEnvVars: string[];
  authMethod: string;
  authMode?: 'direct_login' | 'openapi';
  availableAuthModes?: Array<'direct_login' | 'openapi'>;
  accountLabel?: string;
  supportsCredentialForm?: boolean;
  credentialSource?: 'vault' | 'env';
  credentialUsername?: string;
  credentialUpdatedAt?: string;
}

export interface SavePortalCredentialResponse {
  ok: boolean;
  saved?: boolean;
  persisted?: boolean;
  brand?: SolarBrand;
  username?: string;
  updatedAt?: string;
  plantCount?: number;
  syncedAt?: string;
  message?: string;
  error?: string;
}

export interface ConnectorStatusResponse {
  ok: boolean;
  configuredCount: number;
  totalCount: number;
  connectors: ConnectorStatusItem[];
}

export interface ConnectorTestResponse {
  ok: boolean;
  brand: SolarBrand;
  configured: boolean;
  plantCount: number;
  syncedAt: string;
  message: string;
  error?: string;
}

export interface NormalizedExternalPlant {
  externalPlantId: string;
  clientName: string;
  plantName: string;
  city: string;
  state: string;
  brand: SolarBrand;
  inverterModel: string;
  serialNumber: string;
  dataloggerId: string;
  installedKwp: number;
  currentPowerKw: number;
  todayEnergyKwh: number;
  monthEnergyKwh: number;
  totalEnergyMwh: number;
  status: PlantStatus;
  faultCode?: string;
  faultMessage?: string;
  lastSyncAt: string;
}

export interface ConnectorSyncResponse {
  ok: boolean;
  syncedAt: string;
  liveBrands: SolarBrand[];
  results: Array<{
    brand: SolarBrand;
    configured: boolean;
    ok: boolean;
    plantCount: number;
    message: string;
    syncedAt: string;
  }>;
  plants: NormalizedExternalPlant[];
  error?: string;
}

export async function fetchConnectorStatuses(): Promise<ConnectorStatusResponse> {
  const res = await fetch('/api/connectors/status', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Falha ao consultar conectores (HTTP ${res.status})`);
  }
  return (await res.json()) as ConnectorStatusResponse;
}

export async function testBrandConnector(
  brand: SolarBrand,
  signal?: AbortSignal
): Promise<ConnectorTestResponse> {
  const res = await fetch(`/api/connectors/test/${encodeURIComponent(brand)}`, {
    method: 'POST',
    headers: { Accept: 'application/json' },
    signal,
  });
  const payload = (await res.json()) as ConnectorTestResponse;
  if (!res.ok && !payload.message) {
    throw new Error(payload.error || `Erro HTTP ${res.status}`);
  }
  return payload;
}

function getCallerAuthHeaders(): Record<string, string> {
  const session = authService.getSession();
  if (!session?.id || !session?.email) return {};
  return {
    'x-orner-user-id': String(session.id),
    'x-orner-user-email': String(session.email),
  };
}

export async function savePortalCredentialApi(params: {
  brand: SolarBrand;
  username: string;
  password: string;
}): Promise<SavePortalCredentialResponse> {
  const res = await fetch('/api/connectors/credentials', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...getCallerAuthHeaders(),
    },
    body: JSON.stringify({
      brand: params.brand,
      username: params.username.trim(),
      password: params.password,
    }),
  });
  const payload = (await res.json()) as SavePortalCredentialResponse;
  if (!res.ok) {
    return {
      ok: false,
      error: payload.error || `Falha ao salvar credencial (HTTP ${res.status})`,
    };
  }
  return payload;
}

export async function deletePortalCredentialApi(
  brand: SolarBrand,
): Promise<{ ok: boolean; message?: string; error?: string }> {
  const res = await fetch(
    `/api/connectors/credentials?brand=${encodeURIComponent(brand)}`,
    {
      method: 'DELETE',
      headers: {
        Accept: 'application/json',
        ...getCallerAuthHeaders(),
      },
    },
  );
  const payload = (await res.json()) as {
    ok: boolean;
    message?: string;
    error?: string;
  };
  if (!res.ok) {
    return {
      ok: false,
      error: payload.error || `Falha ao remover credencial (HTTP ${res.status})`,
    };
  }
  return payload;
}

export type HistoryPeriod = 'day' | 'week' | 'month' | 'year';

export interface HistoryDataPoint {
  label: string;
  value: number;
  sublabel?: string;
}

export interface PlantHistoryResponse {
  ok: boolean;
  brand: SolarBrand;
  period: HistoryPeriod;
  unit: 'kWh' | 'kW';
  totalKwh: number;
  peakValue: number;
  points: HistoryDataPoint[];
  source: string;
  dateLabel: string;
  fetchedAt: string;
  message?: string;
}

export interface ModuleChannelInfo {
  channel: string;
  sublabel?: string;
  powerW?: number;
  voltageV?: number;
  currentA?: number;
  todayKwh?: number;
  status: PlantStatus;
}

export interface DeviceArchitectureNode {
  id: string;
  name: string;
  model: string;
  role: 'microinverter' | 'inverter' | 'ecu';
  parentId?: string;
  status: PlantStatus;
  channels: ModuleChannelInfo[];
}

export interface PlantLiveMetrics {
  currentPowerKw?: number;
  todayEnergyKwh?: number;
  monthEnergyKwh?: number;
  totalEnergyMwh?: number;
}

export interface PlantArchitectureResponse {
  ok: boolean;
  brand: SolarBrand;
  architectureType: 'microinverter' | 'string_mppt';
  summaryText: string;
  note?: string;
  devices: DeviceArchitectureNode[];
  liveMetrics?: PlantLiveMetrics;
  fetchedAt: string;
  message?: string;
}

export async function fetchPlantHistoryApi(params: {
  brand: SolarBrand;
  externalPlantId: string;
  serialNumber?: string;
  dataloggerId?: string;
  period: HistoryPeriod;
  date?: string;
  signal?: AbortSignal;
}): Promise<PlantHistoryResponse> {
  const qs = new URLSearchParams({
    brand: params.brand,
    externalPlantId: params.externalPlantId,
    period: params.period,
  });
  if (params.serialNumber) qs.set('serialNumber', params.serialNumber);
  if (params.dataloggerId) qs.set('dataloggerId', params.dataloggerId);
  if (params.date) qs.set('date', params.date);

  const res = await fetch(`/api/connectors/plant-history?${qs.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: params.signal,
  });
  const payload = (await res.json()) as PlantHistoryResponse;
  if (!res.ok && !payload.message) {
    throw new Error(`Falha ao consultar histórico (HTTP ${res.status})`);
  }
  return payload;
}

export async function fetchPlantArchitectureApi(params: {
  brand: SolarBrand;
  externalPlantId: string;
  serialNumber?: string;
  dataloggerId?: string;
  signal?: AbortSignal;
}): Promise<PlantArchitectureResponse> {
  const qs = new URLSearchParams({
    brand: params.brand,
    externalPlantId: params.externalPlantId,
  });
  if (params.serialNumber) qs.set('serialNumber', params.serialNumber);
  if (params.dataloggerId) qs.set('dataloggerId', params.dataloggerId);

  const res = await fetch(`/api/connectors/plant-architecture?${qs.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: params.signal,
  });
  const payload = (await res.json()) as PlantArchitectureResponse;
  if (!res.ok && !payload.message) {
    throw new Error(`Falha ao consultar módulos/MPPT (HTTP ${res.status})`);
  }
  return payload;
}

export async function syncServerConnectors(
  brands?: SolarBrand[],
  options?: { forceApSystems?: boolean }
): Promise<ConnectorSyncResponse> {
  const body: Record<string, unknown> = {};
  if (brands) body.brands = brands;
  if (options?.forceApSystems) body.forceApSystems = true;

  const res = await fetch('/api/connectors/sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });
  const payload = (await res.json()) as ConnectorSyncResponse;
  if (!res.ok) {
    throw new Error(payload.error || `Erro ao sincronizar (HTTP ${res.status})`);
  }
  return payload;
}

export function convertExternalPlantsToPortfolio(
  externalPlants: NormalizedExternalPlant[]
): SolarPlant[] {
  return externalPlants.map((ext, idx) => {
    const curves = buildCurvesForPlant(
      ext.installedKwp,
      ext.status,
      0.94,
      idx + 1
    );
    const performanceRatio = computePlantTodayPr({
      status: ext.status,
      installedKwp: ext.installedKwp,
      todayEnergyKwh: ext.todayEnergyKwh,
      currentPowerKw: ext.currentPowerKw,
      monthEnergyKwh: ext.monthEnergyKwh,
      expectedFullDayKwh: curves.expectedTodayKwh,
      lastSyncAt: ext.lastSyncAt,
    });

    return {
      id: ext.externalPlantId,
      externalClientId: ext.externalPlantId,
      clientName: ext.clientName,
      clientPhone: '',
      plantName: ext.plantName,
      city: ext.city,
      state: ext.state,
      brand: ext.brand,
      portalName: BRAND_CATALOG[ext.brand].portal,
      inverterModel: ext.inverterModel,
      serialNumber: ext.serialNumber,
      dataloggerId: ext.dataloggerId,
      installedKwp: ext.installedKwp,
      currentPowerKw: ext.currentPowerKw,
      todayEnergyKwh: ext.todayEnergyKwh,
      expectedTodayKwh: curves.expectedTodayKwh,
      monthEnergyKwh: ext.monthEnergyKwh,
      totalEnergyMwh: ext.totalEnergyMwh,
      performanceRatio,
      status: ext.status,
      faultCode: ext.faultCode,
      faultMessage: ext.faultMessage,
      lastSyncAt: ext.lastSyncAt,
      hourlyCurve: curves.hourlyCurve,
      dailyHistory: curves.dailyHistory,
      monthlyHistory: curves.monthlyHistory,
    };
  });
}

export function mergeExternalPlantsIntoPortfolio(
  _currentPlants: SolarPlant[],
  externalPlants: NormalizedExternalPlant[],
  liveBrands: SolarBrand[]
): SolarPlant[] {
  if (liveBrands.length === 0) {
    return [];
  }
  return convertExternalPlantsToPortfolio(externalPlants);
}
