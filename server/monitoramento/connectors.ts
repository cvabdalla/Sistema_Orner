import crypto from 'node:crypto';
import {
  getResolvedPortalLogin,
  getSafePortalCredentialMeta,
} from './credentialStore.ts';

export type ServerSolarBrand =
  | 'growatt'
  | 'foxess'
  | 'deye'
  | 'apsystems'
  | 'goodwe'
  | 'intelbras';
export type ServerPlantStatus = 'online' | 'warning' | 'offline';

export interface NormalizedExternalPlant {
  externalPlantId: string;
  clientName: string;
  plantName: string;
  city: string;
  state: string;
  brand: ServerSolarBrand;
  inverterModel: string;
  serialNumber: string;
  dataloggerId: string;
  installedKwp: number;
  currentPowerKw: number;
  todayEnergyKwh: number;
  monthEnergyKwh: number;
  totalEnergyMwh: number;
  status: ServerPlantStatus;
  faultCode?: string;
  faultMessage?: string;
  lastSyncAt: string;
}

export interface ConnectorStatusInfo {
  brand: ServerSolarBrand;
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

export interface ConnectorSyncResult {
  brand: ServerSolarBrand;
  configured: boolean;
  ok: boolean;
  plants: NormalizedExternalPlant[];
  syncedAt: string;
  message: string;
}

const REQUEST_TIMEOUT_MS = 12_000;

export const GROWATT_BASE_URL = 'https://openapi.growatt.com';
export const GROWATT_WEB_URL = 'https://server.growatt.com';
export const GROWATT_OSS_URL = 'https://oss.growatt.com';
export const INTELBRAS_WEB_URL = 'http://solar-monitoramento.intelbras.com.br';
export const INTELBRAS_OSS_URL = 'http://solar-adm.intelbras.com.br';
export const FOXESS_BASE_URL = 'https://www.foxesscloud.com';
export const APSYSTEMS_BASE_URL = 'https://api.apsystemsema.com:9282';
export const APSYSTEMS_WEB_URL = 'https://www.apsystemsema.com';
export const SOLARMAN_BASE_URL = 'https://globalapi.solarmanpv.com';
export const SOLARMAN_WEB_PRO_URL = 'https://globalpro.solarmanpv.com';
export const SOLARMAN_WEB_HOME_URL = 'https://home.solarmanpv.com';
export const GOODWE_SEMSPLUS_LOGIN_URL =
  'https://semsplus.goodwe.com/web/sems/sems-user/api/v1/auth/cross-login';

export const DEYE_REGIONAL_HOSTS: Record<string, string> = {
  us1: 'https://us1-developer.deyecloud.com',
  eu1: 'https://eu1-developer.deyecloud.com',
  apc1: 'https://apc1-developer.deyecloud.com',
};

export function resolveSafeGoodWeApiBase(rawApiUrl: string): string {
  const fallback = 'https://www.semsportal.com/api/';
  if (!rawApiUrl) return fallback;
  try {
    const parsed = new URL(rawApiUrl);
    if (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'semsportal.com' ||
        parsed.hostname.endsWith('.semsportal.com') ||
        parsed.hostname === 'semsplus.goodwe.com')
    ) {
      const normalizedPath = parsed.pathname.endsWith('/')
        ? parsed.pathname
        : `${parsed.pathname}/`;
      return `${parsed.origin}${normalizedPath}`;
    }
  } catch {
    // Fall back to default official host
  }
  return fallback;
}

export function getEnv(name: string): string {
  const val = process.env[name];
  return typeof val === 'string' ? val.trim() : '';
}

export function safeNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function safeString(value: unknown, fallback = ''): string {
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return fallback;
}

export async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit
): Promise<{ status: number; data: Record<string, unknown> }> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await response.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = { rawText: text.slice(0, 200) };
  }
  return { status: response.status, data: parsed };
}

export async function getAllConnectorStatuses(): Promise<ConnectorStatusInfo[]> {
  const [deyeMeta, apSystemsMeta, goodWeMeta, intelbrasMeta, growattMeta] =
    await Promise.all([
      getSafePortalCredentialMeta('deye'),
      getSafePortalCredentialMeta('apsystems'),
      getSafePortalCredentialMeta('goodwe'),
      getSafePortalCredentialMeta('intelbras'),
      getSafePortalCredentialMeta('growatt'),
    ]);

  const definitions: Array<{
    brand: ServerSolarBrand;
    name: string;
    portalName: string;
    requiredEnvVars: string[];
    optionalEnvVars: string[];
    authMethod: string;
  }> = [
    {
      brand: 'growatt',
      name: 'Growatt',
      portalName: 'ShineServer / OpenAPI v1',
      requiredEnvVars: ['GROWATT_API_TOKEN'],
      optionalEnvVars: ['GROWATT_USERNAME', 'GROWATT_PASSWORD'],
      authMethod: 'Login direto ShineServer (Usuário + Senha) ou Token OpenAPI v1',
    },
    {
      brand: 'foxess',
      name: 'FoxESS',
      portalName: 'FoxCloud 2.0 OpenAPI',
      requiredEnvVars: ['FOXESS_API_KEY'],
      optionalEnvVars: [],
      authMethod: 'Assinatura MD5 + timestamp (FoxESS OpenAPI v0)',
    },
    {
      brand: 'deye',
      name: 'Deye',
      portalName: 'SOLARMAN Business / Smart',
      requiredEnvVars: ['SOLARMAN_USERNAME', 'SOLARMAN_PASSWORD'],
      optionalEnvVars: [
        'SOLARMAN_EMAIL',
        'SOLARMAN_ORG_ID',
        'SOLARMAN_PORTAL',
      ],
      authMethod: 'Login direto SOLARMAN (Nome de Usuário ou E-mail + Senha)',
    },
    {
      brand: 'apsystems',
      name: 'APsystems',
      portalName: 'APsystems EMA',
      requiredEnvVars: ['APSYSTEMS_USERNAME', 'APSYSTEMS_PASSWORD'],
      optionalEnvVars: ['APSYSTEMS_APP_ID', 'APSYSTEMS_APP_SECRET'],
      authMethod: 'Login direto no portal APsystems EMA (Usuário + Senha · sem limite de créditos)',
    },
    {
      brand: 'goodwe',
      name: 'GoodWe',
      portalName: 'SEMS Portal',
      requiredEnvVars: ['GOODWE_ACCOUNT', 'GOODWE_PASSWORD'],
      optionalEnvVars: [],
      authMethod: 'Login direto no portal GoodWe SEMS (E-mail + Senha)',
    },
    {
      brand: 'intelbras',
      name: 'Intelbras Solar',
      portalName: 'Intelbras Solar Monitoramento',
      requiredEnvVars: ['INTELBRAS_USERNAME', 'INTELBRAS_PASSWORD'],
      optionalEnvVars: [],
      authMethod: 'Login direto no portal Intelbras Solar (Usuário ou E-mail + Senha)',
    },
  ];

  return definitions.map((def) => {
    if (def.brand === 'growatt') {
      const hasDirect = growattMeta.configured;
      const hasToken = Boolean(getEnv('GROWATT_API_TOKEN'));
      const configured = hasDirect || hasToken;
      return {
        ...def,
        configured,
        missingEnvVars: configured ? [] : ['GROWATT_API_TOKEN'],
        authMode: hasDirect ? 'direct_login' : 'openapi',
        availableAuthModes: ['direct_login', 'openapi'],
        accountLabel: hasDirect
          ? growattMeta.username
          : hasToken
            ? 'Token OpenAPI v1 ativo no servidor'
            : undefined,
        supportsCredentialForm: true,
        credentialSource: growattMeta.source,
        credentialUsername: growattMeta.username,
        credentialUpdatedAt: growattMeta.updatedAt,
      };
    }

    if (def.brand === 'deye') {
      const hasDirect = deyeMeta.configured;
      const deyeCloudConfigured = Boolean(
        getEnv('DEYE_APP_ID') && getEnv('DEYE_APP_SECRET')
      );
      const configured = hasDirect || deyeCloudConfigured;
      return {
        ...def,
        configured,
        missingEnvVars: configured ? [] : ['SOLARMAN_USERNAME', 'SOLARMAN_PASSWORD'],
        authMode: hasDirect ? 'direct_login' : 'openapi',
        availableAuthModes: ['direct_login', 'openapi'],
        accountLabel: deyeMeta.username,
        supportsCredentialForm: true,
        credentialSource: deyeMeta.source,
        credentialUsername: deyeMeta.username,
        credentialUpdatedAt: deyeMeta.updatedAt,
      };
    }

    if (def.brand === 'apsystems') {
      const hasDirectLogin = apSystemsMeta.configured;
      const hasOpenApi = Boolean(
        getEnv('APSYSTEMS_APP_ID') && getEnv('APSYSTEMS_APP_SECRET')
      );

      if (hasDirectLogin) {
        return {
          ...def,
          portalName: 'APsystems EMA',
          configured: true,
          requiredEnvVars: ['APSYSTEMS_USERNAME', 'APSYSTEMS_PASSWORD'],
          missingEnvVars: [],
          optionalEnvVars: ['APSYSTEMS_APP_ID', 'APSYSTEMS_APP_SECRET'],
          authMethod:
            'Login direto no portal APsystems EMA (Usuário + Senha · sem limite de créditos)',
          authMode: 'direct_login',
          availableAuthModes: ['direct_login', 'openapi'],
          accountLabel: apSystemsMeta.username,
          supportsCredentialForm: true,
          credentialSource: apSystemsMeta.source,
          credentialUsername: apSystemsMeta.username,
          credentialUpdatedAt: apSystemsMeta.updatedAt,
        };
      }

      if (apSystemsMeta.needsReauth) {
        return {
          ...def,
          portalName: 'APsystems EMA',
          configured: true,
          requiredEnvVars: ['APSYSTEMS_USERNAME', 'APSYSTEMS_PASSWORD'],
          missingEnvVars: [],
          optionalEnvVars: ['APSYSTEMS_APP_ID', 'APSYSTEMS_APP_SECRET'],
          authMethod:
            'Reconfirme sua senha do portal APsystems EMA em Editar credencial (atualização permanente de criptografia)',
          authMode: 'direct_login',
          availableAuthModes: ['direct_login', 'openapi'],
          accountLabel: apSystemsMeta.username,
          supportsCredentialForm: true,
          credentialSource: 'vault',
          credentialUsername: apSystemsMeta.username,
          credentialUpdatedAt: apSystemsMeta.updatedAt,
        };
      }

      if (hasOpenApi) {
        return {
          ...def,
          portalName: 'APsystems EMA',
          configured: true,
          requiredEnvVars: ['APSYSTEMS_APP_ID', 'APSYSTEMS_APP_SECRET'],
          missingEnvVars: [],
          optionalEnvVars: ['APSYSTEMS_USERNAME', 'APSYSTEMS_PASSWORD'],
          authMethod:
            'Usando API legada (limite 1.000/mês) — informe seu Usuário e Senha do portal APsystems EMA para liberar acesso ilimitado',
          authMode: 'openapi',
          availableAuthModes: ['direct_login', 'openapi'],
          accountLabel: 'Conexão via API no servidor',
          supportsCredentialForm: true,
        };
      }

      return {
        ...def,
        portalName: 'APsystems EMA',
        configured: false,
        requiredEnvVars: ['APSYSTEMS_USERNAME', 'APSYSTEMS_PASSWORD'],
        missingEnvVars: ['APSYSTEMS_USERNAME', 'APSYSTEMS_PASSWORD'],
        optionalEnvVars: ['APSYSTEMS_APP_ID', 'APSYSTEMS_APP_SECRET'],
        authMode: 'direct_login',
        availableAuthModes: ['direct_login', 'openapi'],
        supportsCredentialForm: true,
      };
    }

    if (def.brand === 'goodwe') {
      return {
        ...def,
        configured: goodWeMeta.configured,
        missingEnvVars: goodWeMeta.configured
          ? []
          : ['GOODWE_ACCOUNT', 'GOODWE_PASSWORD'],
        authMode: 'direct_login',
        availableAuthModes: ['direct_login'],
        accountLabel: goodWeMeta.username,
        supportsCredentialForm: true,
        credentialSource: goodWeMeta.source,
        credentialUsername: goodWeMeta.username,
        credentialUpdatedAt: goodWeMeta.updatedAt,
      };
    }

    if (def.brand === 'intelbras') {
      return {
        ...def,
        configured: intelbrasMeta.configured,
        missingEnvVars: intelbrasMeta.configured
          ? []
          : ['INTELBRAS_USERNAME', 'INTELBRAS_PASSWORD'],
        authMode: 'direct_login',
        availableAuthModes: ['direct_login'],
        accountLabel: intelbrasMeta.username,
        supportsCredentialForm: true,
        credentialSource: intelbrasMeta.source,
        credentialUsername: intelbrasMeta.username,
        credentialUpdatedAt: intelbrasMeta.updatedAt,
      };
    }

    const missingEnvVars = def.requiredEnvVars.filter((key) => !getEnv(key));
    return {
      ...def,
      configured: missingEnvVars.length === 0,
      missingEnvVars,
      authMode: 'openapi',
      availableAuthModes: ['openapi'],
      supportsCredentialForm: false,
    };
  });
}

// ---------------------------------------------------------------------------
// 1. GROWATT OPENAPI V1
// ---------------------------------------------------------------------------
let growattCache: { expiresAt: number; result: ConnectorSyncResult } | null = null;
const GROWATT_CACHE_TTL_MS = 310_000; // Growatt OpenAPI v1 allows ~1 query every 5 minutes

async function syncGrowatt(): Promise<ConnectorSyncResult> {
  const syncedAt = new Date().toISOString();
  const directLogin = await getResolvedPortalLogin('growatt');
  const token = getEnv('GROWATT_API_TOKEN');

  // If the user explicitly saved Growatt Server direct login credentials, prefer them
  if (directLogin?.username && directLogin?.password) {
    const webRes = await syncShineServerWebPortal({
      brand: 'growatt',
      baseUrl: GROWATT_WEB_URL,
      ossBaseUrl: GROWATT_OSS_URL,
      portalLabel: 'Growatt Server',
      username: directLogin.username,
      password: directLogin.password,
      syncedAt,
    });
    if (webRes.ok || directLogin.source === 'vault' || !token) {
      return webRes;
    }
  }

  if (!token) {
    return {
      brand: 'growatt',
      configured: false,
      ok: false,
      plants: [],
      syncedAt,
      message:
        'Configure seu Usuário e Senha do Growatt Server em Integrações ou defina GROWATT_API_TOKEN no servidor.',
    };
  }

  if (growattCache && Date.now() < growattCache.expiresAt) {
    return growattCache.result;
  }

  const headers = {
    token,
    Accept: 'application/json',
  };

  try {
    const rawPlants: Record<string, unknown>[] = [];
    let totalCount = 0;

    for (let page = 1; page <= 5; page += 1) {
      const { status, data } = await fetchJsonWithTimeout(
        `${GROWATT_BASE_URL}/v1/plant/list?page=${page}&perpage=50`,
        { method: 'GET', headers }
      );

      if (status >= 400 || safeNumber(data.error_code, 0) !== 0) {
        if (page === 1) {
          const apiMsg = safeString(data.error_msg, `HTTP ${status}`);
          if (apiMsg.toLowerCase().includes('frequently')) {
            if (growattCache) {
              return {
                ...growattCache.result,
                message: `${growattCache.result.plants.length} usina(s) em cache (Growatt limita 1 consulta a cada 5 min).`,
              };
            }
            return {
              brand: 'growatt',
              configured: true,
              ok: false,
              plants: [],
              syncedAt,
              message:
                'A API da Growatt limita 1 consulta a cada 5 minutos. Aguarde alguns minutos e clique em Consultar Portais novamente.',
            };
          }
          return {
            brand: 'growatt',
            configured: true,
            ok: false,
            plants: [],
            syncedAt,
            message: `Growatt OpenAPI retornou erro: ${apiMsg}`,
          };
        }
        break;
      }

      const payload = (data.data as Record<string, unknown>) ?? {};
      const pagePlants = Array.isArray(payload.plants)
        ? (payload.plants as Record<string, unknown>[])
        : [];
      totalCount = safeNumber(payload.count, pagePlants.length);
      rawPlants.push(...pagePlants);

      if (rawPlants.length >= totalCount || pagePlants.length < 50) {
        break;
      }
    }

    // Fetch live telemetry (/v1/plant/data) and device list (/v1/device/list) per plant
    const plantDataMap = new Map<string, Record<string, unknown>>();
    const plantDevicesMap = new Map<string, Record<string, unknown>[]>();

    await Promise.all(
      rawPlants.slice(0, 30).map(async (item) => {
        const plantId = safeString(item.plant_id);
        if (!plantId) return;

        const [dataResp, devResp] = await Promise.all([
          fetchJsonWithTimeout(
            `${GROWATT_BASE_URL}/v1/plant/data?plant_id=${encodeURIComponent(plantId)}`,
            { method: 'GET', headers }
          ).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
          fetchJsonWithTimeout(
            `${GROWATT_BASE_URL}/v1/device/list?plant_id=${encodeURIComponent(plantId)}&page=1&perpage=20`,
            { method: 'GET', headers }
          ).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
        ]);

        if (
          dataResp.status < 400 &&
          safeNumber(dataResp.data.error_code, -1) === 0 &&
          dataResp.data.data &&
          typeof dataResp.data.data === 'object'
        ) {
          plantDataMap.set(plantId, dataResp.data.data as Record<string, unknown>);
        }

        if (
          devResp.status < 400 &&
          safeNumber(devResp.data.error_code, -1) === 0 &&
          devResp.data.data &&
          typeof devResp.data.data === 'object'
        ) {
          const devPayload = devResp.data.data as Record<string, unknown>;
          if (Array.isArray(devPayload.devices)) {
            plantDevicesMap.set(
              plantId,
              devPayload.devices as Record<string, unknown>[]
            );
          }
        }
      })
    );

    const plants: NormalizedExternalPlant[] = rawPlants.map((item, idx) => {
      const plantId = safeString(item.plant_id, `grw-${idx + 1}`);
      const pData = plantDataMap.get(plantId) ?? {};
      const devices = plantDevicesMap.get(plantId) ?? [];
      const primaryDev = devices[0] ?? {};

      // Growatt /v1/plant/list status: 1=online, 2=waiting, 3=fault, 4=offline/disconnected
      // Growatt /v1/device/list status: -1/0=offline, 1=online, 2=waiting, 3=fault
      const rawPlantStatus = safeNumber(item.status, 1);
      let plantStatus: ServerPlantStatus;
      let offlineDevices = 0;
      let faultDevices = 0;

      if (devices.length > 0) {
        const devStatuses = devices.map((d) => safeNumber(d.status, 1));
        offlineDevices = devStatuses.filter((s) => s === -1 || s === 0 || s === 4).length;
        faultDevices = devStatuses.filter((s) => s === 3).length;

        if (offlineDevices === devices.length) {
          plantStatus = 'offline';
        } else if (faultDevices > 0 || offlineDevices > 0) {
          plantStatus = 'warning';
        } else {
          plantStatus = 'online';
        }
      } else {
        plantStatus =
          rawPlantStatus === 1
            ? 'online'
            : rawPlantStatus === 3 || rawPlantStatus === 2
              ? 'warning'
              : 'offline';
      }

      // Growatt /v1/plant/data returns current_power already in kW (or W if >500), while /v1/plant/list returns Watts
      const pDataPowerRaw = safeNumber(pData.current_power, 0);
      const listPowerRaw = safeNumber(item.current_power, 0);
      let currentPowerKw = 0;
      if (pDataPowerRaw > 0) {
        currentPowerKw = Number(
          (pDataPowerRaw > 500 ? pDataPowerRaw / 1000 : pDataPowerRaw).toFixed(2)
        );
      } else if (listPowerRaw > 0) {
        currentPowerKw = Number(
          (listPowerRaw > 100 ? listPowerRaw / 1000 : listPowerRaw).toFixed(2)
        );
      }

      const todayEnergyKwh = Number(
        safeNumber(pData.today_energy ?? item.today_energy, 0).toFixed(1)
      );
      const rawMonthlyKwh = safeNumber(
        pData.monthly_energy ?? item.monthly_energy,
        0
      );
      const monthlyEnergyKwh = Math.round(
        rawMonthlyKwh > 0 ? rawMonthlyKwh : todayEnergyKwh
      );
      const totalEnergyKwh = safeNumber(pData.total_energy ?? item.total_energy, 0);
      const totalEnergyMwh = Number((totalEnergyKwh / 1000).toFixed(2));

      // Growatt sometimes stores peak_power in MWp (e.g. 0.004 = 4 kWp, 0.075 = 75 kWp), tenths of kWp (0.46 = 4.6 kWp), or W (>500)
      const rawPeak = safeNumber(pData.peak_power ?? item.peak_power, 0);
      let installedKwp = rawPeak;
      if (rawPeak > 0 && rawPeak < 0.25) {
        installedKwp = Number((rawPeak * 1000).toFixed(2));
      } else if (
        rawPeak >= 0.25 &&
        rawPeak < 1 &&
        (currentPowerKw > rawPeak || monthlyEnergyKwh > rawPeak * 180 || totalEnergyMwh > 1)
      ) {
        installedKwp = Number((rawPeak * 10).toFixed(2));
      } else if (rawPeak > 500) {
        installedKwp = Number((rawPeak / 1000).toFixed(2));
      } else {
        installedKwp = Number(rawPeak.toFixed(2));
      }

      const growattTypeLabels: Record<string, string> = {
        '1': 'Inversor Growatt',
        '2': 'Inversor Híbrido Growatt',
        '5': 'Growatt MAX / MID',
        '7': 'Growatt MIN / TL-XH',
        '8': 'Growatt SPH',
        '9': 'Growatt MAX',
      };
      const rawModel = safeString(primaryDev.model || primaryDev.device_type);
      const rawType = safeString(primaryDev.type);
      const modelLabel =
        rawModel && !/^\d+$/.test(rawModel)
          ? rawModel.length > 18
            ? `Growatt ${rawModel.slice(-6)}`
            : `Growatt ${rawModel}`
          : growattTypeLabels[rawModel || rawType] ?? 'Inversor Growatt';

      let faultMessage: string | undefined;
      if (plantStatus === 'offline') {
        faultMessage =
          devices.length > 0
            ? `Inversor/datalogger desconectado no ShineServer (${offlineDevices}/${devices.length})`
            : 'Usina desconectada ou sem comunicação no ShineServer';
      } else if (plantStatus === 'warning') {
        faultMessage =
          faultDevices > 0
            ? `${faultDevices} inversor(es) com falha reportada no ShineServer`
            : `${offlineDevices} de ${devices.length} dispositivo(s) offline no ShineServer`;
      }

      return {
        externalPlantId: `growatt-${plantId}`,
        clientName: safeString(item.name, `Cliente Growatt #${plantId}`),
        plantName: safeString(item.name, `Usina Growatt #${plantId}`),
        city: safeString(item.city, 'Não informada'),
        state: safeString(item.country, 'BR').slice(0, 2).toUpperCase(),
        brand: 'growatt',
        inverterModel:
          devices.length > 1 ? `${modelLabel} (${devices.length}x)` : modelLabel,
        serialNumber: safeString(primaryDev.device_sn, `GRW-PLANT-${plantId}`),
        dataloggerId: safeString(primaryDev.datalogger_sn, `SHINE-${plantId}`),
        installedKwp: installedKwp > 0 ? installedKwp : 5,
        currentPowerKw: plantStatus === 'offline' ? 0 : currentPowerKw,
        todayEnergyKwh,
        monthEnergyKwh: monthlyEnergyKwh,
        totalEnergyMwh,
        status: plantStatus,
        faultCode:
          plantStatus === 'online'
            ? undefined
            : plantStatus === 'offline'
              ? 'GRW-OFFLINE'
              : 'GRW-FAULT',
        faultMessage,
        lastSyncAt: syncedAt,
      };
    });

    const finalResult: ConnectorSyncResult = {
      brand: 'growatt',
      configured: true,
      ok: true,
      plants,
      syncedAt,
      message: `${plants.length} usina(s) sincronizada(s) via Growatt OpenAPI v1.`,
    };

    growattCache = {
      expiresAt: Date.now() + GROWATT_CACHE_TTL_MS,
      result: finalResult,
    };

    return finalResult;
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Falha de rede';
    return {
      brand: 'growatt',
      configured: true,
      ok: false,
      plants: [],
      syncedAt,
      message: `Não foi possível conectar ao Growatt OpenAPI (${detail}).`,
    };
  }
}

// ---------------------------------------------------------------------------
// 2. FOXESS CLOUD OPENAPI V0 (MD5 SIGNATURE)
// ---------------------------------------------------------------------------
export function buildFoxEssHeaders(
  apiPath: string,
  apiKey: string
): Record<string, string> {
  const timestamp = String(Date.now());
  const stringToSign = `${apiPath}\r\n${apiKey}\r\n${timestamp}`;
  const signature = crypto
    .createHash('md5')
    .update(stringToSign, 'utf8')
    .digest('hex');

  return {
    token: apiKey,
    timestamp,
    signature,
    lang: 'en',
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

let foxEssCache: { expiresAt: number; result: ConnectorSyncResult } | null = null;
const FOXESS_CACHE_TTL_MS = 120_000;

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

async function syncFoxEss(): Promise<ConnectorSyncResult> {
  const syncedAt = new Date().toISOString();
  const apiKey = getEnv('FOXESS_API_KEY');
  if (!apiKey) {
    return {
      brand: 'foxess',
      configured: false,
      ok: false,
      plants: [],
      syncedAt,
      message: 'Defina FOXESS_API_KEY nos Secrets do servidor para ativar.',
    };
  }

  if (foxEssCache && Date.now() < foxEssCache.expiresAt) {
    return foxEssCache.result;
  }

  try {
    const plantPath = '/op/v0/plant/list';
    const devicePath = '/op/v0/device/list';

    const [plantResp, deviceResp] = await Promise.all([
      fetchJsonWithTimeout(`${FOXESS_BASE_URL}${plantPath}`, {
        method: 'POST',
        headers: buildFoxEssHeaders(plantPath, apiKey),
        body: JSON.stringify({ currentPage: 1, pageSize: 100 }),
      }),
      fetchJsonWithTimeout(`${FOXESS_BASE_URL}${devicePath}`, {
        method: 'POST',
        headers: buildFoxEssHeaders(devicePath, apiKey),
        body: JSON.stringify({ currentPage: 1, pageSize: 100 }),
      }).catch(() => ({ status: 500, data: {} as Record<string, unknown> })),
    ]);

    if (plantResp.status >= 400 || safeNumber(plantResp.data.errno, -1) !== 0) {
      const apiMsg = safeString(
        plantResp.data.msg,
        `errno ${safeString(plantResp.data.errno, String(plantResp.status))}`
      );
      return {
        brand: 'foxess',
        configured: true,
        ok: false,
        plants: [],
        syncedAt,
        message: `FoxESS OpenAPI retornou erro: ${apiMsg}`,
      };
    }

    const deviceResult = (deviceResp.data.result as Record<string, unknown>) ?? {};
    const rawDevices =
      deviceResp.status < 400 &&
      safeNumber(deviceResp.data.errno, -1) === 0 &&
      Array.isArray(deviceResult.data)
        ? (deviceResult.data as Record<string, unknown>[])
        : [];

    const devicesByStation = new Map<string, Record<string, unknown>[]>();
    const allDeviceSns: string[] = [];
    for (const dev of rawDevices) {
      const sid = safeString(dev.stationID);
      const sn = safeString(dev.deviceSN);
      if (sn) allDeviceSns.push(sn);
      if (!sid) continue;
      const list = devicesByStation.get(sid) ?? [];
      list.push(dev);
      devicesByStation.set(sid, list);
    }

    const resultObj = (plantResp.data.result as Record<string, unknown>) ?? {};
    const rawPlants = Array.isArray(resultObj.data)
      ? (resultObj.data as Record<string, unknown>[])
      : [];

    // Fetch real capacity & city per station via /op/v0/plant/detail (capped at 30 plants)
    const detailPath = '/op/v0/plant/detail';
    const detailMap = new Map<string, Record<string, unknown>>();
    const detailPromises = rawPlants.slice(0, 30).map(async (item) => {
      const sid = safeString(item.stationID);
      if (!sid) return;
      try {
        const detResp = await fetchJsonWithTimeout(
          `${FOXESS_BASE_URL}${detailPath}?id=${encodeURIComponent(sid)}`,
          {
            method: 'GET',
            headers: buildFoxEssHeaders(detailPath, apiKey),
          }
        );
        if (
          detResp.status < 400 &&
          safeNumber(detResp.data.errno, -1) === 0 &&
          detResp.data.result &&
          typeof detResp.data.result === 'object'
        ) {
          detailMap.set(sid, detResp.data.result as Record<string, unknown>);
        }
      } catch {
        // Ignore individual detail timeouts
      }
    });

    // Fetch live power per device in batches of 10 SNs via /op/v1/device/real/query
    const realPath = '/op/v1/device/real/query';
    const powerBySn = new Map<
      string,
      { kw: number; todayKwh: number; totalMwh: number }
    >();
    const snBatches = chunkArray(allDeviceSns.slice(0, 60), 10);
    const realPromises = snBatches.map(async (batch) => {
      try {
        const rResp = await fetchJsonWithTimeout(`${FOXESS_BASE_URL}${realPath}`, {
          method: 'POST',
          headers: buildFoxEssHeaders(realPath, apiKey),
          body: JSON.stringify({
            sns: batch,
          }),
        });
        if (
          rResp.status < 400 &&
          safeNumber(rResp.data.errno, -1) === 0 &&
          Array.isArray(rResp.data.result)
        ) {
          for (const entry of rResp.data.result as Record<string, unknown>[]) {
            const sn = safeString(entry.deviceSN);
            if (!sn) continue;
            const datas = Array.isArray(entry.datas)
              ? (entry.datas as Record<string, unknown>[])
              : [];
            let genPower = 0;
            let pvPower = 0;
            let pvStringsSum = 0;
            let todayKwh = 0;
            let totalKwh = 0;
            for (const d of datas) {
              const vName = safeString(d.variable);
              const val = safeNumber(d.value, 0);
              const unit = safeString(d.unit).toLowerCase();
              const kwVal = unit === 'w' ? val / 1000 : val;
              if (vName === 'generationPower') genPower = kwVal;
              else if (vName === 'pvPower') pvPower = kwVal;
              else if (/^pv[1-6]Power$/i.test(vName)) pvStringsSum += kwVal;
              else if (vName === 'todayYield' || vName === 'todayGeneration') todayKwh = val;
              else if (vName === 'generation' || vName === 'totalYield') totalKwh = val;
            }
            const kw =
              genPower > 0 ? genPower : pvPower > 0 ? pvPower : pvStringsSum;
            powerBySn.set(sn, {
              kw,
              todayKwh,
              totalMwh: totalKwh > 0 ? totalKwh / 1000 : 0,
            });
          }
        }
      } catch {
        // Ignore batch query errors
      }
    });

    // Fetch exact real today/month/cumulative generation per inverter via /op/v0/device/generation
    const genPath = '/op/v0/device/generation';
    const genBySn = new Map<
      string,
      { todayKwh: number; monthKwh: number; totalMwh: number }
    >();
    const genPromises = allDeviceSns.slice(0, 40).map(async (sn) => {
      try {
        const gResp = await fetchJsonWithTimeout(
          `${FOXESS_BASE_URL}${genPath}?sn=${encodeURIComponent(sn)}`,
          {
            method: 'GET',
            headers: buildFoxEssHeaders(genPath, apiKey),
          }
        );
        if (
          gResp.status < 400 &&
          safeNumber(gResp.data.errno, -1) === 0 &&
          gResp.data.result &&
          typeof gResp.data.result === 'object'
        ) {
          const res = gResp.data.result as Record<string, unknown>;
          genBySn.set(sn, {
            todayKwh: safeNumber(res.today, 0),
            monthKwh: safeNumber(res.month, 0),
            totalMwh: safeNumber(res.cumulative, 0) / 1000,
          });
        }
      } catch {
        // Ignore individual generation timeout
      }
    });

    await Promise.all([...detailPromises, ...realPromises, ...genPromises]);

    const plants: NormalizedExternalPlant[] = rawPlants.map((item, idx) => {
      const stationId = safeString(item.stationID, `fox-${idx + 1}`);
      const detail = detailMap.get(stationId) ?? {};
      const stationDevices = devicesByStation.get(stationId) ?? [];
      const primaryDev = stationDevices[0] ?? {};

      // FoxESS status codes: 1 normal/online, 2 fault/warning, 3 offline
      const devStatuses = stationDevices.map((d) => safeNumber(d.status, 1));
      const offlineDevices = devStatuses.filter((s) => s === 3 || s === 0).length;
      const faultDevices = devStatuses.filter((s) => s === 2).length;

      let plantStatus: ServerPlantStatus = 'online';
      if (stationDevices.length > 0) {
        if (offlineDevices === stationDevices.length) {
          plantStatus = 'offline';
        } else if (faultDevices > 0 || offlineDevices > 0) {
          plantStatus = 'warning';
        }
      } else {
        const rawStatus = safeNumber(detail.status ?? item.status, 1);
        plantStatus =
          rawStatus === 1 ? 'online' : rawStatus === 2 ? 'warning' : 'offline';
      }

      const rawCapacity = safeNumber(
        detail.capacity ?? item.capacity ?? primaryDev.capacity,
        0
      );
      // FoxESS plant/detail capacity is sometimes returned in Watts (>500) or kWp
      const capacityKwp =
        rawCapacity > 500
          ? Number((rawCapacity / 1000).toFixed(2))
          : Number(rawCapacity.toFixed(2));

      let sumKw = 0;
      let sumTodayKwh = 0;
      let sumMonthKwh = 0;
      let sumTotalMwh = 0;
      for (const dev of stationDevices) {
        const sn = safeString(dev.deviceSN);
        const live = powerBySn.get(sn);
        const gen = genBySn.get(sn);
        if (live) {
          sumKw += live.kw;
        }
        const devToday =
          gen && gen.todayKwh > 0 ? gen.todayKwh : live?.todayKwh ?? 0;
        const devMonth = gen?.monthKwh ?? 0;
        const devTotalMwh =
          gen && gen.totalMwh > 0 ? gen.totalMwh : live?.totalMwh ?? 0;
        sumTodayKwh += devToday;
        sumMonthKwh += devMonth;
        sumTotalMwh += devTotalMwh;
      }

      const modelLabel = safeString(
        primaryDev.deviceType || primaryDev.productType,
        'Inversor FoxESS'
      );
      const deviceSn = safeString(primaryDev.deviceSN, stationId);
      const city = safeString(detail.city || item.city, 'FoxCloud');

      let faultMessage: string | undefined;
      if (plantStatus === 'offline') {
        faultMessage =
          stationDevices.length > 0
            ? `Todos os ${stationDevices.length} dispositivos desconectados no FoxCloud`
            : 'Usina desconectada no FoxCloud';
      } else if (plantStatus === 'warning') {
        faultMessage =
          offlineDevices > 0
            ? `${offlineDevices} de ${stationDevices.length} inversor(es) desconectado(s) no FoxCloud`
            : `${faultDevices} inversor(es) com falha reportada no FoxCloud`;
      }

      return {
        externalPlantId: `foxess-${stationId}`,
        clientName: safeString(
          detail.name || item.name,
          `Cliente FoxESS #${stationId}`
        ),
        plantName: safeString(
          detail.name || item.name,
          `Usina FoxESS #${stationId}`
        ),
        city,
        state: safeString(detail.country || item.country, 'BR')
          .slice(0, 2)
          .toUpperCase(),
        brand: 'foxess',
        inverterModel:
          stationDevices.length > 1
            ? `${modelLabel} (${stationDevices.length}x)`
            : modelLabel,
        serialNumber: deviceSn,
        dataloggerId: safeString(
          primaryDev.moduleSN,
          `FOX-${stationId.slice(0, 8)}`
        ),
        installedKwp: capacityKwp > 0 ? capacityKwp : 5,
        currentPowerKw:
          plantStatus === 'offline' ? 0 : Number(sumKw.toFixed(2)),
        todayEnergyKwh: Number(
          (sumTodayKwh > 0
            ? sumTodayKwh
            : safeNumber(detail.todayYield ?? item.todayYield, 0)
          ).toFixed(1)
        ),
        monthEnergyKwh: Math.round(
          sumMonthKwh > 0
            ? sumMonthKwh
            : safeNumber(detail.monthYield ?? item.monthYield, 0) || sumTodayKwh
        ),
        totalEnergyMwh: Number(
          (sumTotalMwh > 0
            ? sumTotalMwh
            : safeNumber(detail.totalYield ?? item.totalYield, 0) / 1000
          ).toFixed(2)
        ),
        status: plantStatus,
        faultCode:
          plantStatus === 'online'
            ? undefined
            : plantStatus === 'offline'
              ? 'FOX-OFFLINE'
              : 'FOX-PARTIAL',
        faultMessage,
        lastSyncAt: syncedAt,
      };
    });

    const finalResult: ConnectorSyncResult = {
      brand: 'foxess',
      configured: true,
      ok: true,
      plants,
      syncedAt,
      message: `${plants.length} usina(s) sincronizada(s) via FoxESS OpenAPI.`,
    };

    foxEssCache = {
      expiresAt: Date.now() + FOXESS_CACHE_TTL_MS,
      result: finalResult,
    };

    return finalResult;
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Falha de rede';
    return {
      brand: 'foxess',
      configured: true,
      ok: false,
      plants: [],
      syncedAt,
      message: `Não foi possível conectar ao FoxESS OpenAPI (${detail}).`,
    };
  }
}

// ---------------------------------------------------------------------------
// 3. DEYECLOUD OPENAPI V1.0
// ---------------------------------------------------------------------------
export async function obtainDeyeToken(
  baseUrl: string,
  appId: string,
  appSecret: string
): Promise<{ token: string | null; error?: string }> {
  const directToken = getEnv('DEYE_ACCESS_TOKEN');
  if (directToken) {
    return { token: directToken };
  }

  const email = getEnv('DEYE_ACCOUNT_EMAIL');
  const password = getEnv('DEYE_ACCOUNT_PASSWORD');
  if (!email || !password) {
    return {
      token: null,
      error:
        'Defina DEYE_ACCESS_TOKEN ou DEYE_ACCOUNT_EMAIL + DEYE_ACCOUNT_PASSWORD nos Secrets do servidor.',
    };
  }

  const passwordHash = crypto
    .createHash('sha256')
    .update(password, 'utf8')
    .digest('hex');

  const { status, data } = await fetchJsonWithTimeout(
    `${baseUrl}/v1.0/account/token?appId=${encodeURIComponent(appId)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        appSecret,
        email,
        password: passwordHash,
      }),
    }
  );

  const accessToken = safeString(data.accessToken);
  if (status >= 400 || !accessToken) {
    return {
      token: null,
      error: safeString(data.msg, `Falha ao autenticar no DeyeCloud (HTTP ${status})`),
    };
  }

  return { token: accessToken };
}

let solarmanCache: { expiresAt: number; result: ConnectorSyncResult } | null = null;
const SOLARMAN_CACHE_TTL_MS = 180_000;

export function getSolarmanLogin(): string {
  return getEnv('SOLARMAN_USERNAME') || getEnv('SOLARMAN_EMAIL');
}

async function syncSolarmanBusiness(syncedAt: string): Promise<ConnectorSyncResult> {
  if (solarmanCache && Date.now() < solarmanCache.expiresAt) {
    return solarmanCache.result;
  }

  const appId = getEnv('SOLARMAN_APP_ID');
  const appSecret = getEnv('SOLARMAN_APP_SECRET');
  const resolved = await getResolvedPortalLogin('deye');
  const login = resolved?.username || getSolarmanLogin();
  const password = resolved?.password || getEnv('SOLARMAN_PASSWORD');
  const orgId = getEnv('SOLARMAN_ORG_ID');

  try {
    const passwordHash = crypto
      .createHash('sha256')
      .update(password, 'utf8')
      .digest('hex')
      .toLowerCase();

    const tokenBody: Record<string, unknown> = {
      appSecret,
      password: passwordHash,
    };
    if (login.includes('@')) {
      tokenBody.email = login;
    } else {
      tokenBody.username = login;
    }
    if (orgId) {
      tokenBody.orgId = Number.isFinite(Number(orgId)) ? Number(orgId) : orgId;
    }

    const tokenResp = await fetchJsonWithTimeout(
      `${SOLARMAN_BASE_URL}/account/v1.0/token?appId=${encodeURIComponent(appId)}&language=en`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(tokenBody),
      }
    );

    const accessToken = safeString(
      tokenResp.data.access_token || tokenResp.data.accessToken
    );
    if (tokenResp.status >= 400 || !accessToken) {
      return {
        brand: 'deye',
        configured: true,
        ok: false,
        plants: [],
        syncedAt,
        message: `SOLARMAN Business retornou erro no login: ${safeString(tokenResp.data.msg, `HTTP ${tokenResp.status}`)}`,
      };
    }

    const listResp = await fetchJsonWithTimeout(
      `${SOLARMAN_BASE_URL}/station/v1.0/list?appId=${encodeURIComponent(appId)}&language=en`,
      {
        method: 'POST',
        headers: {
          Authorization: `bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ page: 1, size: 100 }),
      }
    );

    if (listResp.status >= 400 || listResp.data.success === false) {
      return {
        brand: 'deye',
        configured: true,
        ok: false,
        plants: [],
        syncedAt,
        message: `SOLARMAN Business retornou erro: ${safeString(listResp.data.msg, `HTTP ${listResp.status}`)}`,
      };
    }

    const rawStations = Array.isArray(listResp.data.stationList)
      ? (listResp.data.stationList as Record<string, unknown>[])
      : [];

    const plants: NormalizedExternalPlant[] = rawStations.map((st, idx) => {
      const stationId = safeString(st.id, `slm-${idx + 1}`);
      const netStatus = safeString(st.networkStatus).toUpperCase();
      const plantStatus: ServerPlantStatus =
        netStatus === 'NORMAL'
          ? 'online'
          : netStatus === 'PARTIAL_OFFLINE' || netStatus === 'ALERT'
            ? 'warning'
            : 'offline';

      const installedKwp = Number(safeNumber(st.installedCapacity, 5).toFixed(2));
      const rawPower = safeNumber(st.generationPower, 0);
      const currentPowerKw = Number(
        (rawPower > 200 ? rawPower / 1000 : rawPower).toFixed(2)
      );

      return {
        externalPlantId: `deye-${stationId}`,
        clientName: safeString(st.name, `Cliente SOLARMAN #${stationId}`),
        plantName: safeString(st.name, `Usina SOLARMAN #${stationId}`),
        city: safeString(st.locationAddress, 'SOLARMAN Business'),
        state: 'BR',
        brand: 'deye',
        inverterModel: 'Inversor Deye (SOLARMAN)',
        serialNumber: `SLM-${stationId}`,
        dataloggerId: `LSW-${stationId}`,
        installedKwp: installedKwp > 0 ? installedKwp : 5,
        currentPowerKw: plantStatus === 'offline' ? 0 : currentPowerKw,
        todayEnergyKwh: Number(safeNumber(st.generationValue, 0).toFixed(1)),
        monthEnergyKwh: Math.round(safeNumber(st.generationValue, 0) * 22),
        totalEnergyMwh: Number((safeNumber(st.generationTotal, 0) / 1000).toFixed(2)),
        status: plantStatus,
        faultCode:
          plantStatus === 'online' ? undefined : netStatus || 'SLM-OFFLINE',
        faultMessage:
          plantStatus === 'offline'
            ? 'Usina desligada ou sem comunicação no SOLARMAN Business'
            : plantStatus === 'warning'
              ? 'Usina parcialmente offline ou com alerta no SOLARMAN Business'
              : undefined,
        lastSyncAt: syncedAt,
      };
    });

    const result: ConnectorSyncResult = {
      brand: 'deye',
      configured: true,
      ok: true,
      plants,
      syncedAt,
      message: `${plants.length} usina(s) sincronizada(s) via SOLARMAN Business.`,
    };

    solarmanCache = {
      expiresAt: Date.now() + SOLARMAN_CACHE_TTL_MS,
      result,
    };

    return result;
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Falha de rede';
    return {
      brand: 'deye',
      configured: true,
      ok: false,
      plants: [],
      syncedAt,
      message: `Não foi possível conectar ao SOLARMAN Business (${detail}).`,
    };
  }
}

export interface SolarmanWebSession {
  host: string;
  portalLabel: string;
  accessToken: string;
  orgId?: string;
  expiresAt: number;
}

let solarmanWebSessionCache: SolarmanWebSession | null = null;
const SOLARMAN_WEB_SESSION_TTL_MS = 30 * 60_000;
const SOLARMAN_WEB_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function extractSolarmanArray(raw: unknown): Record<string, unknown>[] {
  if (Array.isArray(raw)) {
    return raw.filter(
      (item): item is Record<string, unknown> =>
        Boolean(item && typeof item === 'object')
    );
  }
  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as Record<string, unknown>;
  const dataObj =
    obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
      ? (obj.data as Record<string, unknown>)
      : undefined;
  const candidates = [
    obj.data,
    obj.stationList,
    obj.systemList,
    obj.plantList,
    obj.records,
    obj.list,
    obj.items,
    obj.rows,
    obj.content,
    obj.orgList,
    obj.orgInfoList,
    obj.companyList,
    dataObj?.records,
    dataObj?.stationList,
    dataObj?.systemList,
    dataObj?.plantList,
    dataObj?.list,
    dataObj?.items,
    dataObj?.rows,
    dataObj?.content,
    dataObj?.data,
    dataObj?.orgList,
    dataObj?.orgInfoList,
    dataObj?.companyList,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item && typeof item === 'object')
      );
    }
  }
  return [];
}

async function requestSolarmanWebToken(params: {
  host: string;
  email: string;
  password: string;
  orgId?: string;
  existingAccessToken?: string;
}): Promise<{
  accessToken: string | null;
  error?: string;
  code?: string;
  rawOrgId?: string;
}> {
  const { host, email: login, password, orgId, existingAccessToken } = params;
  const passwordHash = crypto
    .createHash('sha256')
    .update(password, 'utf8')
    .digest('hex')
    .toLowerCase();

  // Official SOLARMAN Business/Smart identity_type mapping:
  // 1 = mobile, 2 = eMail, 3 = username
  const identityType = login.includes('@')
    ? '2'
    : /^\+?\d{8,}$/.test(login.replace(/[\s-]/g, ''))
      ? '1'
      : '3';

  const form = new URLSearchParams({
    grant_type: 'password',
    identity_type: identityType,
    username: login,
    password: passwordHash,
    client_id: 'test',
    system: 'SOLARMAN',
  });
  if (orgId) {
    form.set('org_id', orgId);
  }
  if (existingAccessToken) {
    form.set('access_token', existingAccessToken);
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Accept: 'application/json',
    Authorization: 'Basic dGVzdDp0ZXN0',
    Origin: host,
    Referer: `${host}/login`,
    'log-scene': 'LOGIN',
    'User-Agent': SOLARMAN_WEB_USER_AGENT,
  };

  // /oauth-s/oauth/token is SOLARMAN's mobile/API OAuth endpoint (does not enforce web Turnstile AUTH_SLIDE_ERROR).
  // Fall back to /oauth2-s/oauth/token only if /oauth-s returns 404.
  let resp = await fetchJsonWithTimeout(`${host}/oauth-s/oauth/token`, {
    method: 'POST',
    headers,
    body: form.toString(),
  });

  if (resp.status === 404) {
    resp = await fetchJsonWithTimeout(`${host}/oauth2-s/oauth/token`, {
      method: 'POST',
      headers,
      body: form.toString(),
    });
  }

  const { status, data } = resp;
  const accessToken = safeString(data.access_token || data.accessToken);
  if (status < 400 && accessToken) {
    const rawOrgId = safeString(data.org_id || data.orgId || data.companyId);
    return { accessToken, rawOrgId: rawOrgId || undefined };
  }

  const code = safeString(data.code || data.error);
  const error = safeString(
    data.error_description || data.msg || data.message,
    code || `HTTP ${status}`
  );

  return {
    accessToken: null,
    code,
    error: error || 'Credenciais recusadas pelo portal SOLARMAN',
  };
}

async function discoverSolarmanWebOrgId(
  host: string,
  accessToken: string
): Promise<{ orgId?: string; debug?: string }> {
  const endpoints = [
    '/user-s/acc/org/my?language=en',
    '/user-s/acc/org?language=en&version=1.0',
    '/user-s/acc/org/list',
    '/user-s/acc/user/info',
  ];
  const notes: string[] = [];

  for (const ep of endpoints) {
    try {
      const { status, data } = await fetchJsonWithTimeout(`${host}${ep}`, {
        method: 'GET',
        headers: {
          Authorization: `bearer ${accessToken}`,
          Accept: 'application/json',
          Origin: host,
          Referer: `${host}/`,
          'User-Agent': SOLARMAN_WEB_USER_AGENT,
        },
      });
      const keys = Array.isArray(data)
        ? `arr(${data.length})`
        : Object.keys(data || {}).slice(0, 8).join(',');
      notes.push(`${ep}:${status}[${keys}]`);
      if (status >= 400) continue;

      const directOrgObj =
        data && typeof data === 'object' && !Array.isArray(data)
          ? ((data.org || data.organization || data.company) as
              | Record<string, unknown>
              | undefined)
          : undefined;
      const directOrg = safeString(
        data.orgId ||
          data.org_id ||
          data.companyId ||
          directOrgObj?.id ||
          directOrgObj?.orgId ||
          directOrgObj?.companyId ||
          (data.data as Record<string, unknown> | undefined)?.orgId ||
          (data.data as Record<string, unknown> | undefined)?.companyId
      );
      if (directOrg) return { orgId: directOrg, debug: notes.join(';') };

      const orgs = extractSolarmanArray(data);
      for (const item of orgs) {
        const nestedOrg =
          item.org && typeof item.org === 'object'
            ? (item.org as Record<string, unknown>)
            : item.organization && typeof item.organization === 'object'
              ? (item.organization as Record<string, unknown>)
              : item.company && typeof item.company === 'object'
                ? (item.company as Record<string, unknown>)
                : undefined;
        const id = safeString(
          nestedOrg?.id ||
            nestedOrg?.orgId ||
            nestedOrg?.companyId ||
            item.orgId ||
            item.companyId ||
            item.org_id ||
            item.id
        );
        if (id) return { orgId: id, debug: notes.join(';') };
      }
      if (orgs.length > 0) {
        notes.push(`item0[${Object.keys(orgs[0]).slice(0, 10).join(',')}]`);
      }
    } catch {
      notes.push(`${ep}:err`);
    }
  }
  return { debug: notes.join(';') };
}

export async function obtainSolarmanWebSession(
  forceRefresh = false
): Promise<{ session: SolarmanWebSession | null; error?: string; debug?: string }> {
  const resolved = await getResolvedPortalLogin('deye');
  const email = resolved?.username || '';
  const password = resolved?.password || '';
  const configuredOrgId = getEnv('SOLARMAN_ORG_ID');
  const preferredPortal = getEnv('SOLARMAN_PORTAL').toLowerCase();

  if (!email || !password) {
    return {
      session: null,
      error:
        'Cadastre seu Usuário e Senha da SOLARMAN em Monitoramento → Integrações.',
    };
  }

  if (
    !forceRefresh &&
    solarmanWebSessionCache &&
    Date.now() < solarmanWebSessionCache.expiresAt
  ) {
    return { session: solarmanWebSessionCache };
  }

  const targets: Array<{ host: string; portalLabel: string; isPro: boolean }> =
    preferredPortal === 'home' || preferredPortal === 'smart'
      ? [
          { host: SOLARMAN_WEB_HOME_URL, portalLabel: 'SOLARMAN Smart', isPro: false },
          { host: SOLARMAN_WEB_PRO_URL, portalLabel: 'SOLARMAN Business', isPro: true },
        ]
      : [
          { host: SOLARMAN_WEB_PRO_URL, portalLabel: 'SOLARMAN Business', isPro: true },
          { host: SOLARMAN_WEB_HOME_URL, portalLabel: 'SOLARMAN Smart', isPro: false },
        ];

  const errors: string[] = [];

  for (const target of targets) {
    try {
      const firstAuth = await requestSolarmanWebToken({
        host: target.host,
        email,
        password,
        orgId: target.isPro && configuredOrgId ? configuredOrgId : undefined,
      });

      if (!firstAuth.accessToken) {
        if (
          (firstAuth.code || '').toUpperCase().includes('IP_LOCKED') ||
          (firstAuth.error || '').toUpperCase().includes('IP_LOCKED')
        ) {
          return {
            session: null,
            error:
              'A SOLARMAN bloqueou temporariamente este IP por excesso de tentativas (IP_LOCKED). Aguarde cerca de 10 minutos e clique em Testar Conexão novamente.',
          };
        }
        errors.push(`${target.portalLabel}: ${firstAuth.error || 'falha no login'}`);
        continue;
      }

      let finalToken = firstAuth.accessToken;
      let resolvedOrgId = target.isPro
        ? configuredOrgId || firstAuth.rawOrgId || undefined
        : undefined;
      let orgDebug = '';

      // On SOLARMAN Business (Pro), discover merchant org_id via /user-s/acc/org/my and scope the token
      if (target.isPro && !resolvedOrgId) {
        const discovered = await discoverSolarmanWebOrgId(
          target.host,
          firstAuth.accessToken
        );
        orgDebug = discovered.debug || '';
        if (discovered.orgId) {
          resolvedOrgId = discovered.orgId;
          const scopedAuth = await requestSolarmanWebToken({
            host: target.host,
            email,
            password,
            orgId: discovered.orgId,
            existingAccessToken: firstAuth.accessToken,
          }).catch(() => ({ accessToken: null }));
          if (scopedAuth.accessToken) {
            finalToken = scopedAuth.accessToken;
          }
        }
      }

      const session: SolarmanWebSession = {
        host: target.host,
        portalLabel: target.portalLabel,
        accessToken: finalToken,
        orgId: resolvedOrgId,
        expiresAt: Date.now() + SOLARMAN_WEB_SESSION_TTL_MS,
      };
      solarmanWebSessionCache = session;
      return { session, debug: `orgId=${resolvedOrgId || 'none'} ${orgDebug}` };
    } catch (err) {
      errors.push(
        `${target.portalLabel}: ${err instanceof Error ? err.message : 'erro de rede'}`
      );
    }
  }

  return {
    session: null,
    error: errors.join(' | ') || 'Não foi possível autenticar no portal SOLARMAN.',
  };
}

async function fetchSolarmanWebStations(
  session: SolarmanWebSession
): Promise<{ stations: Record<string, unknown>[]; error?: string; debug?: string }> {
  const endpoints = [
    '/maintain-s/operating/station/v2/search',
    '/maintain-s/operating/station/stationView/v2/search',
    '/maintain-s/operating/station/search',
    '/maintain-s/operating/system/search',
  ];

  const headers: Record<string, string> = {
    Authorization: `bearer ${session.accessToken}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Origin: session.host,
    Referer: `${session.host}/`,
    'User-Agent': SOLARMAN_WEB_USER_AGENT,
  };
  if (session.orgId) {
    headers['orgId'] = session.orgId;
  }

  let lastError = '';
  let sawSuccessfulEmpty = false;
  const debugParts: string[] = [];

  for (const endpoint of endpoints) {
    const collected: Record<string, unknown>[] = [];
    let endpointFailed = false;

    for (let page = 1; page <= 5; page += 1) {
      try {
        const url = `${session.host}${endpoint}?page=${page}&size=100&order.direction=DESC&order.property=id`;
        const { status, data } = await fetchJsonWithTimeout(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({}),
        });

        if (page === 1) {
          const shape = Array.isArray(data)
            ? `arr(${data.length})`
            : `obj(${Object.keys(data || {}).slice(0, 8).join(',')}|total=${String(data.total ?? '')}|len=${extractSolarmanArray(data).length})`;
          debugParts.push(`${endpoint}:${status}:${shape}`);
        }

        if (status >= 400 || data.success === false) {
          lastError = safeString(
            data.msg || data.message || data.error_description || data.error,
            `HTTP ${status}`
          );
          endpointFailed = true;
          break;
        }

        const pageItems = extractSolarmanArray(data);
        collected.push(...pageItems);

        const total = safeNumber(
          data.total ??
            (data.data as Record<string, unknown> | undefined)?.total,
          collected.length
        );
        if (pageItems.length < 100 || collected.length >= total) {
          break;
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Falha de rede';
        endpointFailed = true;
        break;
      }
    }

    if (!endpointFailed && collected.length > 0) {
      return { stations: collected, debug: debugParts.join(' | ') };
    }
    if (!endpointFailed) {
      sawSuccessfulEmpty = true;
    }
  }

  if (sawSuccessfulEmpty) {
    return { stations: [], debug: debugParts.join(' | ') };
  }
  return {
    stations: [],
    error: lastError || 'Nenhuma estação retornada.',
    debug: debugParts.join(' | '),
  };
}

function normalizeSolarmanWebPlant(
  rawItem: Record<string, unknown>,
  idx: number,
  portalLabel: string,
  syncedAt: string
): NormalizedExternalPlant {
  const nested =
    rawItem.station && typeof rawItem.station === 'object'
      ? (rawItem.station as Record<string, unknown>)
      : rawItem.system && typeof rawItem.system === 'object'
        ? (rawItem.system as Record<string, unknown>)
        : null;
  const st: Record<string, unknown> = nested ? { ...rawItem, ...nested } : rawItem;

  const stationId = safeString(
    st.id ?? st.stationId ?? st.systemId,
    `slm-${idx + 1}`
  );
  const rawStatusVal =
    st.networkStatus ?? st.connectionStatus ?? st.systemStatus ?? st.status;
  const statusStr = safeString(rawStatusVal).toUpperCase();

  let plantStatus: ServerPlantStatus;
  if (
    statusStr === 'NORMAL' ||
    statusStr === 'ONLINE' ||
    statusStr === '1'
  ) {
    plantStatus = 'online';
  } else if (
    statusStr === 'PARTIAL_OFFLINE' ||
    statusStr === 'ALERT' ||
    statusStr === 'WARNING' ||
    statusStr === 'ALARM' ||
    statusStr === 'FAULT' ||
    statusStr === '2'
  ) {
    plantStatus = 'warning';
  } else {
    plantStatus = 'offline';
  }

  const alarmCount = safeNumber(
    st.alertCount ?? st.alarmCount ?? st.warningCount,
    0
  );
  if (plantStatus === 'online' && alarmCount > 0) {
    plantStatus = 'warning';
  }

  const rawCapacity = safeNumber(
    st.installedCapacity ?? st.capacity ?? st.installedPower,
    0
  );
  const installedKwp =
    rawCapacity > 2000
      ? Number((rawCapacity / 1000).toFixed(2))
      : Number(rawCapacity.toFixed(2));

  const rawPower = safeNumber(
    st.generationPower ?? st.power ?? st.currentPower,
    0
  );
  const powerInKw =
    rawPower > 200 || (installedKwp > 0 && rawPower > installedKwp * 2)
      ? rawPower / 1000
      : rawPower;
  const currentPowerKw = Number(powerInKw.toFixed(2));

  const todayEnergyKwh = Number(
    safeNumber(
      st.generationValue ?? st.dayGeneration ?? st.todayEnergy ?? st.generationToday,
      0
    ).toFixed(1)
  );
  const rawMonthEnergy = safeNumber(
    st.generationMonth ?? st.monthGeneration ?? st.monthEnergy,
    0
  );
  const monthEnergyKwh = Math.round(
    rawMonthEnergy > 0 ? rawMonthEnergy : todayEnergyKwh
  );
  const totalEnergyMwh = Number(
    (
      safeNumber(
        st.generationTotal ?? st.totalGeneration ?? st.totalEnergy,
        0
      ) / 1000
    ).toFixed(2)
  );

  const stationName = safeString(
    st.name ?? st.stationName ?? st.systemName,
    `Usina Deye #${stationId}`
  );

  return {
    externalPlantId: `deye-${stationId}`,
    clientName: safeString(st.ownerName ?? st.customerName, stationName),
    plantName: stationName,
    city: safeString(
      st.locationAddress ?? st.city ?? st.address ?? st.regionName,
      portalLabel
    ),
    state: 'BR',
    brand: 'deye',
    inverterModel: `Inversor Deye (${portalLabel})`,
    serialNumber: safeString(st.deviceSn ?? st.inverterSn, `SLM-${stationId}`),
    dataloggerId: safeString(st.collectorSn ?? st.loggerSn, `LSW-${stationId}`),
    installedKwp: installedKwp > 0 ? installedKwp : 5,
    currentPowerKw: plantStatus === 'offline' ? 0 : currentPowerKw,
    todayEnergyKwh,
    monthEnergyKwh,
    totalEnergyMwh,
    status: plantStatus,
    faultCode:
      plantStatus === 'online' ? undefined : statusStr || 'SLM-OFFLINE',
    faultMessage:
      plantStatus === 'offline'
        ? `Usina desligada ou sem comunicação no ${portalLabel}`
        : plantStatus === 'warning'
          ? `Usina parcialmente offline ou com alerta no ${portalLabel}`
          : undefined,
    lastSyncAt: syncedAt,
  };
}

async function syncSolarmanWebPortal(
  syncedAt: string
): Promise<ConnectorSyncResult> {
  if (solarmanCache && Date.now() < solarmanCache.expiresAt) {
    return solarmanCache.result;
  }

  const auth = await obtainSolarmanWebSession();
  if (!auth.session) {
    return {
      brand: 'deye',
      configured: true,
      ok: false,
      plants: [],
      syncedAt,
      message: auth.error || 'Não foi possível entrar no portal SOLARMAN.',
    };
  }

  let activeSession = auth.session;
  let fetched = await fetchSolarmanWebStations(activeSession);

  // Only fall back to SOLARMAN Smart if Business had no orgId AND returned 0 stations
  const preferredPortal = getEnv('SOLARMAN_PORTAL').toLowerCase();
  if (
    fetched.stations.length === 0 &&
    !preferredPortal &&
    activeSession.host === SOLARMAN_WEB_PRO_URL &&
    !activeSession.orgId
  ) {
    const resolvedHome = await getResolvedPortalLogin('deye');
    const email = resolvedHome?.username || '';
    const password = resolvedHome?.password || '';
    const homeAuth = await requestSolarmanWebToken({
      host: SOLARMAN_WEB_HOME_URL,
      email,
      password,
    }).catch(() => ({ accessToken: null }));

    if (homeAuth.accessToken) {
      const homeSession: SolarmanWebSession = {
        host: SOLARMAN_WEB_HOME_URL,
        portalLabel: 'SOLARMAN Smart',
        accessToken: homeAuth.accessToken,
        expiresAt: Date.now() + SOLARMAN_WEB_SESSION_TTL_MS,
      };
      const homeFetched = await fetchSolarmanWebStations(homeSession);
      if (homeFetched.stations.length > 0) {
        activeSession = homeSession;
        solarmanWebSessionCache = homeSession;
        fetched = homeFetched;
      }
    }
  }

  if (fetched.error && fetched.stations.length === 0) {
    solarmanWebSessionCache = null;
    return {
      brand: 'deye',
      configured: true,
      ok: false,
      plants: [],
      syncedAt,
      message: `${activeSession.portalLabel} autenticou, mas falhou ao listar usinas: ${fetched.error}`,
    };
  }

  const plants = fetched.stations.map((st, idx) =>
    normalizeSolarmanWebPlant(st, idx, activeSession.portalLabel, syncedAt)
  );

  const result: ConnectorSyncResult = {
    brand: 'deye',
    configured: true,
    ok: true,
    plants,
    syncedAt,
    message:
      plants.length > 0
        ? `${plants.length} usina(s) sincronizada(s) via login direto ${activeSession.portalLabel}.`
        : `Nenhuma usina encontrada na conta conectada ao ${activeSession.portalLabel}.`,
  };

  if (plants.length > 0) {
    solarmanCache = {
      expiresAt: Date.now() + SOLARMAN_CACHE_TTL_MS,
      result,
    };
  }

  return result;
}

async function syncDeye(): Promise<ConnectorSyncResult> {
  const syncedAt = new Date().toISOString();
  const resolved = await getResolvedPortalLogin('deye');
  const solarmanLogin = resolved?.username || '';
  const solarmanPass = resolved?.password || '';

  // 1. Prefer SOLARMAN OpenAPI when AppID + AppSecret + Login + Password are all configured
  if (
    getEnv('SOLARMAN_APP_ID') &&
    getEnv('SOLARMAN_APP_SECRET') &&
    solarmanLogin &&
    solarmanPass
  ) {
    return syncSolarmanBusiness(syncedAt);
  }

  // 2. Direct SOLARMAN Business / Smart login using Usuário (ou E-mail) + Senha
  if (solarmanLogin && solarmanPass) {
    return syncSolarmanWebPortal(syncedAt);
  }

  // 3. Fallback to DeyeCloud Developer OpenAPI
  const appId = getEnv('DEYE_APP_ID');
  const appSecret = getEnv('DEYE_APP_SECRET');
  if (!appId || !appSecret) {
    return {
      brand: 'deye',
      configured: false,
      ok: false,
      plants: [],
      syncedAt,
      message:
        'Cadastre seu Usuário e Senha da SOLARMAN em Monitoramento → Integrações para sincronizar suas usinas.',
    };
  }

  const regionKey = (getEnv('DEYE_REGION') || 'us1').toLowerCase();
  const baseUrl = DEYE_REGIONAL_HOSTS[regionKey] ?? DEYE_REGIONAL_HOSTS.us1;

  try {
    const auth = await obtainDeyeToken(baseUrl, appId, appSecret);
    if (!auth.token) {
      return {
        brand: 'deye',
        configured: true,
        ok: false,
        plants: [],
        syncedAt,
        message: auth.error ?? 'Token DeyeCloud indisponível.',
      };
    }

    const { status, data } = await fetchJsonWithTimeout(
      `${baseUrl}/v1.0/station/listWithDevice`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${auth.token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ page: 1, size: 50 }),
      }
    );

    if (status >= 400 || data.success === false) {
      return {
        brand: 'deye',
        configured: true,
        ok: false,
        plants: [],
        syncedAt,
        message: `DeyeCloud retornou erro: ${safeString(data.msg, `HTTP ${status}`)}`,
      };
    }

    const rawStations = Array.isArray(data.stationList)
      ? (data.stationList as Record<string, unknown>[])
      : [];

    const plants: NormalizedExternalPlant[] = rawStations.map((st, idx) => {
      const stationId = safeString(st.id, `deye-${idx + 1}`);
      const connStatus = safeString(st.connectionStatus).toUpperCase();
      const plantStatus: ServerPlantStatus =
        connStatus === 'NORMAL'
          ? 'online'
          : connStatus === 'PARTIAL_OFFLINE' || connStatus === 'ALERT'
            ? 'warning'
            : 'offline';

      const installedKwp = safeNumber(st.installedCapacity, 5);
      const generationPowerW = safeNumber(st.generationPower, 0);
      const currentPowerKw = Number((generationPowerW / 1000).toFixed(2));

      const devices = Array.isArray(st.deviceListItems)
        ? (st.deviceListItems as Record<string, unknown>[])
        : [];
      const primaryDevice = devices[0] ?? {};

      return {
        externalPlantId: `deye-${stationId}`,
        clientName: safeString(st.name, `Cliente Deye #${stationId}`),
        plantName: safeString(st.name, `Usina Deye #${stationId}`),
        city: safeString(st.locationAddress, 'Não informada'),
        state: 'BR',
        brand: 'deye',
        inverterModel: safeString(primaryDevice.deviceType, 'Inversor Deye'),
        serialNumber: safeString(primaryDevice.deviceSn, `DEY-${stationId}`),
        dataloggerId: safeString(primaryDevice.collectorSn, `LSW-${stationId}`),
        installedKwp: installedKwp > 0 ? installedKwp : 5,
        currentPowerKw: plantStatus === 'offline' ? 0 : currentPowerKw,
        todayEnergyKwh: Number(
          safeNumber(st.generationValue ?? st.dayEnergy ?? st.todayEnergy, 0).toFixed(1)
        ),
        monthEnergyKwh: Math.round(
          safeNumber(st.monthEnergy ?? st.generationMonth ?? st.generationValue, 0)
        ),
        totalEnergyMwh: Number(
          (safeNumber(st.generationTotal ?? st.totalEnergy, 0) / 1000).toFixed(2)
        ),
        status: plantStatus,
        faultCode: plantStatus === 'online' ? undefined : connStatus || 'DEYE-OFF',
        faultMessage:
          plantStatus === 'offline'
            ? 'Estação DeyeCloud offline ou sem comunicação'
            : plantStatus === 'warning'
              ? 'Estação com falha parcial ou alerta no DeyeCloud'
              : undefined,
        lastSyncAt: syncedAt,
      };
    });

    return {
      brand: 'deye',
      configured: true,
      ok: true,
      plants,
      syncedAt,
      message: `${plants.length} usina(s) sincronizada(s) via DeyeCloud (${regionKey}).`,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Falha de rede';
    return {
      brand: 'deye',
      configured: true,
      ok: false,
      plants: [],
      syncedAt,
      message: `Não foi possível conectar ao DeyeCloud (${detail}).`,
    };
  }
}

// ---------------------------------------------------------------------------
// 4. APSYSTEMS OPENAPI V2 (HMAC-SHA256 BASE64)
// ---------------------------------------------------------------------------
export function buildApSystemsHeaders(
  lastPathSegment: string,
  method: 'GET' | 'POST',
  appId: string,
  appSecret: string
): Record<string, string> {
  const timestamp = String(Date.now());
  const nonce = crypto.randomBytes(16).toString('hex');
  const signatureMethod = 'HmacSHA256';
  const stringToSign = `${timestamp}/${nonce}/${appId}/${lastPathSegment}/${method}/${signatureMethod}`;

  const signature = crypto
    .createHmac('sha256', appSecret)
    .update(stringToSign, 'utf8')
    .digest('base64');

  const headers: Record<string, string> = {
    'X-CA-AppId': appId,
    'X-CA-Timestamp': timestamp,
    'X-CA-Nonce': nonce,
    'X-CA-Signature-Method': signatureMethod,
    'X-CA-Signature': signature,
    Accept: 'application/json',
  };

  if (method === 'POST') {
    headers['Content-Type'] = 'application/json';
  }

  return headers;
}

function getBrazilDateKey(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

// ---------------------------------------------------------------------------
// 4A. APSYSTEMS DIRECT EMA WEB PORTAL LOGIN (NO LV0 1,000-CALL CREDIT LIMIT)
// ---------------------------------------------------------------------------
const APSYSTEMS_EMA_RSA_PUBLIC_KEY_B64 =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAgdwBhVodMQ84lYZhDSGOUDQAks+NMa7WQ83mR1OyHiIWtZ1wWAh4H7fclkdNS3lWCmDH9ldF7Kf6JlEvZTc0Textv+YMLXO2gdDIoBvg7vlhY4HxOjXUIFQ+s7cWRrmEIgVVnTBLZU1GMC8zld7WH9v9EYCAqK7rvGJP0STZ/g6BP8RGJKhdpY6b+ndMXRUBYwkqy8m1SDJHm1FeHSLQWTaWbP5pz1yrGkkwvx+pib6wli+WE70/uPHp0zXZK5iUwmRQfOkTjDOGJyEE1dqkfHDTqne5ED81M4fCIEFYhyvnr1rifVJKHCDRGYQpJ0CiffjjH1ZOGSIN4JPG1EEIjQIDAQAB';

const APSYSTEMS_EMA_ALLOWED_HOSTS = new Set([
  'www.apsystemsema.com',
  'apsystemsema.com',
  'www.apsystemsema.cn',
  'apsystemsema.cn',
]);

interface ApSystemsWebSession {
  baseUrl: string;
  cookieHeader: string;
  landedUrl: string;
  landedHtml: string;
  expiresAt: number;
}

let apSystemsWebSessionCache: ApSystemsWebSession | null = null;
let apSystemsWebCache: { expiresAt: number; result: ConnectorSyncResult } | null = null;
const APSYSTEMS_WEB_SESSION_TTL_MS = 25 * 60_000;
const APSYSTEMS_WEB_CACHE_TTL_MS = 10 * 60_000;

function encryptApSystemsEmaCredentials(username: string, password: string): {
  username: string;
  password: string;
  key: string;
  version: string;
} {
  const aesKey = crypto.randomBytes(8).toString('hex'); // 16 ASCII chars (AES-128)
  const aesIv = Array.from({ length: 16 }, () =>
    Math.floor(Math.random() * 10)
  ).join('');

  const encryptAesZeroPadHex = (plain: string): string => {
    const raw = Buffer.from(plain, 'utf8');
    const rem = raw.length % 16;
    const padded =
      rem === 0 ? raw : Buffer.concat([raw, Buffer.alloc(16 - rem, 0)]);
    const cipher = crypto.createCipheriv(
      'aes-128-cbc',
      Buffer.from(aesKey, 'utf8'),
      Buffer.from(aesIv, 'utf8')
    );
    cipher.setAutoPadding(false);
    return Buffer.concat([cipher.update(padded), cipher.final()]).toString('hex');
  };

  const pemLines =
    APSYSTEMS_EMA_RSA_PUBLIC_KEY_B64.match(/.{1,64}/g)?.join('\n') ??
    APSYSTEMS_EMA_RSA_PUBLIC_KEY_B64;
  const publicKeyPem = `-----BEGIN PUBLIC KEY-----\n${pemLines}\n-----END PUBLIC KEY-----`;

  const encryptRsaBase64 = (plain: string): string =>
    crypto
      .publicEncrypt(
        {
          key: publicKeyPem,
          padding: crypto.constants.RSA_PKCS1_PADDING,
        },
        Buffer.from(plain, 'utf8')
      )
      .toString('base64');

  return {
    username: encryptAesZeroPadHex(username),
    password: encryptAesZeroPadHex(password),
    key: encryptRsaBase64(aesKey),
    version: encryptRsaBase64(aesIv),
  };
}

function mergeCookiesFromResponse(
  jar: Map<string, string>,
  res: Response
): void {
  const headersWithGetSetCookie = res.headers as Headers & {
    getSetCookie?: () => string[];
  };
  const rawList =
    typeof headersWithGetSetCookie.getSetCookie === 'function'
      ? headersWithGetSetCookie.getSetCookie()
      : res.headers.get('set-cookie')
        ? [res.headers.get('set-cookie') as string]
        : [];

  for (const cookieStr of rawList) {
    const firstPart = cookieStr.split(';')[0]?.trim();
    if (!firstPart) continue;
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = firstPart.slice(0, eqIdx).trim();
    const val = firstPart.slice(eqIdx + 1).trim();
    if (!val || val.toLowerCase() === 'deleteme') {
      jar.delete(name);
    } else {
      jar.set(name, val);
    }
  }
}

function serializeCookieJar(jar: Map<string, string>): string {
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function resolveSafeApSystemsUrl(rawLocation: string, currentUrl: string): string | null {
  try {
    const resolved = new URL(rawLocation, currentUrl);
    if (
      resolved.protocol === 'https:' &&
      APSYSTEMS_EMA_ALLOWED_HOSTS.has(resolved.hostname.toLowerCase())
    ) {
      return resolved.toString();
    }
  } catch {
    // invalid redirect URL
  }
  return null;
}

function formatApSystemsTodayTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

async function fetchApSystemsRaw(
  url: string,
  jar: Map<string, string>,
  init: RequestInit = {}
): Promise<{ status: number; url: string; location: string | null; text: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const cookieHeader = serializeCookieJar(jar);
    const headers: Record<string, string> = {
      'User-Agent': SOLARMAN_WEB_USER_AGENT,
      Accept:
        'text/html,application/xhtml+xml,application/json,application/xml;q=0.9,*/*;q=0.8',
      ...(init.headers as Record<string, string> | undefined),
    };
    if (cookieHeader) {
      headers['Cookie'] = cookieHeader;
    }

    const res = await fetch(url, {
      ...init,
      headers,
      redirect: 'manual',
      signal: controller.signal,
    });
    mergeCookiesFromResponse(jar, res);
    const text = await res.text();
    return {
      status: res.status,
      url,
      location: res.headers.get('location'),
      text,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function explainApSystemsLoginException(locationOrHtml: string): string | null {
  const codeMatch =
    locationOrHtml.match(/loginExceptionCode['"]?\s*(?:value=|=)\s*['"]?(\d+)/i) ||
    locationOrHtml.match(/[?&]code=(\d+)/i) ||
    locationOrHtml.match(/exceptionIndex\.action.*?(\d+)/i);
  const code = codeMatch?.[1];
  if (!code && !locationOrHtml.includes('exceptionIndex.action')) {
    return null;
  }
  switch (code) {
    case '3':
      return 'Usuário ou senha do portal APsystems EMA incorretos. Clique em Editar credencial para conferir os dados.';
    case '4':
      return 'Conta APsystems EMA inativa ou sem permissão de acesso.';
    case '6':
      return 'O portal APsystems EMA solicitou verificação adicional (captcha) para este IP. Tente novamente em alguns minutos.';
    case '8':
      return 'A APsystems bloqueou temporariamente novas tentativas por 10 minutos (excesso de erros de senha).';
    case '9':
      return 'Conta APsystems EMA bloqueada pelo portal.';
    case '10':
      return 'O portal APsystems EMA exige atualização de senha no navegador antes de permitir login.';
    default:
      return 'Não foi possível concluir o login direto no portal APsystems EMA. Confira usuário e senha em Editar credencial.';
  }
}

export async function obtainApSystemsWebSession(
  forceRefresh = false
): Promise<{ session: ApSystemsWebSession | null; error?: string }> {
  const resolved = await getResolvedPortalLogin('apsystems');
  const username = resolved?.username || '';
  const password = resolved?.password || '';
  if (!username || !password) {
    return {
      session: null,
      error:
        'Informe seu Nome de Usuário e Senha do portal APsystems EMA em Monitoramento → Integrações.',
    };
  }

  if (
    !forceRefresh &&
    apSystemsWebSessionCache &&
    Date.now() < apSystemsWebSessionCache.expiresAt
  ) {
    return { session: apSystemsWebSessionCache };
  }

  const jar = new Map<string, string>();
  const indexUrl = `${APSYSTEMS_WEB_URL}/ema/index.action`;

  // 1. Initialize JSESSIONID cookie
  await fetchApSystemsRaw(indexUrl, jar, { method: 'GET' });

  // 2. Encrypt credentials identically to apsystemsema.com login.js + util.js
  const encrypted = encryptApSystemsEmaCredentials(username, password);
  const form = new URLSearchParams({
    today: formatApSystemsTodayTimestamp(),
    code: '',
    humanVerifyFlag: '',
    userId: '',
    username: encodeURIComponent(encrypted.username),
    password: encodeURIComponent(encrypted.password),
    key: encodeURIComponent(encrypted.key),
    version: encodeURIComponent(encrypted.version),
    verifyCode: ' ',
  });

  const loginUrl = `${APSYSTEMS_WEB_URL}/ema/loginEMA.action`;
  let resp = await fetchApSystemsRaw(loginUrl, jar, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: APSYSTEMS_WEB_URL,
      Referer: indexUrl,
    },
    body: form.toString(),
  });

  let currentUrl = loginUrl;
  for (let hop = 0; hop < 6 && resp.status >= 300 && resp.status < 400 && resp.location; hop += 1) {
    const errMsg = explainApSystemsLoginException(resp.location);
    if (errMsg) {
      return { session: null, error: errMsg };
    }
    const nextUrl = resolveSafeApSystemsUrl(resp.location, currentUrl);
    if (!nextUrl) break;
    currentUrl = nextUrl;
    resp = await fetchApSystemsRaw(nextUrl, jar, {
      method: 'GET',
      headers: { Referer: loginUrl },
    });
  }

  const bodyErr = explainApSystemsLoginException(resp.text);
  if (bodyErr) {
    return { session: null, error: bodyErr };
  }

  if (
    currentUrl.includes('index.action') ||
    (resp.text.includes('loginEMA.action') && resp.text.includes('name="loginForm"'))
  ) {
    return {
      session: null,
      error:
        'O portal APsystems EMA recusou o login direto. Confira seu Nome de Usuário e Senha em Editar credencial.',
    };
  }

  const baseOrigin = new URL(currentUrl).origin;
  const session: ApSystemsWebSession = {
    baseUrl: baseOrigin,
    cookieHeader: serializeCookieJar(jar),
    landedUrl: currentUrl,
    landedHtml: resp.text,
    expiresAt: Date.now() + APSYSTEMS_WEB_SESSION_TTL_MS,
  };
  apSystemsWebSessionCache = session;
  return { session };
}

export async function fetchApSystemsPortal(
  pathOrUrl: string,
  init: RequestInit = {},
  retryOnAuthLoss = true
): Promise<{
  ok: boolean;
  status: number;
  text: string;
  baseUrl?: string;
  error?: string;
}> {
  const auth = await obtainApSystemsWebSession(false);
  if (!auth.session) {
    return { ok: false, status: 401, text: '', error: auth.error };
  }

  const doFetch = async (session: ApSystemsWebSession) => {
    const targetUrl = resolveSafeApSystemsUrl(pathOrUrl, session.landedUrl);
    if (!targetUrl) {
      return { ok: false, status: 400, text: '', baseUrl: session.baseUrl, error: 'URL inválida.' };
    }
    const jar = new Map<string, string>();
    for (const part of session.cookieHeader.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) jar.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
    }
    const resp = await fetchApSystemsRaw(targetUrl, jar, {
      ...init,
      headers: {
        Referer: session.landedUrl,
        Origin: session.baseUrl,
        ...(init.headers as Record<string, string> | undefined),
      },
    });
    // Persist any updated cookies back to cached session
    const nextCookieHeader = serializeCookieJar(jar);
    if (nextCookieHeader && apSystemsWebSessionCache === session) {
      apSystemsWebSessionCache.cookieHeader = nextCookieHeader;
    }
    return {
      ok: resp.status >= 200 && resp.status < 300,
      status: resp.status,
      location: resp.location,
      text: resp.text,
      baseUrl: session.baseUrl,
    };
  };

  let result = await doFetch(auth.session);
  const looksLoggedOut =
    (result.status >= 300 && result.status < 400 && (result.location || '').includes('index.action')) ||
    result.text.includes('name="loginForm"') ||
    result.text.includes('loginEMA.action');

  if (looksLoggedOut && retryOnAuthLoss) {
    const refreshed = await obtainApSystemsWebSession(true);
    if (refreshed.session) {
      result = await doFetch(refreshed.session);
    }
  }

  return {
    ok: result.ok,
    status: result.status,
    text: result.text,
    baseUrl: result.baseUrl,
  };
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNumericFromText(raw: string): number {
  const cleaned = raw.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  if (!cleaned) return 0;
  const num = Number(cleaned[0]);
  return Number.isFinite(num) ? num : 0;
}

function parseApSystemsHtmlCustomers(
  html: string,
  syncedAt: string
): NormalizedExternalPlant[] {
  const plants: NormalizedExternalPlant[] = [];
  const seenIds = new Set<string>();

  const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(html)) !== null) {
    const rowHtml = rowMatch[1];

    // Match APsystems EMA classic installer table (`turnToSingleCustomer('SID', 'ECU_ID', ...)`)
    // as well as older `managementClickCustomer('SID')` / `intoCustomerView` handlers
    const turnMatch = rowHtml.match(
      /turnToSingleCustomer\s*\(\s*['"]([A-Za-z0-9_-]{4,})['"]\s*,\s*['"]([A-Za-z0-9_-]*)['"]/i
    );
    const fallbackSidMatch =
      !turnMatch
        ? rowHtml.match(
            /managementClickCustomer\s*\(\s*['"]([A-Za-z0-9_-]{4,})['"]/i
          ) ||
          rowHtml.match(/clickCustomer\s*\(\s*['"]([A-Za-z0-9_-]{4,})['"]/i) ||
          rowHtml.match(
            /intoCustomer(?:View|Summary|Detail)[^'"]*?[?&](?:sid|systemId|userId)=([A-Za-z0-9_-]{4,})/i
          )
        : null;

    const sid = (turnMatch?.[1] || fallbackSidMatch?.[1] || '').trim();
    if (!sid || seenIds.has(sid)) continue;
    seenIds.add(sid);

    const rawCells: Array<{ html: string; text: string; className: string }> = [];
    const cellRegex = /<td\b([^>]*)>([\s\S]*?)<\/td>/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowHtml)) !== null) {
      const attrs = cellMatch[1] || '';
      const clsMatch = attrs.match(/class\s*=\s*['"]([^'"]*)['"]/i);
      rawCells.push({
        html: cellMatch[2],
        text: stripHtmlTags(cellMatch[2]),
        className: (clsMatch?.[1] || '').toLowerCase(),
      });
    }

    const cells = rawCells.map((c) => c.text);

    // Status extraction: prefer hidden input (`green` / `yellow` / `red` / `grey`) or `system_<color>.png`
    const statusCellHtml =
      rawCells.find((c) => c.className.includes('systemstatus'))?.html || rowHtml;
    const hiddenStatus =
      statusCellHtml
        .match(/<input[^>]+type=['"]hidden['"][^>]+value=['"]([a-z]+)['"]/i)?.[1]
        ?.toLowerCase() || '';
    const statusLower = `${hiddenStatus} ${statusCellHtml.toLowerCase()}`;

    let plantStatus: ServerPlantStatus = 'online';
    if (
      hiddenStatus === 'red' ||
      hiddenStatus === 'grey' ||
      hiddenStatus === 'gray' ||
      statusLower.includes('system_red') ||
      statusLower.includes('system_grey') ||
      statusLower.includes('system_gray') ||
      statusLower.includes('offline') ||
      statusLower.includes('light3') ||
      statusLower.includes('light4')
    ) {
      plantStatus = 'offline';
    } else if (
      hiddenStatus === 'yellow' ||
      hiddenStatus === 'orange' ||
      statusLower.includes('system_yellow') ||
      statusLower.includes('warn') ||
      statusLower.includes('alarm') ||
      statusLower.includes('light2')
    ) {
      plantStatus = 'warning';
    } else if (
      hiddenStatus === 'green' ||
      statusLower.includes('system_green')
    ) {
      plantStatus = 'online';
    }

    // Standard `intoUserListBelowInstaller.action` column layout:
    // 0:ID, 1:Account, 2:ECU ID, 3:ECU Name, 4:Name, 5:Company, 6:Country,
    // 7:State, 8:City, 9:Address, 10:Module Type, 11:Module STC, 12:Grid Type,
    // 13:System Size(kW), 14:System Type, 15:Inverter Series, 16:Register Date, 17:Status
    const isStandardInstallerTable = rawCells.length >= 16 && Boolean(turnMatch);

    const ecuFromTurn = (turnMatch?.[2] || '').trim();
    const ecuFromCell = isStandardInstallerTable ? cells[2] : '';
    const ecuRegexMatch = rowHtml.match(/\b(21\d{10}|40\d{10}|20\d{10})\b/);
    const ecuId =
      ecuFromTurn ||
      ecuFromCell ||
      ecuRegexMatch?.[1] ||
      `ECU-${sid.slice(0, 8)}`;

    const cleanField = (val: string | undefined): string => {
      const t = (val || '').trim();
      return !t || t === '--' || t === '-' ? '' : t;
    };

    const clientName = isStandardInstallerTable
      ? cleanField(cells[4]) ||
        cleanField(cells[3]) ||
        cleanField(cells[1]) ||
        `Sistema APsystems ${sid.slice(0, 8)}`
      : cells.find(
          (c) =>
            c.length >= 2 &&
            !/^\d+(?:\.\d+)?$/.test(c) &&
            !/^\d{4}-\d{2}-\d{2}/.test(c)
        ) || `Sistema APsystems ${sid.slice(0, 8)}`;

    const plantName = isStandardInstallerTable
      ? cleanField(cells[3]) || clientName
      : clientName;

    const city = isStandardInstallerTable
      ? cleanField(cells[8]) || 'Brasil'
      : 'Brasil (EMA)';
    const stateRaw = isStandardInstallerTable ? cleanField(cells[7]) : '';
    const state =
      stateRaw.length === 2
        ? stateRaw.toUpperCase()
        : stateRaw || 'BR';

    const capCell = rawCells.find((c) => c.className.includes('capacity'));
    let capacityKwp = capCell ? parseNumericFromText(capCell.text) : 0;
    if (capacityKwp <= 0 && isStandardInstallerTable) {
      capacityKwp = parseNumericFromText(cells[13] || '');
    }

    const invCell = rawCells.find((c) => c.className.includes('invertertype'));
    const inverterSeries =
      cleanField(invCell?.text) ||
      (isStandardInstallerTable ? cleanField(cells[15]) : '');
    const inverterModel = inverterSeries
      ? `APsystems ${inverterSeries}`
      : 'Microinversores APsystems (EMA)';

    let todayKwh = 0;
    let totalMwh = 0;
    if (!isStandardInstallerTable) {
      const numericCells = cells
        .map((c) => ({
          raw: c,
          lower: c.toLowerCase(),
          val: parseNumericFromText(c),
        }))
        .filter((c) => c.val > 0);
      for (const c of numericCells) {
        if (c.lower.includes('mwh')) {
          totalMwh = Number(c.val.toFixed(2));
        } else if (c.lower.includes('kwh')) {
          if (todayKwh === 0 && c.val < 5000) {
            todayKwh = Number(c.val.toFixed(1));
          } else if (totalMwh === 0) {
            totalMwh = Number((c.val / 1000).toFixed(2));
          }
        } else if (capacityKwp === 0 && c.val >= 0.5 && c.val <= 500) {
          capacityKwp = Number(c.val.toFixed(2));
        }
      }
    }

    plants.push({
      externalPlantId: `apsystems-${sid}`,
      clientName,
      plantName,
      city,
      state,
      brand: 'apsystems',
      inverterModel,
      serialNumber: ecuId,
      dataloggerId: ecuId,
      installedKwp: capacityKwp > 0 ? Number(capacityKwp.toFixed(2)) : 5,
      currentPowerKw: 0,
      todayEnergyKwh: todayKwh,
      monthEnergyKwh: Math.round(todayKwh),
      totalEnergyMwh: totalMwh,
      status: plantStatus,
      faultCode:
        plantStatus === 'warning'
          ? 'APS-ALARM'
          : plantStatus === 'offline'
            ? 'APS-ECU-OFF'
            : undefined,
      faultMessage:
        plantStatus === 'warning'
          ? 'Microinversores com alerta no portal APsystems EMA'
          : plantStatus === 'offline'
            ? 'ECU sem comunicação no portal APsystems EMA'
            : undefined,
      lastSyncAt: syncedAt,
    });
  }

  return plants;
}

function normalizeApSystemsJsonRecords(
  records: Record<string, unknown>[],
  syncedAt: string
): NormalizedExternalPlant[] {
  const out: NormalizedExternalPlant[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i];
    const sid = safeString(
      rec.sid ||
        rec.systemId ||
        rec.system_id ||
        rec.userId ||
        rec.id ||
        rec.customerId
    );
    if (!sid || seen.has(sid)) continue;
    seen.add(sid);

    const name = safeString(
      rec.customerName ||
        rec.systemName ||
        rec.userName ||
        rec.username ||
        rec.name ||
        rec.nickName,
      `Sistema APsystems ${sid}`
    );

    const rawLight = safeString(
      rec.light ?? rec.status ?? rec.ecuStatus ?? rec.systemStatus ?? '1'
    ).toLowerCase();
    let plantStatus: ServerPlantStatus = 'online';
    if (
      rawLight === '3' ||
      rawLight === '4' ||
      rawLight === '0' ||
      rawLight.includes('red') ||
      rawLight.includes('grey') ||
      rawLight.includes('gray') ||
      rawLight.includes('off')
    ) {
      plantStatus = 'offline';
    } else if (
      rawLight === '2' ||
      rawLight.includes('yellow') ||
      rawLight.includes('warn') ||
      rawLight.includes('alarm')
    ) {
      plantStatus = 'warning';
    }

    const rawCap = safeNumber(
      rec.capacity ?? rec.installedCapacity ?? rec.systemSize ?? rec.kwp,
      0
    );
    const installedKwp =
      rawCap > 1000 ? Number((rawCap / 1000).toFixed(2)) : Number(rawCap.toFixed(2));

    const todayEnergyKwh = Number(
      safeNumber(
        rec.todayEnergy ?? rec.today ?? rec.dailyEnergy ?? rec.dayEnergy,
        0
      ).toFixed(1)
    );
    const monthEnergyKwh = Math.round(
      safeNumber(
        rec.monthEnergy ?? rec.month ?? rec.monthlyEnergy,
        todayEnergyKwh
      )
    );
    const rawLifetime = safeNumber(
      rec.lifetimeEnergy ?? rec.lifetime ?? rec.totalEnergy ?? rec.total,
      0
    );
    const totalEnergyMwh = Number((rawLifetime / 1000).toFixed(2));
    const rawPower = safeNumber(
      rec.currentPower ?? rec.power ?? rec.lastPower,
      0
    );
    const currentPowerKw = Number(
      (rawPower > 200 ? rawPower / 1000 : rawPower).toFixed(2)
    );
    const ecuId = safeString(
      rec.ecuId || rec.ecu_id || rec.ecu || (Array.isArray(rec.ecus) ? rec.ecus[0] : ''),
      `ECU-${sid.slice(0, 8)}`
    );

    out.push({
      externalPlantId: `apsystems-${sid}`,
      clientName: name,
      plantName: name,
      city: safeString(rec.city || rec.address || rec.country, 'Brasil (EMA)'),
      state: 'BR',
      brand: 'apsystems',
      inverterModel: 'Microinversores APsystems (EMA Direto)',
      serialNumber: ecuId,
      dataloggerId: ecuId,
      installedKwp: installedKwp > 0 ? installedKwp : 5,
      currentPowerKw: plantStatus === 'offline' ? 0 : currentPowerKw,
      todayEnergyKwh,
      monthEnergyKwh,
      totalEnergyMwh,
      status: plantStatus,
      faultCode:
        plantStatus === 'warning'
          ? 'APS-ALARM'
          : plantStatus === 'offline'
            ? 'APS-ECU-OFF'
            : undefined,
      faultMessage:
        plantStatus === 'warning'
          ? 'Microinversores com alerta no portal APsystems EMA'
          : plantStatus === 'offline'
            ? 'ECU sem comunicação no portal APsystems EMA'
            : undefined,
      lastSyncAt: syncedAt,
    });
  }

  return out;
}

function getBrazilNowForApSystems(): {
  todayYmd: string;
  monthStartYmd: string;
  hour: number;
  minute: number;
} {
  const now = new Date();
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const pick = (t: Intl.DateTimeFormatPartTypes, fb: string) =>
      parts.find((p) => p.type === t)?.value ?? fb;
    const year = pick('year', String(now.getFullYear()));
    const month = pick('month', String(now.getMonth() + 1).padStart(2, '0'));
    const day = pick('day', String(now.getDate()).padStart(2, '0'));
    const rawHour = Number(pick('hour', String(now.getHours())));
    const minute = Number(pick('minute', String(now.getMinutes())));
    return {
      todayYmd: `${year}${month}${day}`,
      monthStartYmd: `${year}${month}01`,
      hour: rawHour === 24 ? 0 : Number.isFinite(rawHour) ? rawHour : 12,
      minute: Number.isFinite(minute) ? minute : 0,
    };
  } catch {
    const iso = now.toISOString();
    const ymd = iso.slice(0, 10).replace(/-/g, '');
    return {
      todayYmd: ymd,
      monthStartYmd: `${ymd.slice(0, 6)}01`,
      hour: now.getHours(),
      minute: now.getMinutes(),
    };
  }
}

async function enrichApSystemsWebPlantsTelemetry(
  plants: NormalizedExternalPlant[]
): Promise<NormalizedExternalPlant[]> {
  if (plants.length === 0) return plants;
  const brNow = getBrazilNowForApSystems();
  const BATCH_SIZE = 8;

  const enrichOne = async (
    plant: NormalizedExternalPlant
  ): Promise<NormalizedExternalPlant> => {
    const sid = plant.externalPlantId.replace(/^apsystems-/i, '').trim();
    if (!sid) return plant;

    try {
      const formHeaders = {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
      };

      const [hourlyResp, monthResp] = await Promise.all([
        fetchApSystemsPortal(
          '/ema/ajax/getReportApiAjax/getUserHourlyEnergyInDayAjax',
          {
            method: 'POST',
            headers: formHeaders,
            body: new URLSearchParams({
              selectedValue: '1',
              queryDate: brNow.todayYmd,
              systemId: sid,
              userId: sid,
            }).toString(),
          },
          false
        ),
        fetchApSystemsPortal(
          '/ema/ajax/getReportApiAjax/getDailyEnergyInPeriodForUserAjax',
          {
            method: 'POST',
            headers: formHeaders,
            body: new URLSearchParams({
              start: brNow.monthStartYmd,
              end: brNow.todayYmd,
              selectedValue: '1',
              systemId: sid,
              userId: sid,
            }).toString(),
          },
          false
        ),
      ]);

      let todayEnergyKwh = plant.todayEnergyKwh;
      let currentPowerKw = plant.currentPowerKw;
      let monthEnergyKwh = plant.monthEnergyKwh;

      if (hourlyResp.ok && hourlyResp.text.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(hourlyResp.text) as Record<string, unknown>;
          const list = Array.isArray(parsed.list) ? parsed.list : [];
          if (list.length > 0) {
            const hourly = Array.from({ length: 24 }, (_, h) =>
              Math.max(0, safeNumber(list[h], 0))
            );
            const sumToday = hourly.reduce((acc, v) => acc + v, 0);
            todayEnergyKwh = Number(sumToday.toFixed(3));

            if (plant.status === 'offline') {
              currentPowerKw = 0;
            } else {
              const currH = Math.max(0, Math.min(23, brNow.hour));
              const currVal = hourly[currH] ?? 0;
              const prevVal = currH > 0 ? (hourly[currH - 1] ?? 0) : 0;
              const capKw =
                plant.installedKwp > 0 ? plant.installedKwp * 1.05 : 9999;

              let estKw = 0;
              if (brNow.minute >= 15 && currVal > 0) {
                estKw = currVal / (brNow.minute / 60);
              } else if (prevVal > 0 && brNow.hour >= 6 && brNow.hour <= 19) {
                estKw = prevVal;
              } else if (currVal > 0) {
                estKw = currVal / Math.max(0.25, brNow.minute / 60);
              }
              currentPowerKw = Number(Math.min(capKw, estKw).toFixed(3));
            }
          }
        } catch {
          // Ignore malformed hourly JSON
        }
      }

      if (monthResp.ok && monthResp.text.trim().startsWith('{')) {
        try {
          const root = JSON.parse(monthResp.text) as Record<string, unknown>;
          const payload =
            (root[sid] && typeof root[sid] === 'object'
              ? (root[sid] as Record<string, unknown>)
              : (Object.values(root).find(
                  (v) =>
                    v &&
                    typeof v === 'object' &&
                    Array.isArray((v as Record<string, unknown>).energy)
                ) as Record<string, unknown> | undefined)) ?? {};

          const energies = Array.isArray(payload.energy)
            ? payload.energy.map((v) => Math.max(0, safeNumber(v, 0)))
            : [];
          const totalMonth = safeNumber(
            payload.total,
            energies.reduce((acc, v) => acc + v, 0)
          );
          if (totalMonth > 0) {
            monthEnergyKwh = Number(totalMonth.toFixed(3));
          } else if (todayEnergyKwh > 0) {
            monthEnergyKwh = Number(todayEnergyKwh.toFixed(3));
          }
        } catch {
          // Ignore malformed monthly JSON
        }
      }

      return {
        ...plant,
        currentPowerKw,
        todayEnergyKwh,
        monthEnergyKwh,
      };
    } catch {
      return plant;
    }
  };

  const enriched: NormalizedExternalPlant[] = [];
  for (let i = 0; i < plants.length; i += BATCH_SIZE) {
    const batch = plants.slice(i, i + BATCH_SIZE);
    const batchRes = await Promise.all(batch.map(enrichOne));
    enriched.push(...batchRes);
  }
  return enriched;
}

async function syncApSystemsWebPortal(
  syncedAt: string,
  force = false
): Promise<ConnectorSyncResult> {
  if (!force && apSystemsWebCache && Date.now() < apSystemsWebCache.expiresAt) {
    return apSystemsWebCache.result;
  }

  try {
    const auth = await obtainApSystemsWebSession(force);
    if (!auth.session) {
      return {
        brand: 'apsystems',
        configured: true,
        ok: false,
        plants: [],
        syncedAt,
        message:
          auth.error || 'Não foi possível entrar no portal APsystems EMA.',
      };
    }

    const session = auth.session;
    const jar = new Map<string, string>();
    for (const part of session.cookieHeader.split(';')) {
      const [k, ...rest] = part.trim().split('=');
      if (k && rest.length > 0) jar.set(k.trim(), rest.join('=').trim());
    }

    // 1. Check landed HTML directly
    let plants = parseApSystemsHtmlCustomers(session.landedHtml, syncedAt);

    // 2. Fetch the official EMA installer customer list (`intoUserListBelowInstaller.action`) with pagination
    if (plants.length === 0) {
      const listBasePath =
        '/ema/security/optmainmenu/intoUserListBelowInstaller.action';
      const firstPageUrl = resolveSafeApSystemsUrl(
        `${listBasePath}?pageNow=1&pageSize=50`,
        session.landedUrl
      );

      if (firstPageUrl) {
        try {
          const firstResp = await fetchApSystemsRaw(firstPageUrl, jar, {
            method: 'GET',
            headers: { Referer: session.landedUrl },
          });
          if (firstResp.status < 400) {
            const seenPlantIds = new Set<string>();
            const collected: NormalizedExternalPlant[] = [];
            const addUnique = (batch: NormalizedExternalPlant[]) => {
              for (const p of batch) {
                if (!seenPlantIds.has(p.externalPlantId)) {
                  seenPlantIds.add(p.externalPlantId);
                  collected.push(p);
                }
              }
            };

            addUnique(parseApSystemsHtmlCustomers(firstResp.text, syncedAt));

            const totalPageMatch =
              firstResp.text.match(/var\s+pCount\s*=\s*parseInt\s*\(\s*['"](\d+)['"]\s*\)/i) ||
              firstResp.text.match(/Total:\s*(\d+)/i);
            const totalPages = Math.min(
              10,
              Math.max(1, Number(totalPageMatch?.[1] || '1') || 1)
            );

            for (let page = 2; page <= totalPages; page += 1) {
              const nextUrl = resolveSafeApSystemsUrl(
                `${listBasePath}?pageNow=${page}&pageSize=50`,
                session.landedUrl
              );
              if (!nextUrl) break;
              const pageResp = await fetchApSystemsRaw(nextUrl, jar, {
                method: 'GET',
                headers: { Referer: firstPageUrl },
              });
              if (pageResp.status >= 400) break;
              const batch = parseApSystemsHtmlCustomers(pageResp.text, syncedAt);
              if (batch.length === 0) break;
              addUnique(batch);
            }

            if (collected.length > 0) {
              plants = collected;
            }
          }
        } catch {
          // fall through to secondary candidates
        }
      }
    }

    // 2b. Secondary fallback paths if installer account uses a different view
    if (plants.length === 0) {
      const candidatePaths = new Set<string>([
        '/ema/security/optmainmenu/intoUserOrInstallerList.action',
        '/ema/security/optmainmenu/intoEZUserListBelowInstaller.action',
      ]);

      for (const rawPath of candidatePaths) {
        const targetUrl = resolveSafeApSystemsUrl(rawPath, session.landedUrl);
        if (!targetUrl) continue;
        try {
          const pageResp = await fetchApSystemsRaw(targetUrl, jar, {
            method: 'GET',
            headers: { Referer: session.landedUrl },
          });
          if (pageResp.status < 400) {
            const parsed = parseApSystemsHtmlCustomers(pageResp.text, syncedAt);
            if (parsed.length > 0) {
              plants = parsed;
              break;
            }
          }
        } catch {
          // continue to next candidate
        }
      }
    }

    // 3. Try APsystems EMA AJAX JSON endpoints for installer customer list
    if (plants.length === 0) {
      const ajaxEndpoints = [
        '/ema/ajax/getUserApiAjax/getCustomerListAjax',
        '/ema/ajax/getInstallerApiAjax/getCustomerListAjax',
        '/ema/ajax/optAjax/getCustomerListAjax',
      ];
      for (const ep of ajaxEndpoints) {
        try {
          const ajaxUrl = `${session.baseUrl}${ep}`;
          const ajaxResp = await fetchApSystemsRaw(ajaxUrl, jar, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              Accept: 'application/json',
              'X-Requested-With': 'XMLHttpRequest',
              Origin: session.baseUrl,
              Referer: session.landedUrl,
            },
            body: new URLSearchParams({
              page: '1',
              pageSize: '200',
              rows: '200',
            }).toString(),
          });
          if (ajaxResp.status < 400 && ajaxResp.text.trim().startsWith('{')) {
            const parsedJson = JSON.parse(ajaxResp.text) as Record<string, unknown>;
            const arr = extractSolarmanArray(parsedJson);
            if (arr.length > 0) {
              plants = normalizeApSystemsJsonRecords(arr, syncedAt);
              if (plants.length > 0) break;
            }
          }
        } catch {
          // try next ajax endpoint
        }
      }
    }

    // 4. Enrich customer list with real-time power, today kWh, and monthly kWh from EMA AJAX
    if (plants.length > 0) {
      plants = await enrichApSystemsWebPlantsTelemetry(plants);
    }

    const result: ConnectorSyncResult = {
      brand: 'apsystems',
      configured: true,
      ok: true,
      plants,
      syncedAt,
      message:
        plants.length > 0
          ? `${plants.length} usina(s) sincronizada(s) via login direto APsystems EMA (sem limite de créditos).`
          : 'Login direto APsystems EMA autenticado, mas nenhuma usina foi listada nesta conta.',
    };

    if (plants.length > 0) {
      apSystemsWebCache = {
        expiresAt: Date.now() + APSYSTEMS_WEB_CACHE_TTL_MS,
        result,
      };
    }

    return result;
  } catch (err) {
    apSystemsWebSessionCache = null;
    const detail = err instanceof Error ? err.message : 'Falha de rede';
    return {
      brand: 'apsystems',
      configured: true,
      ok: false,
      plants: [],
      syncedAt,
      message: `Não foi possível conectar ao portal APsystems EMA (${detail}).`,
    };
  }
}

let apSystemsDailyCache: { dateKey: string; result: ConnectorSyncResult } | null = null;
let apSystemsInFlight: Promise<ConnectorSyncResult> | null = null;

async function syncApSystems(options?: { force?: boolean }): Promise<ConnectorSyncResult> {
  const syncedAt = new Date().toISOString();
  const resolved = await getResolvedPortalLogin('apsystems');
  const emaUser = resolved?.username || '';
  const emaPass = resolved?.password || '';
  const appId = getEnv('APSYSTEMS_APP_ID');
  const appSecret = getEnv('APSYSTEMS_APP_SECRET');

  // Prefer direct APsystems EMA login (no 1,000-call monthly Lv0 credit limit!)
  if (emaUser && emaPass) {
    const webResult = await syncApSystemsWebPortal(syncedAt, Boolean(options?.force));
    if (webResult.ok || resolved?.source === 'vault' || !appId || !appSecret) {
      return webResult;
    }
  }

  // If the user explicitly configured APsystems direct login in the vault, never silently
  // fall back to the exhausted OpenAPI Lv0 quota when an older encrypted entry needs re-saving.
  const apMeta = await getSafePortalCredentialMeta('apsystems');
  if (apMeta.needsReauth) {
    return {
      brand: 'apsystems',
      configured: true,
      ok: false,
      plants: [],
      syncedAt,
      message: `A senha salva do portal APsystems EMA (${apMeta.username || 'orner'}) precisa ser reconfirmada uma única vez após a correção da chave permanente do cofre. Clique em Editar credencial e salve a senha novamente.`,
    };
  }

  if (!appId || !appSecret) {
    return {
      brand: 'apsystems',
      configured: false,
      ok: false,
      plants: [],
      syncedAt,
      message:
        'Informe seu Nome de Usuário e Senha do portal APsystems EMA em Monitoramento → Integrações para conectar sem limite de créditos.',
    };
  }

  const todayKey = getBrazilDateKey();
  if (!options?.force && apSystemsDailyCache && apSystemsDailyCache.dateKey === todayKey) {
    return apSystemsDailyCache.result;
  }

  if (apSystemsInFlight) {
    return apSystemsInFlight;
  }

  const runFetch = async (): Promise<ConnectorSyncResult> => {
  const configuredScope = getEnv('APSYSTEMS_API_SCOPE').toLowerCase();
  const endpointPath =
    configuredScope === 'partner'
      ? '/installer/api/v2/partnerSystems'
      : '/installer/api/v2/systems';
  const signSegment =
    configuredScope === 'partner' ? 'partnerSystems' : 'systems';

  try {
    const rawList: Record<string, unknown>[] = [];
    let totalSystems = 0;

    // Fetch up to 6 pages (up to 300 systems)
    for (let page = 1; page <= 6; page += 1) {
      const { status, data } = await fetchJsonWithTimeout(
        `${APSYSTEMS_BASE_URL}${endpointPath}?page=${page}&size=50`,
        {
          method: 'POST',
          headers: buildApSystemsHeaders(signSegment, 'POST', appId, appSecret),
          body: JSON.stringify({ page, size: 50 }),
        }
      );

      const apiCode = safeNumber(data.code, -1);
      if (status >= 400 || apiCode !== 0) {
        if (page === 1) {
          // If we already have a previous in-memory snapshot and hit quota/rate limit (2005), preserve it
          if (apSystemsDailyCache && apSystemsDailyCache.result.plants.length > 0) {
            return {
              ...apSystemsDailyCache.result,
              message:
                apiCode === 2005
                  ? `Limite da API APsystems atingido (cód. 2005) — exibindo última leitura salva (${apSystemsDailyCache.result.plants.length} usinas).`
                  : apSystemsDailyCache.result.message,
            };
          }
          const friendlyMessage =
            apiCode === 2005
              ? 'Limite de requisições da conta APsystems OpenAPI excedido (código 2005 — cota mensal do plano Lv0). As usinas voltam automaticamente quando a cota reiniciar.'
              : `APsystems OpenAPI retornou código ${apiCode} (HTTP ${status}).`;
          return {
            brand: 'apsystems',
            configured: true,
            ok: false,
            plants: [],
            syncedAt,
            message: friendlyMessage,
          };
        }
        break;
      }

      const payload = (data.data as Record<string, unknown>) ?? {};
      const pageSystems = Array.isArray(payload.systems)
        ? (payload.systems as Record<string, unknown>[])
        : Array.isArray(payload.elements)
          ? (payload.elements as Record<string, unknown>[])
          : [];

      totalSystems = safeNumber(payload.total, pageSystems.length);
      rawList.push(...pageSystems);

      if (pageSystems.length === 0 || rawList.length >= totalSystems) {
        break;
      }
    }

    // By default use ONLY 1 API call (/systems) to protect APsystems Lv0 1,000 calls/month quota.
    // Detailed per-plant summary is fetched on demand when opening a plant drawer (or opt-in via APSYSTEMS_FETCH_BULK_SUMMARY=true).
    const summaryMap = new Map<string, Record<string, unknown>>();
    const fetchBulkSummary =
      getEnv('APSYSTEMS_FETCH_BULK_SUMMARY').toLowerCase() === 'true';
    if (fetchBulkSummary && rawList.length > 0 && rawList.length <= 50) {
      await Promise.all(
        rawList.map(async (sys) => {
          const sid = safeString(sys.sid);
          if (!sid) return;
          try {
            const sumResp = await fetchJsonWithTimeout(
              `${APSYSTEMS_BASE_URL}/installer/api/v2/systems/summary/${encodeURIComponent(sid)}`,
              {
                method: 'GET',
                headers: buildApSystemsHeaders(sid, 'GET', appId, appSecret),
              }
            );
            if (
              sumResp.status < 400 &&
              safeNumber(sumResp.data.code, -1) === 0 &&
              sumResp.data.data &&
              typeof sumResp.data.data === 'object'
            ) {
              summaryMap.set(sid, sumResp.data.data as Record<string, unknown>);
            }
          } catch {
            // Ignore individual summary timeout
          }
        })
      );
    }

    const plants: NormalizedExternalPlant[] = rawList.map((sys, idx) => {
      const sid = safeString(sys.sid, `aps-${idx + 1}`);
      const summary = summaryMap.get(sid) ?? {};
      const capacityKwp = Number(safeNumber(sys.capacity, 0).toFixed(2));

      // Official APsystems Manual p.9 light codes:
      // 1 = Green (normal/online), 2 = Yellow (alarm/warning), 3 = Red (ECU network offline), 4 = Grey (no data)
      const lightCode = safeNumber(sys.light, 1);
      const plantStatus: ServerPlantStatus =
        lightCode === 1 ? 'online' : lightCode === 2 ? 'warning' : 'offline';

      const ecuList = Array.isArray(sys.ecu) ? sys.ecu : [];
      const primaryEcu = safeString(
        ecuList[0] || sys.ecu_id,
        `ECU-${sid.slice(0, 8)}`
      );

      let faultCode: string | undefined;
      let faultMessage: string | undefined;
      if (lightCode === 2) {
        faultCode = 'APS-ALARM';
        faultMessage =
          'Alguns microinversores com alarme ou não registrados no EMA (luz amarela)';
      } else if (lightCode === 3) {
        faultCode = 'APS-ECU-OFF';
        faultMessage = 'ECU sem conexão de rede no EMA Manager (luz vermelha)';
      } else if (lightCode === 4 || lightCode === 0) {
        faultCode = 'APS-NO-DATA';
        faultMessage = 'Nenhum dado enviado pela ECU ainda no EMA (luz cinza)';
      }

      const displayName = safeString(
        sys.name || sys.username || sys.system_name,
        `Sistema APsystems ${sid}`
      );
      const tz = safeString(sys.timezone, '');
      const cityLabel =
        tz.includes('Sao_Paulo')
          ? 'São Paulo'
          : tz.includes('Noronha') || tz.includes('America/')
            ? 'Brasil (EMA)'
            : 'EMA Manager';

      const todayEnergyKwh = Number(safeNumber(summary.today, 0).toFixed(1));
      const monthEnergyKwh = Math.round(safeNumber(summary.month, 0));
      const totalEnergyMwh = Number(
        (safeNumber(summary.lifetime, 0) / 1000).toFixed(2)
      );

      const sysType = safeNumber(sys.type, 1);
      const typeLabel =
        sysType === 3
          ? 'APsystems PV + Bateria'
          : sysType === 2
            ? 'APsystems Armazenamento'
            : 'Microinversores APsystems';

      return {
        externalPlantId: `apsystems-${sid}`,
        clientName: displayName,
        plantName: displayName,
        city: safeString(sys.city, cityLabel),
        state: 'BR',
        brand: 'apsystems',
        inverterModel:
          ecuList.length > 1 ? `${typeLabel} (${ecuList.length} ECUs)` : typeLabel,
        serialNumber: sid,
        dataloggerId: primaryEcu,
        installedKwp: capacityKwp > 0 ? capacityKwp : 1,
        currentPowerKw: 0,
        todayEnergyKwh,
        monthEnergyKwh,
        totalEnergyMwh,
        status: plantStatus,
        faultCode,
        faultMessage,
        lastSyncAt: syncedAt,
      };
    });

    const finalResult: ConnectorSyncResult = {
      brand: 'apsystems',
      configured: true,
      ok: true,
      plants,
      syncedAt,
      message: `${plants.length} usina(s) sincronizada(s) via APsystems OpenAPI v2.`,
    };

    apSystemsDailyCache = {
      dateKey: todayKey,
      result: finalResult,
    };

    return finalResult;
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Falha de rede';
    return {
      brand: 'apsystems',
      configured: true,
      ok: false,
      plants: [],
      syncedAt,
      message: `Não foi possível conectar à APsystems OpenAPI (${detail}).`,
    };
  }
  };

  apSystemsInFlight = runFetch().finally(() => {
    apSystemsInFlight = null;
  });
  return apSystemsInFlight;
}

// ---------------------------------------------------------------------------
// 5. GOODWE SEMS PORTAL API V2
// ---------------------------------------------------------------------------
let goodWeCache: { expiresAt: number; result: ConnectorSyncResult } | null = null;
const GOODWE_CACHE_TTL_MS = 180_000;

export interface GoodWeSemsSession {
  gatewayHost: string;
  authTokenHeader: string;
  uid: string;
  sessionToken: string;
  buildXSignature: () => string;
}

let goodWeSessionCache: { expiresAt: number; session: GoodWeSemsSession } | null = null;

export async function getGoodWeSemsPlusSession(): Promise<
  { ok: true; session: GoodWeSemsSession } | { ok: false; error: string }
> {
  if (goodWeSessionCache && Date.now() < goodWeSessionCache.expiresAt) {
    return { ok: true, session: goodWeSessionCache.session };
  }

  const resolved = await getResolvedPortalLogin('goodwe');
  const account = resolved?.username || '';
  const password = resolved?.password || '';
  if (!account || !password) {
    return {
      ok: false,
      error: 'Informe seu Usuário/E-mail e Senha do GoodWe SEMS em Monitoramento → Integrações.',
    };
  }

  const md5Hex = crypto.createHash('md5').update(password, 'utf8').digest('hex');
  const encodedPwd = Buffer.from(md5Hex, 'utf8').toString('base64');

  const initialTokenHeader = JSON.stringify({
    uid: '',
    timestamp: 0,
    token: '',
    client: 'semsPlusWeb',
    version: '',
    language: 'en',
  });

  const loginResp = await fetchJsonWithTimeout(GOODWE_SEMSPLUS_LOGIN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      token: initialTokenHeader,
    },
    body: JSON.stringify({
      account,
      pwd: encodedPwd,
      is_local: false,
    }),
  });

  const loginData =
    loginResp.data.data && typeof loginResp.data.data === 'object'
      ? (loginResp.data.data as Record<string, unknown>)
      : {};
  const sessionToken = safeString(loginData.token);
  const uid = safeString(loginData.uid);
  const timestamp = safeNumber(loginData.timestamp, Date.now());

  if (loginResp.status >= 400 || !sessionToken || !uid) {
    const msg = safeString(
      loginResp.data.message || loginResp.data.msg,
      `HTTP ${loginResp.status}`
    );
    return {
      ok: false,
      error: `GoodWe SEMS+ retornou erro no login: ${msg}.`,
    };
  }

  const components =
    loginResp.data.components && typeof loginResp.data.components === 'object'
      ? (loginResp.data.components as Record<string, unknown>)
      : {};
  const rawApi = safeString(
    loginResp.data.api || components.api || loginData.api
  );
  const safeApiBase = resolveSafeGoodWeApiBase(
    rawApi || 'https://us-gateway.semsportal.com/'
  );
  const gatewayOrigin = new URL(safeApiBase).origin;
  const gatewayHost = gatewayOrigin.includes('semsportal.com')
    ? gatewayOrigin
    : 'https://us-gateway.semsportal.com';

  const authTokenHeader = JSON.stringify({
    ...loginData,
    uid,
    timestamp,
    token: sessionToken,
    client: safeString(loginData.client, 'semsPlusWeb'),
    version: safeString(loginData.version, ''),
    language: safeString(loginData.language, 'en'),
  });

  const buildXSignature = (): string => {
    const ms = String(Date.now());
    const shaHex = crypto
      .createHash('sha256')
      .update(`${ms}@${uid}@${sessionToken}`, 'utf8')
      .digest('hex');
    return Buffer.from(`${shaHex}@${ms}`, 'utf8').toString('base64');
  };

  const session: GoodWeSemsSession = {
    gatewayHost,
    authTokenHeader,
    uid,
    sessionToken,
    buildXSignature,
  };

  goodWeSessionCache = {
    expiresAt: Date.now() + 20 * 60_000,
    session,
  };

  return { ok: true, session };
}

async function syncGoodWe(): Promise<ConnectorSyncResult> {
  const syncedAt = new Date().toISOString();
  const resolved = await getResolvedPortalLogin('goodwe');
  const account = resolved?.username || '';
  const password = resolved?.password || '';

  if (!account || !password) {
    return {
      brand: 'goodwe',
      configured: false,
      ok: false,
      plants: [],
      syncedAt,
      message: 'Informe seu Usuário/E-mail e Senha do GoodWe SEMS em Monitoramento → Integrações.',
    };
  }

  if (goodWeCache && Date.now() < goodWeCache.expiresAt) {
    return goodWeCache.result;
  }

  try {
    const md5Hex = crypto
      .createHash('md5')
      .update(password, 'utf8')
      .digest('hex');
    const encodedPwd = Buffer.from(md5Hex, 'utf8').toString('base64');

    const initialTokenHeader = JSON.stringify({
      uid: '',
      timestamp: 0,
      token: '',
      client: 'semsPlusWeb',
      version: '',
      language: 'en',
    });

    const loginResp = await fetchJsonWithTimeout(GOODWE_SEMSPLUS_LOGIN_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          token: initialTokenHeader,
        },
        body: JSON.stringify({
          account,
          pwd: encodedPwd,
          is_local: false,
        }),
      }
    );

    const loginData =
      loginResp.data.data && typeof loginResp.data.data === 'object'
        ? (loginResp.data.data as Record<string, unknown>)
        : {};
    const sessionToken = safeString(loginData.token);
    const uid = safeString(loginData.uid);
    const timestamp = safeNumber(loginData.timestamp, Date.now());

    if (loginResp.status >= 400 || !sessionToken || !uid) {
      const msg = safeString(
        loginResp.data.message || loginResp.data.msg,
        `HTTP ${loginResp.status}`
      );
      return {
        brand: 'goodwe',
        configured: true,
        ok: false,
        plants: [],
        syncedAt,
        message: `GoodWe SEMS+ retornou erro no login: ${msg}. Confira GOODWE_ACCOUNT e GOODWE_PASSWORD.`,
      };
    }

    const components =
      loginResp.data.components && typeof loginResp.data.components === 'object'
        ? (loginResp.data.components as Record<string, unknown>)
        : {};
    const rawApi = safeString(
      loginResp.data.api || components.api || loginData.api
    );
    const safeApiBase = resolveSafeGoodWeApiBase(
      rawApi || 'https://us-gateway.semsportal.com/'
    );
    const gatewayOrigin = new URL(safeApiBase).origin;
    const gatewayHost = gatewayOrigin.includes('semsportal.com')
      ? gatewayOrigin
      : 'https://us-gateway.semsportal.com';

    const authTokenHeader = JSON.stringify({
      ...loginData,
      uid,
      timestamp,
      token: sessionToken,
      client: safeString(loginData.client, 'semsPlusWeb'),
      version: safeString(loginData.version, ''),
      language: safeString(loginData.language, 'en'),
    });

    const buildXSignature = (): string => {
      const ms = String(Date.now());
      const shaHex = crypto
        .createHash('sha256')
        .update(`${ms}@${uid}@${sessionToken}`, 'utf8')
        .digest('hex');
      return Buffer.from(`${shaHex}@${ms}`, 'utf8').toString('base64');
    };

    const rawStations: Record<string, unknown>[] = [];
    let totalStations = 0;

    for (let current = 1; current <= 10; current += 1) {
      const pageResp = await fetchJsonWithTimeout(
        `${gatewayHost}/web/sems/sems-plant/api/stations/page`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            token: authTokenHeader,
            'X-Signature': buildXSignature(),
          },
          body: JSON.stringify({ current, size: 50 }),
        }
      );

      if (pageResp.status >= 400 || safeString(pageResp.data.code) !== '00000') {
        if (current === 1) {
          return {
            brand: 'goodwe',
            configured: true,
            ok: false,
            plants: [],
            syncedAt,
            message: `GoodWe SEMS+ retornou erro ao listar usinas: ${safeString(pageResp.data.message || pageResp.data.msg, `HTTP ${pageResp.status}`)}`,
          };
        }
        break;
      }

      const d =
        pageResp.data.data && typeof pageResp.data.data === 'object'
          ? (pageResp.data.data as Record<string, unknown>)
          : {};
      const pageList = Array.isArray(d.dataList)
        ? (d.dataList as Record<string, unknown>[])
        : [];
      totalStations = safeNumber(d.total, totalStations);
      rawStations.push(...pageList);

      if (
        pageList.length === 0 ||
        pageList.length < 50 ||
        (totalStations > 0 && rawStations.length >= totalStations)
      ) {
        break;
      }
    }

    const parseBrazilianCityState = (
      rawAddress: string
    ): { city: string; state: string } => {
      if (!rawAddress) return { city: 'GoodWe SEMS+', state: 'BR' };
      const match = rawAddress.match(/,\s*([^,]+?)\s*-\s*([A-Z]{2})(?:\s*,|\s*$)/);
      if (match) {
        return { city: match[1].trim(), state: match[2].trim() };
      }
      return { city: rawAddress.slice(0, 48), state: 'BR' };
    };

    const plants: NormalizedExternalPlant[] = rawStations.map((st, idx) => {
      const stationId = safeString(
        st.id || st.stationId || st.powerstation_id,
        `gw-${idx + 1}`
      );

      // GoodWe SEMS+ status codes: 1=Normal/Online, 0=Waiting/Standby, 2=Fault/Alarm, -1/-2=Offline
      const rawStatusNum = safeNumber(
        st.status ?? st.stationStatus ?? st.powerstationStatus,
        1
      );
      const rawStatusStr = safeString(
        st.status ?? st.stationStatus ?? st.statusDesc
      ).toLowerCase();

      let plantStatus: ServerPlantStatus = 'online';
      if (
        rawStatusNum === -1 ||
        rawStatusNum === -2 ||
        rawStatusStr === 'offline' ||
        rawStatusStr === 'off'
      ) {
        plantStatus = 'offline';
      } else if (
        rawStatusNum === 2 ||
        rawStatusNum === 0 ||
        rawStatusStr === 'fault' ||
        rawStatusStr === 'alarm' ||
        rawStatusStr === 'warning' ||
        rawStatusStr === 'standby'
      ) {
        plantStatus = 'warning';
      }

      const pvKwp = safeNumber(
        st.pvInstallP ?? st.capacity ?? st.installedCapacity,
        0
      );
      const inverterAcKw = safeNumber(st.installedPower, 0);
      const capacityKwp = Number(
        (pvKwp > 0 ? pvKwp : inverterAcKw > 0 ? inverterAcKw : 5).toFixed(2)
      );

      const rawPowerKw = safeNumber(
        st.pSystem ?? st.pacKw ?? st.pac_kw ?? st.pac ?? st.currentPower,
        0
      );
      const currentPowerKw = Number(
        (rawPowerKw > capacityKwp * 2 && rawPowerKw > 20
          ? rawPowerKw / 1000
          : rawPowerKw
        ).toFixed(2)
      );

      const todayEnergyKwh = Number(
        safeNumber(
          st.productionToday ?? st.eday ?? st.dayGeneration ?? st.todayEnergy,
          0
        ).toFixed(1)
      );
      const rawMonthEnergy = safeNumber(
        st.productionMonth ??
          st.monthProduction ??
          st.emonth ??
          st.eMonth ??
          st.monthGeneration ??
          st.monthlyGeneration ??
          st.monthEnergy,
        0
      );
      const monthEnergyKwh = Math.round(
        rawMonthEnergy > 0 ? rawMonthEnergy : todayEnergyKwh
      );
      const totalEnergyRaw = safeNumber(
        st.productionTotal ??
          st.totalProduction ??
          st.allProduction ??
          st.cumulativeProduction ??
          st.etotal ??
          st.eTotal ??
          st.totalGeneration ??
          st.allGeneration ??
          st.totalEnergy ??
          st.generationTotal,
        0
      );
      const totalUnit = safeString(
        st.productionTotalUnit ?? st.totalUnit ?? ''
      ).toLowerCase();
      const totalEnergyMwh = Number(
        (totalUnit === 'mwh' ? totalEnergyRaw : totalEnergyRaw / 1000).toFixed(2)
      );

      let faultCode: string | undefined;
      let faultMessage: string | undefined;
      if (plantStatus === 'offline') {
        faultCode = 'GW-OFFLINE';
        faultMessage = 'Usina desconectada ou sem comunicação no GoodWe SEMS+';
      } else if (
        rawStatusNum === 2 ||
        rawStatusStr === 'fault' ||
        rawStatusStr === 'alarm'
      ) {
        faultCode = 'GW-FAULT';
        faultMessage = 'Falha ou alarme reportado no GoodWe SEMS+';
      } else if (rawStatusNum === 0 || rawStatusStr === 'standby') {
        faultCode = 'GW-STANDBY';
        faultMessage = 'Inversor em espera (standby) no GoodWe SEMS+';
      }

      const name = safeString(
        st.name || st.stationName || st.stationname,
        `Usina GoodWe #${idx + 1}`
      );
      const { city, state } = parseBrazilianCityState(
        safeString(st.googleAddress || st.address || st.location)
      );
      const model =
        inverterAcKw > 0
          ? `Inversor GoodWe ${inverterAcKw} kW (SEMS+)`
          : safeString(
              st.stationTypeName || st.powerstation_type,
              'Inversor GoodWe (SEMS+)'
            );

      return {
        externalPlantId: `goodwe-${stationId}`,
        clientName: name,
        plantName: name,
        city,
        state,
        brand: 'goodwe',
        inverterModel: model,
        serialNumber: stationId.slice(0, 14),
        dataloggerId: `SEMS-${stationId.slice(0, 8)}`,
        installedKwp: capacityKwp,
        currentPowerKw: plantStatus === 'offline' ? 0 : currentPowerKw,
        todayEnergyKwh,
        monthEnergyKwh,
        totalEnergyMwh,
        status: plantStatus,
        faultCode,
        faultMessage,
        lastSyncAt: syncedAt,
      };
    });

    const finalResult: ConnectorSyncResult = {
      brand: 'goodwe',
      configured: true,
      ok: true,
      plants,
      syncedAt,
      message: `${plants.length} usina(s) sincronizada(s) via GoodWe SEMS+.`,
    };

    goodWeCache = {
      expiresAt: Date.now() + GOODWE_CACHE_TTL_MS,
      result: finalResult,
    };

    return finalResult;
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Falha de rede';
    return {
      brand: 'goodwe',
      configured: true,
      ok: false,
      plants: [],
      syncedAt,
      message: `Não foi possível conectar ao GoodWe SEMS+ (${detail}).`,
    };
  }
}

// ---------------------------------------------------------------------------
// 6. SHINESERVER V3 DIRECT LOGIN (INTELBRAS SOLAR & GROWATT SERVER)
// ---------------------------------------------------------------------------
let intelbrasCache: { expiresAt: number; result: ConnectorSyncResult } | null =
  null;
const SHINESERVER_WEB_CACHE_TTL_MS = 180_000;

function normalizeShineServerPlant(
  item: Record<string, unknown>,
  brand: 'intelbras' | 'growatt',
  portalLabel: string,
  idx: number,
  syncedAt: string
): NormalizedExternalPlant {
  const id = safeString(
    item.pId || item.id || item.plantId || item.plant_id,
    String(idx + 1)
  );
  const name = safeString(
    item.plantName || item.name || item.stationName,
    `${portalLabel} Usina #${idx + 1}`
  );
  const nominalRaw = safeNumber(
    item.nominalPower ?? item.nominal_power ?? item.capacity ?? item.peakPower,
    0
  );
  const installedKwp =
    nominalRaw > 100
      ? Number((nominalRaw / 1000).toFixed(2))
      : Number(nominalRaw.toFixed(2));

  const rawPower = safeNumber(
    item.pac ?? item.currentPower ?? item.currPower ?? item.power,
    0
  );
  const currentPowerKw = Number(
    (rawPower > 200 ? rawPower / 1000 : rawPower).toFixed(2)
  );
  const todayEnergyKwh = Number(
    safeNumber(item.eToday ?? item.todayEnergy ?? item.today, 0).toFixed(1)
  );
  const monthEnergyKwh = Math.round(
    safeNumber(item.eMonth ?? item.monthEnergy ?? item.month, todayEnergyKwh)
  );
  const rawTotal = safeNumber(
    item.eTotal ?? item.totalEnergy ?? item.total,
    0
  );
  const totalEnergyMwh = Number((rawTotal / 1000).toFixed(2));

  const statusVal = safeString(item.status ?? item.plantStatus ?? '1').toLowerCase();
  let status: ServerPlantStatus = 'online';
  if (
    statusVal === '0' ||
    statusVal === '-1' ||
    statusVal === 'offline' ||
    statusVal === 'disconnect'
  ) {
    status = 'offline';
  } else if (
    statusVal === '2' ||
    statusVal === '3' ||
    statusVal === '4' ||
    statusVal.includes('fault') ||
    statusVal.includes('alarm') ||
    statusVal.includes('warn')
  ) {
    status = 'warning';
  }

  return {
    externalPlantId: `${brand}-${id}`,
    clientName: safeString(item.plantName || item.name || item.accountName || item.userName, name),
    plantName: name,
    city: safeString(item.plantCity || item.city || item.mapCity || item.country, 'Brasil'),
    state: 'BR',
    brand,
    inverterModel:
      brand === 'intelbras'
        ? safeString(item.deviceModel || item.model, 'Inversor Intelbras Solar')
        : safeString(item.deviceModel || item.model, 'Inversor Growatt'),
    serialNumber: safeString(item.sn || item.datalogSn || item.serialNumber, id),
    dataloggerId: safeString(item.datalogSn || item.datalogger, `${brand.toUpperCase()}-${id}`),
    installedKwp: installedKwp > 0 ? installedKwp : 5,
    currentPowerKw: status === 'offline' ? 0 : currentPowerKw,
    todayEnergyKwh,
    monthEnergyKwh,
    totalEnergyMwh,
    status,
    faultCode:
      status === 'warning'
        ? `${brand.toUpperCase()}-WARN`
        : status === 'offline'
          ? `${brand.toUpperCase()}-OFF`
          : undefined,
    faultMessage:
      status === 'warning'
        ? `Alerta detectado no portal ${portalLabel}`
        : status === 'offline'
          ? `Usina offline no portal ${portalLabel}`
          : undefined,
    lastSyncAt: syncedAt,
  };
}

async function trySyncOssInstallerPortal(params: {
  brand: 'intelbras' | 'growatt';
  ossBaseUrl: string;
  refererUrl: string;
  portalLabel: string;
  username: string;
  password: string;
  syncedAt: string;
}): Promise<ConnectorSyncResult | null> {
  const { brand, ossBaseUrl, refererUrl, portalLabel, username, password, syncedAt } = params;
  const jar = new Map<string, string>();

  const ossFetch = async (
    path: string,
    init: RequestInit = {}
  ): Promise<{ status: number; json: Record<string, unknown> | null }> => {
    const url = `${ossBaseUrl}${path.startsWith('/') ? '' : '/'}${path}`;
    const headers: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: 'application/json, text/plain, */*',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: refererUrl,
      Origin: ossBaseUrl,
      ...(init.headers as Record<string, string> | undefined),
    };
    if (jar.size > 0) {
      headers.Cookie = serializeCookieJar(jar);
    }
    const resp = await fetch(url, {
      ...init,
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    mergeCookiesFromResponse(jar, resp);
    const text = await resp.text();
    let json: Record<string, unknown> | null = null;
    try {
      const trimmed = text.trim();
      if (trimmed.startsWith('{')) {
        json = JSON.parse(trimmed) as Record<string, unknown>;
      }
    } catch {
      json = null;
    }
    return { status: resp.status, json };
  };

  try {
    const loginResp = await ossFetch('/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      },
      body: new URLSearchParams({
        userName: username,
        password,
        lang: 'en',
      }).toString(),
    });

    if (safeNumber(loginResp.json?.result, 0) !== 1) {
      return null;
    }

    // Authenticated as OSS Installer! Paginate `/deviceManage/plantManage/list`
    const rawPlants: Record<string, unknown>[] = [];
    const seenIds = new Set<string>();
    let maxPages = 1;

    for (let page = 1; page <= Math.min(maxPages, 15); page += 1) {
      const qs = new URLSearchParams({
        page: String(page),
        iCode: '',
        uOrP: '',
        groupId: '-1',
        city: '',
        designPower: '',
        totalPowerstar: '',
        totalPowerend: '',
        createPlantstatrime: '',
        createPlantendTime: '',
        deviceSN: '',
        plantType: '-1',
        status: '',
        order: '1',
      }).toString();

      const listResp = await ossFetch(`/deviceManage/plantManage/list?${qs}`, {
        method: 'GET',
        headers: { Referer: `${ossBaseUrl}/` },
      });

      if (safeNumber(listResp.json?.result, 0) !== 1) {
        break;
      }

      const obj =
        listResp.json?.obj && typeof listResp.json.obj === 'object'
          ? (listResp.json.obj as Record<string, unknown>)
          : {};
      const reportedMax = safeNumber(obj.maxPage, 1);
      if (reportedMax > maxPages) maxPages = reportedMax;

      const pagers = Array.isArray(obj.pagers) ? obj.pagers : [];
      for (const pager of pagers) {
        if (!pager || typeof pager !== 'object') continue;
        const datas = Array.isArray((pager as Record<string, unknown>).datas)
          ? ((pager as Record<string, unknown>).datas as unknown[])
          : [];
        for (const row of datas) {
          if (!row || typeof row !== 'object') continue;
          const rec = row as Record<string, unknown>;
          const pid = safeString(rec.pId || rec.id || rec.plantId);
          if (pid && seenIds.has(pid)) continue;
          if (pid) seenIds.add(pid);
          rawPlants.push(rec);
        }
      }
    }

    const plants = rawPlants.map((row, idx) =>
      normalizeShineServerPlant(row, brand, portalLabel, idx, syncedAt)
    );

    const finalResult: ConnectorSyncResult = {
      brand,
      configured: true,
      ok: true,
      plants,
      syncedAt,
      message:
        plants.length > 0
          ? `${plants.length} usina(s) sincronizada(s) via portal instalador ${portalLabel} OSS.`
          : `Login instalador ${portalLabel} OSS autenticado, mas nenhuma usina foi encontrada nesta conta.`,
    };

    if (brand === 'intelbras' && plants.length > 0) {
      intelbrasCache = {
        expiresAt: Date.now() + SHINESERVER_WEB_CACHE_TTL_MS,
        result: finalResult,
      };
    } else if (brand === 'growatt' && plants.length > 0) {
      growattCache = {
        expiresAt: Date.now() + GROWATT_CACHE_TTL_MS,
        result: finalResult,
      };
    }

    return finalResult;
  } catch {
    return null;
  }
}

async function syncShineServerWebPortal(params: {
  brand: 'intelbras' | 'growatt';
  baseUrl: string;
  ossBaseUrl?: string;
  portalLabel: string;
  username: string;
  password: string;
  syncedAt: string;
}): Promise<ConnectorSyncResult> {
  const { brand, baseUrl, ossBaseUrl, portalLabel, username, password, syncedAt } = params;

  // 0. Match the portal's own login2() flow: try OSS Installer Portal first (e.g. solar-adm.intelbras.com.br)
  if (ossBaseUrl) {
    const ossResult = await trySyncOssInstallerPortal({
      brand,
      ossBaseUrl,
      refererUrl: `${baseUrl}/`,
      portalLabel,
      username,
      password,
      syncedAt,
    });
    if (ossResult) {
      return ossResult;
    }
  }

  const jar = new Map<string, string>();

  const portalFetch = async (
    pathOrUrl: string,
    init: RequestInit = {}
  ): Promise<{ status: number; text: string; json: Record<string, unknown> | unknown[] | null }> => {
    const url = pathOrUrl.startsWith('http')
      ? pathOrUrl
      : `${baseUrl}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
    const headers: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: 'application/json, text/plain, */*',
      Referer: `${baseUrl}/`,
      Origin: baseUrl,
      ...(init.headers as Record<string, string> | undefined),
    };
    if (jar.size > 0) {
      headers.Cookie = serializeCookieJar(jar);
    }
    const resp = await fetch(url, {
      ...init,
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    mergeCookiesFromResponse(jar, resp);
    const text = await resp.text();
    let json: Record<string, unknown> | unknown[] | null = null;
    try {
      const trimmed = text.trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        json = JSON.parse(trimmed) as Record<string, unknown> | unknown[];
      }
    } catch {
      json = null;
    }
    return { status: resp.status, text, json };
  };

  try {
    // 1. Seed JSESSIONID cookie from login page
    await portalFetch('/', { method: 'GET' });

    // 2. Authenticate via ShineServer v3 `/login` endpoint (plain password first, MD5 fallback)
    const loginAttempt = async (pwd: string) =>
      portalFetch('/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: new URLSearchParams({
          account: username,
          password: pwd,
          validateCode: '',
        }).toString(),
      });

    let authResp = await loginAttempt(password);
    let authObj =
      authResp.json && !Array.isArray(authResp.json)
        ? authResp.json
        : ({} as Record<string, unknown>);

    if (safeNumber(authObj.result, 0) !== 1) {
      // Classic Growatt/ShineServer MD5 password hashing (leading zero bytes replaced with 'c')
      const md5Hex = crypto
        .createHash('md5')
        .update(password, 'utf8')
        .digest('hex')
        .replace(/(..)/g, (pair) => (pair.startsWith('0') ? `c${pair[1]}` : pair));
      const md5Resp = await loginAttempt(md5Hex);
      const md5Obj =
        md5Resp.json && !Array.isArray(md5Resp.json)
          ? md5Resp.json
          : ({} as Record<string, unknown>);
      if (safeNumber(md5Obj.result, 0) === 1) {
        authResp = md5Resp;
        authObj = md5Obj;
      }
    }

    if (safeNumber(authObj.result, 0) !== 1) {
      const rawMsg = safeString(
        authObj.msg || authObj.message,
        'Usuário ou senha incorretos'
      );
      return {
        brand,
        configured: true,
        ok: false,
        plants: [],
        syncedAt,
        message: `${portalLabel} recusou o login: ${rawMsg}. Confira seu Usuário e Senha em Editar credencial.`,
      };
    }

    // 3. Query plant list (ShineServer v3 endpoints)
    const rawPlants: Record<string, unknown>[] = [];
    const listEndpoints: Array<{ path: string; body: Record<string, string> }> = [
      {
        path: '/panel/getPlantList',
        body: { currPage: '1', plantType: '-1', orderType: '0' },
      },
      {
        path: '/plant/getPlantList',
        body: { currPage: '1', plantType: '-1', orderType: '0' },
      },
      {
        path: '/index/getPlantListTitle',
        body: {},
      },
    ];

    for (const ep of listEndpoints) {
      const listResp = await portalFetch(ep.path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: new URLSearchParams(ep.body).toString(),
      });

      if (Array.isArray(listResp.json)) {
        for (const row of listResp.json) {
          if (row && typeof row === 'object') {
            rawPlants.push(row as Record<string, unknown>);
          }
        }
      } else if (listResp.json && typeof listResp.json === 'object') {
        const extracted = extractSolarmanArray(listResp.json);
        if (extracted.length > 0) {
          rawPlants.push(...extracted);
        }
      }
      if (rawPlants.length > 0) break;
    }

    // Enrich title-only plants with `/panel/getPlantData` when metrics are missing
    const enriched: Record<string, unknown>[] = [];
    for (const row of rawPlants.slice(0, 60)) {
      const pid = safeString(row.id || row.plantId || row.plant_id);
      const hasMetrics =
        row.eToday !== undefined ||
        row.nominalPower !== undefined ||
        row.eTotal !== undefined;
      if (pid && !hasMetrics) {
        try {
          const detail = await portalFetch(
            `/panel/getPlantData?plantId=${encodeURIComponent(pid)}`,
            {
              method: 'POST',
              headers: { 'X-Requested-With': 'XMLHttpRequest' },
            }
          );
          if (detail.json && !Array.isArray(detail.json)) {
            const obj = (detail.json.obj ?? detail.json) as Record<string, unknown>;
            enriched.push({ ...row, ...obj });
            continue;
          }
        } catch {
          // keep base row
        }
      }
      enriched.push(row);
    }

    const plants = enriched.map((row, idx) =>
      normalizeShineServerPlant(row, brand, portalLabel, idx, syncedAt)
    );

    const finalResult: ConnectorSyncResult = {
      brand,
      configured: true,
      ok: true,
      plants,
      syncedAt,
      message:
        plants.length > 0
          ? `${plants.length} usina(s) sincronizada(s) via login direto ${portalLabel}.`
          : `Login direto ${portalLabel} autenticado, mas nenhuma usina foi encontrada nesta conta.`,
    };

    if (brand === 'intelbras' && plants.length > 0) {
      intelbrasCache = {
        expiresAt: Date.now() + SHINESERVER_WEB_CACHE_TTL_MS,
        result: finalResult,
      };
    } else if (brand === 'growatt' && plants.length > 0) {
      growattCache = {
        expiresAt: Date.now() + GROWATT_CACHE_TTL_MS,
        result: finalResult,
      };
    }

    return finalResult;
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Falha de rede';
    return {
      brand,
      configured: true,
      ok: false,
      plants: [],
      syncedAt,
      message: `Não foi possível conectar ao portal ${portalLabel} (${detail}).`,
    };
  }
}

async function syncIntelbras(): Promise<ConnectorSyncResult> {
  const syncedAt = new Date().toISOString();
  const resolved = await getResolvedPortalLogin('intelbras');
  if (!resolved?.username || !resolved?.password) {
    return {
      brand: 'intelbras',
      configured: false,
      ok: false,
      plants: [],
      syncedAt,
      message:
        'Informe seu Usuário e Senha do portal Intelbras Solar em Monitoramento → Integrações.',
    };
  }

  if (intelbrasCache && Date.now() < intelbrasCache.expiresAt) {
    return intelbrasCache.result;
  }

  return syncShineServerWebPortal({
    brand: 'intelbras',
    baseUrl: INTELBRAS_WEB_URL,
    ossBaseUrl: INTELBRAS_OSS_URL,
    portalLabel: 'Intelbras Solar',
    username: resolved.username,
    password: resolved.password,
    syncedAt,
  });
}

export function clearBrandCaches(brand: ServerSolarBrand): void {
  switch (brand) {
    case 'growatt':
      growattCache = null;
      break;
    case 'foxess':
      foxEssCache = null;
      break;
    case 'deye':
      solarmanCache = null;
      solarmanWebSessionCache = null;
      break;
    case 'apsystems':
      apSystemsWebSessionCache = null;
      apSystemsWebCache = null;
      apSystemsDailyCache = null;
      apSystemsInFlight = null;
      break;
    case 'goodwe':
      goodWeCache = null;
      goodWeSessionCache = null;
      break;
    case 'intelbras':
      intelbrasCache = null;
      break;
  }
}

export async function syncBrandFromServer(
  brand: ServerSolarBrand,
  options?: { force?: boolean }
): Promise<ConnectorSyncResult> {
  switch (brand) {
    case 'growatt':
      return syncGrowatt();
    case 'foxess':
      return syncFoxEss();
    case 'deye':
      return syncDeye();
    case 'apsystems':
      return syncApSystems(options);
    case 'goodwe':
      return syncGoodWe();
    case 'intelbras':
      return syncIntelbras();
  }
}
