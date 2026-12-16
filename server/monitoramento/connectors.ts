import crypto from 'node:crypto';

export type ServerSolarBrand =
  | 'growatt'
  | 'foxess'
  | 'deye'
  | 'apsystems'
  | 'goodwe';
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
export const FOXESS_BASE_URL = 'https://www.foxesscloud.com';
export const APSYSTEMS_BASE_URL = 'https://api.apsystemsema.com:9282';
export const SOLARMAN_BASE_URL = 'https://globalapi.solarmanpv.com';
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

export function getAllConnectorStatuses(): ConnectorStatusInfo[] {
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
      optionalEnvVars: [],
      authMethod: 'Header token (Growatt OpenAPI v1)',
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
      portalName: 'SOLARMAN Business / DeyeCloud',
      requiredEnvVars: [
        'SOLARMAN_APP_ID',
        'SOLARMAN_APP_SECRET',
        'SOLARMAN_EMAIL',
        'SOLARMAN_PASSWORD',
      ],
      optionalEnvVars: [
        'SOLARMAN_ORG_ID',
        'DEYE_APP_ID',
        'DEYE_APP_SECRET',
        'DEYE_REGION',
      ],
      authMethod: 'OAuth2 Bearer (SOLARMAN Business ou DeyeCloud)',
    },
    {
      brand: 'apsystems',
      name: 'APsystems',
      portalName: 'EMA Manager OpenAPI v2',
      requiredEnvVars: ['APSYSTEMS_APP_ID', 'APSYSTEMS_APP_SECRET'],
      optionalEnvVars: ['APSYSTEMS_API_SCOPE'],
      authMethod: 'Assinatura HMAC-SHA256 Base64 (Headers X-CA-*)',
    },
    {
      brand: 'goodwe',
      name: 'GoodWe',
      portalName: 'SEMS Portal',
      requiredEnvVars: ['GOODWE_ACCOUNT', 'GOODWE_PASSWORD'],
      optionalEnvVars: [],
      authMethod: 'Sessão CrossLogin (SEMS Portal API v2)',
    },
  ];

  return definitions.map((def) => {
    if (def.brand === 'deye') {
      const solarmanMissing = def.requiredEnvVars.filter((key) => !getEnv(key));
      const deyeCloudConfigured = Boolean(
        getEnv('DEYE_APP_ID') && getEnv('DEYE_APP_SECRET')
      );
      const configured = solarmanMissing.length === 0 || deyeCloudConfigured;
      return {
        ...def,
        configured,
        missingEnvVars: configured ? [] : solarmanMissing,
      };
    }
    const missingEnvVars = def.requiredEnvVars.filter((key) => !getEnv(key));
    return {
      ...def,
      configured: missingEnvVars.length === 0,
      missingEnvVars,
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
  const token = getEnv('GROWATT_API_TOKEN');
  if (!token) {
    return {
      brand: 'growatt',
      configured: false,
      ok: false,
      plants: [],
      syncedAt,
      message: 'Defina GROWATT_API_TOKEN nos Secrets do servidor para ativar.',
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

async function syncSolarmanBusiness(syncedAt: string): Promise<ConnectorSyncResult> {
  if (solarmanCache && Date.now() < solarmanCache.expiresAt) {
    return solarmanCache.result;
  }

  const appId = getEnv('SOLARMAN_APP_ID');
  const appSecret = getEnv('SOLARMAN_APP_SECRET');
  const email = getEnv('SOLARMAN_EMAIL');
  const password = getEnv('SOLARMAN_PASSWORD');
  const orgId = getEnv('SOLARMAN_ORG_ID');

  try {
    const passwordHash = crypto
      .createHash('sha256')
      .update(password, 'utf8')
      .digest('hex')
      .toLowerCase();

    const tokenBody: Record<string, unknown> = {
      appSecret,
      email,
      password: passwordHash,
    };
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

async function syncDeye(): Promise<ConnectorSyncResult> {
  const syncedAt = new Date().toISOString();

  // Prefer SOLARMAN Business when its secrets are configured
  if (
    getEnv('SOLARMAN_APP_ID') &&
    getEnv('SOLARMAN_APP_SECRET') &&
    getEnv('SOLARMAN_EMAIL') &&
    getEnv('SOLARMAN_PASSWORD')
  ) {
    return syncSolarmanBusiness(syncedAt);
  }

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
        'Defina SOLARMAN_APP_ID/SOLARMAN_APP_SECRET/SOLARMAN_EMAIL/SOLARMAN_PASSWORD (ou DEYE_APP_ID/DEYE_APP_SECRET) nos Secrets.',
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

let apSystemsCache: { expiresAt: number; result: ConnectorSyncResult } | null = null;
const APSYSTEMS_CACHE_TTL_MS = 2_700_000; // 45 min cache to protect APsystems Lv0 1,000 calls/month quota

async function syncApSystems(): Promise<ConnectorSyncResult> {
  const syncedAt = new Date().toISOString();
  const appId = getEnv('APSYSTEMS_APP_ID');
  const appSecret = getEnv('APSYSTEMS_APP_SECRET');

  if (!appId || !appSecret) {
    return {
      brand: 'apsystems',
      configured: false,
      ok: false,
      plants: [],
      syncedAt,
      message: 'Defina APSYSTEMS_APP_ID e APSYSTEMS_APP_SECRET nos Secrets do servidor.',
    };
  }

  if (apSystemsCache && Date.now() < apSystemsCache.expiresAt) {
    return apSystemsCache.result;
  }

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
          if (apSystemsCache && apSystemsCache.result.plants.length > 0) {
            return {
              ...apSystemsCache.result,
              message:
                apiCode === 2005
                  ? `Limite da API APsystems atingido (cód. 2005) — exibindo última leitura salva (${apSystemsCache.result.plants.length} usinas).`
                  : apSystemsCache.result.message,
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

    apSystemsCache = {
      expiresAt: Date.now() + APSYSTEMS_CACHE_TTL_MS,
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

  const account = getEnv('GOODWE_ACCOUNT');
  const password = getEnv('GOODWE_PASSWORD');
  if (!account || !password) {
    return {
      ok: false,
      error: 'Defina GOODWE_ACCOUNT e GOODWE_PASSWORD nos Secrets do servidor.',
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
  const account = getEnv('GOODWE_ACCOUNT');
  const password = getEnv('GOODWE_PASSWORD');

  if (!account || !password) {
    return {
      brand: 'goodwe',
      configured: false,
      ok: false,
      plants: [],
      syncedAt,
      message: 'Defina GOODWE_ACCOUNT e GOODWE_PASSWORD nos Secrets do servidor.',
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

export async function syncBrandFromServer(
  brand: ServerSolarBrand
): Promise<ConnectorSyncResult> {
  switch (brand) {
    case 'growatt':
      return syncGrowatt();
    case 'foxess':
      return syncFoxEss();
    case 'deye':
      return syncDeye();
    case 'apsystems':
      return syncApSystems();
    case 'goodwe':
      return syncGoodWe();
  }
}
